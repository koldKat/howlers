'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { createReadStream } = require('node:fs');
const path = require('node:path');
const { pipeline } = require('node:stream/promises');
const db = require('../db/connection');
const accounts = require('../db/accounts');
const { idPattern, limits, videoCanPlay } = require('../db/videos');
const { APP_ROOT } = require('../config');
const { authenticate } = require('../auth');
const { readBody, send, tokenFromReq } = require('../http');
const { ensureVideoPoster, backfillVideoPosters, getVideoPoster } = require('../video-posters');

const directory = process.env.HOWLERS_VIDEO_DIR || path.join(APP_ROOT, 'uploads', 'videos');
const filePath = id => path.join(directory, id);
const signingKey = crypto.randomBytes(32);
const inFlight = new Set();

function validHeader(bytes, mime) {
  return mime === 'video/webm' ? bytes.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex'))
    : bytes.subarray(4, 8).toString('ascii') === 'ftyp';
}

function shareDigest(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function viewRecord(id) {
  return db.prepare('SELECT v.*, h.family_id, h.is_public, h.share_token FROM howler_videos v ' +
    'JOIN howlers h ON h.id = v.howler_id WHERE v.id = ? AND v.received = v.size').get(id);
}

function ticketFor(id, access) {
  const payload = Buffer.from(JSON.stringify({ id, access, expires: Date.now() + 60 * 60 * 1000 })).toString('base64url');
  return payload + '.' + crypto.createHmac('sha256', signingKey).update(payload).digest('base64url');
}

function accessFromTicket(token, id) {
  const match = /^([\w-]{1,275})\.([\w-]{43})$/.exec(token || '');
  if (!match) return null;
  const digest = crypto.createHmac('sha256', signingKey).update(match[1]).digest('base64url');
  if (!crypto.timingSafeEqual(Buffer.from(match[2]), Buffer.from(digest))) return null;
  try {
    const data = JSON.parse(Buffer.from(match[1], 'base64url'));
    return data.id === id && data.expires > Date.now() ? data.access : null;
  } catch {
    return null;
  }
}

async function cleanVideoFiles() {
  const cutoff = Math.floor(Date.now() / 1000) - 24 * 60 * 60;
  const expired = db.prepare('SELECT id FROM howler_videos WHERE howler_id IS NULL AND updated_at < ?').all(cutoff);
  for (const { id } of expired) {
    if (!inFlight.has(id)) db.prepare('DELETE FROM howler_videos WHERE id = ? AND howler_id IS NULL AND updated_at < ?').run(id, cutoff);
  }
  const names = await fs.readdir(directory).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  const hasRecord = db.prepare('SELECT 1 FROM howler_videos WHERE id = ?');
  for (const name of names) {
    const id = name.replace(/(?:\.poster\.tmp)?\.jpg$/, '');
    if (!idPattern.test(id) || inFlight.has(id) || hasRecord.get(id)) continue;
    await fs.rm(filePath(name), { force: true });
  }
}

async function reserve(req, res) {
  const session = await authenticate(req, res);
  if (!session) return;
  const body = await readBody(req, 2048);
  const size = body.size;
  if (!limits.types.includes(body.mime) || !Number.isSafeInteger(size) || size < 12 || size > limits.maxBytes) {
    return send(res, 400, { error: 'Избери MP4, MOV или WebM видео до 32 MB.' });
  }
  const pending = db.prepare('SELECT count(*) AS n FROM howler_videos WHERE user_id = ? AND howler_id IS NULL').get(session.user_id).n;
  if (pending >= 24) return send(res, 429, { error: 'Има твърде много незавършени качвания.' });
  const id = crypto.randomBytes(16).toString('hex');
  const name = String(body.name || 'Видео').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 180) || 'Видео';
  db.prepare('INSERT INTO howler_videos (id,user_id,name,mime,size) VALUES (?,?,?,?,?)')
    .run(id, session.user_id, name, body.mime, size);
  return send(res, 201, { id });
}

async function upload(req, res, id, url) {
  const session = await authenticate(req, res);
  if (!session) return;
  const row = db.prepare('SELECT * FROM howler_videos WHERE id = ? AND user_id = ? AND howler_id IS NULL').get(id, session.user_id);
  if (!row) return send(res, 404, { error: 'Качването не е намерено.' });
  const offset = Number(url.searchParams.get('offset'));
  const length = Number(req.headers['content-length']);
  if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(length) ||
      length < 1 || length > limits.chunkBytes || offset + length > row.size) {
    return send(res, 400, { error: 'Невалидна част от видеото.' });
  }
  if (offset + length <= row.received) {
    req.resume();
    return send(res, 200, { received: row.received });
  }
  if (inFlight.has(id) || offset !== row.received) {
    return send(res, 409, { error: 'Данните за качването са променени. Опитай отново.' });
  }
  inFlight.add(id);
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > length) return send(res, 400, { error: 'Невалидна част от видеото.' });
      chunks.push(chunk);
    }
    const content = Buffer.concat(chunks, bytes);
    if (bytes !== length || (!offset && !validHeader(content, row.mime))) {
      return send(res, 400, { error: 'Файлът не е разпознат като видео от избрания формат.' });
    }
    await fs.mkdir(directory, { recursive: true, mode: 0o700 });
    const file = await fs.open(filePath(id), offset ? 'r+' : 'w+', 0o600);
    try {
      let written = 0;
      while (written < content.length) {
        const { bytesWritten } = await file.write(content, written, content.length - written, offset + written);
        if (!bytesWritten) throw new Error('Video write made no progress');
        written += bytesWritten;
      }
    } finally {
      await file.close();
    }
    const received = offset + length;
    if (received === row.size) {
      try { await ensureVideoPoster(row, filePath(id)); }
      catch { return send(res, 400, { error: 'Не може да се извлече кадър от видеото.' }); }
    }
    db.prepare("UPDATE howler_videos SET received = ?, updated_at = strftime('%s','now') WHERE id = ? AND received = ?")
      .run(received, id, offset);
    return send(res, 200, { received });
  } finally {
    inFlight.delete(id);
  }
}

async function discard(req, res, id) {
  const session = await authenticate(req, res);
  if (!session) return;
  if (inFlight.has(id)) return send(res, 409, { error: 'Качването още не е приключило.' });
  const removed = db.prepare('DELETE FROM howler_videos WHERE id = ? AND user_id = ? AND howler_id IS NULL').run(id, session.user_id);
  if (removed.changes) {
    await fs.rm(filePath(id), { force: true });
    await fs.rm(filePath(id) + '.jpg', { force: true });
  }
  return send(res, 200, { ok: true });
}

async function play(req, res, id) {
  const body = await readBody(req, 2048);
  const row = viewRecord(id);
  const token = tokenFromReq(req);
  const session = token && accounts.getSession(token);
  const digest = typeof body.shareToken === 'string' && /^[A-Za-z0-9_-]{32}$/.test(body.shareToken) ? shareDigest(body.shareToken) : null;
  const user = session?.user_id || null;
  if (!videoCanPlay(row, user, digest)) return send(res, 404, { error: 'Видеото не е намерено.' });
  const viewer = user && videoCanPlay({ ...row, is_public: 0 }, user, null) ? { user } : digest ? { share: digest } : {};
  const playlist = '/api/videos/' + id + '/stream';
  res.setHeader('Cache-Control', 'private, no-store');
  return send(res, 200, { url: row.is_public ? playlist : playlist + '?ticket=' + ticketFor(id, viewer) });
}

function byteRange(header, size) {
  if (!header) return { start: 0, end: size - 1 };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header);
  if (!match || (!match[1] && !match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
  return Number.isSafeInteger(start) && Number.isSafeInteger(end) && start <= end ? { start, end } : null;
}

async function stream(req, res, id, url) {
  const row = viewRecord(id);
  const access = accessFromTicket(url.searchParams.get('ticket'), id);
  if (!videoCanPlay(row, access?.user, access?.share)) return send(res, 404, { error: 'Видеото не е намерено.' });
  const stat = await fs.stat(filePath(id)).catch(() => null);
  if (!stat || stat.size !== row.size) return send(res, 404, { error: 'Видеото не е намерено.' });
  const range = byteRange(req.headers.range, row.size);
  if (!range) {
    res.writeHead(416, { 'Content-Range': 'bytes */' + row.size });
    return res.end();
  }
  const headers = {
    'Content-Type': row.mime,
    'Content-Length': range.end - range.start + 1,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  };
  if (req.headers.range) headers['Content-Range'] = 'bytes ' + range.start + '-' + range.end + '/' + row.size;
  res.writeHead(req.headers.range ? 206 : 200, headers);
  if (req.method === 'HEAD') return res.end();
  try {
    await pipeline(createReadStream(filePath(id), range), res);
  } catch (error) {
    if (!res.destroyed) throw error;
  }
}

async function poster(req, res, id) {
  const row = viewRecord(id);
  const token = tokenFromReq(req);
  const session = token && accounts.getSession(token);
  const share = req.headers['x-howlers-share'];
  const digest = typeof share === 'string' && /^[A-Za-z0-9_-]{32}$/.test(share) ? shareDigest(share) : null;
  if (!videoCanPlay(row, session?.user_id, digest) || !getVideoPoster(id)) {
    return send(res, 404, { error:'Кадърът не е намерен.' });
  }
  const bytes = await fs.readFile(filePath(id) + '.jpg').catch(() => null);
  if (!bytes) return send(res, 404, { error:'Кадърът не е намерен.' });
  res.writeHead(200, {
    'Content-Type':'image/jpeg', 'Content-Length':bytes.length,
    'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff',
  });
  return res.end(bytes);
}

function createVideoHandlers() {
  const cleanup = () => cleanVideoFiles().catch(error => console.error('Video cleanup:', error.message));
  setInterval(cleanup, 60 * 60 * 1000).unref();
  cleanup();
  backfillVideoPosters(filePath).catch(error => console.error('Video previews:', error.message));
  return { reserve, upload, discard, play, stream, poster };
}

module.exports = { createVideoHandlers };
