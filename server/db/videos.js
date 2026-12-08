'use strict';

const { createHash } = require('node:crypto');
const db = require('./connection');
const { getFamilyIdForUser } = require('./families');
const { video } = require('../../shared/domain');

db.exec(`CREATE TABLE IF NOT EXISTS howler_videos (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  howler_id INTEGER REFERENCES howlers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  received INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT (strftime('%s','now'))
);
CREATE INDEX IF NOT EXISTS howler_videos_post ON howler_videos(howler_id, position);
CREATE TABLE IF NOT EXISTS howler_video_posters (
  video_id TEXT PRIMARY KEY REFERENCES howler_videos(id) ON DELETE CASCADE,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL
)`);

const idPattern = /^[a-f0-9]{32}$/;
const list = db.prepare(`SELECT v.id, v.name, v.mime, p.width, p.height FROM howler_videos v
  LEFT JOIN howler_video_posters p ON p.video_id = v.id
  WHERE v.howler_id = ? AND v.received = v.size ORDER BY v.position, v.id`);

function listVideos(howlerId) {
  return list.all(howlerId);
}

function saveVideoList(userId, howlerId, ids) {
  if (ids === undefined) return;
  const get = db.prepare('SELECT user_id, howler_id, received, size FROM howler_videos WHERE id = ?');
  for (const id of ids) {
    const row = get.get(id);
    if (!row || row.received !== row.size ||
        (row.howler_id !== howlerId && (row.howler_id !== null || row.user_id !== userId))) {
      const error = new Error('Видеото още се качва или не е достъпно.');
      error.statusCode = 400;
      throw error;
    }
  }
  const keep = new Set(ids);
  for (const existing of listVideos(howlerId)) {
    if (!keep.has(existing.id)) db.prepare('DELETE FROM howler_videos WHERE id = ?').run(existing.id);
  }
  const attach = db.prepare('UPDATE howler_videos SET howler_id = ?, position = ? WHERE id = ?');
  ids.forEach((id, position) => attach.run(howlerId, position, id));
}

function videoCanPlay(row, userId, shareDigest) {
  return Boolean(row && (row.is_public || (shareDigest && row.share_token &&
    createHash('sha256').update(row.share_token).digest('hex') === shareDigest) ||
    (userId && getFamilyIdForUser(userId) === row.family_id)));
}

module.exports = { idPattern, limits: video, listVideos, saveVideoList, videoCanPlay };
