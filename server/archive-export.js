'use strict';

const { createReadStream, readFileSync } = require('node:fs');
const path = require('node:path');
const { Readable, addAbortSignal } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { ZipFile } = require('yazl');
const { ROOT, VIDEO_DIR } = require('./config');
const { getHowlerArchiveEntries, getHowlerPhoto } = require('./db');
const { idPattern } = require('./db/videos');
const { renderInlineContent } = require('./inline-content');
const { formatBulgarianDate } = require('./date-validation');
const { brand, assets } = require('../shared/domain');

const photoExtensions = {
  'data:image/jpeg': 'jpg',
  'data:image/png': 'png',
  'data:image/webp': 'webp',
  'data:image/gif': 'gif',
};
const videoExtensions = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };
const emoticons = readFileSync(path.join(ROOT, assets.emoticons), 'utf8');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[char]);
}

function archiveEntry(entry) {
  const { photoTypes, videos, ...metadata } = entry;
  const dir = `media/${entry.id}`;
  return {
    ...metadata,
    photos: photoTypes.map((type, index) => {
      const ext = photoExtensions[type];
      if (!ext) throw new Error('Unsupported stored photo format');
      return { file: `${dir}/photo-${index + 1}.${ext}`, type };
    }),
    videos: videos.map(({ id, name, mime }, index) => {
      const ext = videoExtensions[mime];
      if (!ext || !idPattern.test(id)) throw new Error('Invalid stored video metadata');
      return { file: `${dir}/video-${index + 1}.${ext}`, id, name, mime };
    }),
  };
}

function* archiveHtml(entries, name) {
  yield `<!doctype html>
<html lang="bg">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(brand.name)} · ${escapeHtml(name)}</title>
<style>
  body { margin: 1.5rem auto; padding: 0 1rem; max-width: 46rem; background: #f7f4ed; color: #281d19; font: 1rem/1.5 system-ui, sans-serif; }
  article { margin: 1rem 0; padding: 1rem; border: 1px solid #d8cfc0; border-radius: .6rem; background: #fff; overflow-wrap: anywhere; }
  h2 { margin: 0 0 .25rem; }
  figure { margin: .75rem 0; }
  img, video { display: block; max-width: 100%; max-height: 65vh; margin: .5rem auto; }
  .meta, figcaption { color: #58514a; font-size: .9rem; }
  .inline-emoticon { width: 1.45em; height: 1.45em; vertical-align: -.35em; }
</style>
</head>
<body>
<div style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">${emoticons}</div>
<h1>${escapeHtml(brand.name)} · ${escapeHtml(name)}</h1>
`;
  if (!entries.length) yield '<p>Архивът е празен.</p>';
  for (const entry of entries) {
    const meta = [entry.childName, formatBulgarianDate(entry.happenedOn), entry.ageNote, entry.category, entry.mood]
      .filter(Boolean).map(escapeHtml).join(' · ');
    yield `<article id="post-${entry.id}">
<h2>${renderInlineContent(entry.title, '')}</h2>
${meta ? `<div class="meta">${meta}</div>` : ''}
${entry.content ? `<p>${renderInlineContent(entry.content, '')}</p>` : ''}
${entry.photos.map(({ file }, i) => `<img src="${file}" alt="Снимка ${i + 1}" loading="lazy">`).join('\n')}
${entry.videos.map(({ file, name }) => `<figure><video controls preload="none" playsinline src="${file}"></video>
<figcaption><a href="${file}" download>${escapeHtml(name)}</a></figcaption></figure>`).join('\n')}
${entry.tags.length ? `<p class="meta">${entry.tags.map(escapeHtml).join(' · ')}</p>` : ''}
</article>\n`;
  }
  yield '</body></html>\n';
}

function* archiveJson(entries) {
  yield '[\n';
  for (const [index, entry] of entries.entries()) {
    const { photos, videos, ...fields } = entry;
    yield (index ? ',\n' : '') + JSON.stringify({
      ...fields,
      photos: photos.map(({ file }) => file),
      videos: videos.map(({ file, name, mime }) => ({ file, name, mime })),
    });
  }
  yield '\n]\n';
}

async function sendZipExport(res, session) {
  const entries = getHowlerArchiveEntries(session.user_id).map(archiveEntry);
  const zip = new ZipFile();
  const controller = new AbortController();
  const { signal } = controller;

  const add = (file, open, options) => {
    zip.addReadStreamLazy(file, options ?? {}, callback => {
      let stream;
      try {
        signal.throwIfAborted();
        stream = addAbortSignal(signal, open());
      } catch (error) {
        callback(error);
        return;
      }
      stream.on('error', error => zip.outputStream.destroy(error));
      callback(null, stream);
    });
  };

  zip.on('error', error => zip.outputStream.destroy(error));
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="biseri-${new Date().toISOString().slice(0, 10)}.zip"`,
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff',
  });
  const download = pipeline(zip.outputStream, res);
  try {
    add('index.html', () => Readable.from(archiveHtml(entries, session.display_name || session.username)));
    add('entries.json', () => Readable.from(archiveJson(entries)));
    for (const entry of entries) {
      for (const [index, photo] of entry.photos.entries()) {
        add(photo.file, () => {
          const data = getHowlerPhoto(session.user_id, entry.id, index);
          const prefix = photo.type + ';base64,';
          if (!data?.startsWith(prefix)) throw new Error('Archived photo changed while downloading');
          return Readable.from([Buffer.from(data.slice(prefix.length), 'base64')]);
        }, { compress: false });
      }
      for (const video of entry.videos) {
        add(video.file, () => createReadStream(path.join(VIDEO_DIR, video.id)), { compress: false });
      }
    }
    zip.end();
    await download;
  } catch (error) {
    zip.outputStream.destroy();
    await download.catch(() => {});
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
  } finally {
    controller.abort();
  }
}

module.exports = { sendZipExport };
