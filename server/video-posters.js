'use strict';

const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { getPriority } = require('node:os');
const { promisify } = require('node:util');
const db = require('./db/connection');

const run = promisify(execFile);
const getPoster = db.prepare('SELECT width, height FROM howler_video_posters WHERE video_id = ?');
const storePoster = db.prepare('INSERT OR REPLACE INTO howler_video_posters (video_id, width, height) VALUES (?, ?, ?)');
const pending = new Map();
let queue = Promise.resolve();

function videoCommand(program, args) {
  const priority = getPriority();
  const options = { timeout: 15000, maxBuffer: 128 * 1024 };
  return priority >= 15 ? run(program, args, options)
    : run('nice', ['-n', String(15 - priority), program, ...args], options);
}

async function generate(video, file) {
  const output = file + '.jpg';
  if (getPoster.get(video.id) && await fs.stat(output).catch(() => null)) return;
  const temp = file + '.poster.tmp.jpg';
  try {
    const format = video.mime === 'video/webm' ? 'matroska' : 'mov';
    const args = ['-loglevel','error','-nostdin','-threads','1','-filter_threads','1'];
    const thumbnail = offset => videoCommand('ffmpeg', [...args,'-protocol_whitelist','file',
      '-ss',offset,'-f',format,'-i',file,'-map','0:v:0','-frames:v','1',
      '-vf','scale=768:768:force_original_aspect_ratio=decrease:force_divisible_by=2',
      '-c:v','mjpeg','-threads:v','1','-q:v','5','-f','image2','-update','1','-y',temp]);
    try {
      await thumbnail('0.35');
      await fs.stat(temp);
    } catch {
      await thumbnail('0');
    }
    const { stdout } = await videoCommand('ffprobe', ['-v','error','-select_streams','v:0',
      '-show_entries','stream=width,height','-of','json',temp]);
    const size = JSON.parse(stdout).streams?.[0];
    if (!size || !Number.isInteger(size.width) || size.width < 1 ||
        !Number.isInteger(size.height) || size.height < 1) throw new Error('Invalid video preview');
    await fs.rename(temp, output);
    storePoster.run(video.id, size.width, size.height);
  } finally {
    await fs.rm(temp, { force:true });
  }
}

function ensureVideoPoster(video, file) {
  if (pending.has(video.id)) return pending.get(video.id);
  const job = queue.then(() => generate(video, file)).finally(() => pending.delete(video.id));
  pending.set(video.id, job);
  queue = job.catch(() => {});
  return job;
}

async function backfillVideoPosters(filePath) {
  const rows = db.prepare('SELECT v.id, v.mime FROM howler_videos v ' +
    'LEFT JOIN howler_video_posters p ON p.video_id=v.id ' +
    'WHERE v.received=v.size AND v.howler_id IS NOT NULL AND p.video_id IS NULL ORDER BY v.id').all();
  for (const row of rows) {
    try { await ensureVideoPoster(row, filePath(row.id)); }
    catch (error) { console.error('Video preview generation:', row.id, error.code || error.name); }
  }
}

module.exports = { ensureVideoPoster, backfillVideoPosters, getVideoPoster: id => getPoster.get(id) };
