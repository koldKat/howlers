'use strict';

const db = require('./db');
const { send } = require('./http');
const { renderInlineContent, renderEntryVideoLinks } = require('./inline-content');
const { formatBulgarianDate } = require('./date-validation');
const domain = require('../shared/domain');

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sendTxtExport(req, res, session, entries) {
  const name = session.display_name || session.username;
  const lines = [];
  lines.push(`${domain.brand.name} - ${name}`);
  lines.push(`Изтеглено: ${new Date().toLocaleString('bg-BG')}`);
  lines.push('═'.repeat(60));
  for (const e of entries) {
    lines.push('');
    lines.push(`Заглавие:   ${e.title}`);
    if (e.childName) lines.push(`Дете:       ${e.childName}`);
    if (e.happenedOn) lines.push(`Дата:       ${formatBulgarianDate(e.happenedOn)}`);
    if (e.ageNote) lines.push(`Възраст:    ${e.ageNote}`);
    if (e.category) lines.push(`Категория:  ${e.category}`);
    if (e.mood) lines.push(`Настроение: ${e.mood}`);
    const content = domain.videos.split(e.content);
    if (content.text) lines.push(`\n${content.text}`);
    for (const video of content.videos) lines.push(`Видео:      ${video.url}`);
    const photos = Array.isArray(e.photos) ? e.photos : (e.photo ? [e.photo] : []);
    if (photos.length) lines.push(`[Прикачени снимки: ${photos.length}]`);
    if ((e.tags || []).length) lines.push(`Тагове:     ${e.tags.join(', ')}`);
    lines.push('─'.repeat(60));
  }
  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Disposition': `attachment; filename="howlers-${session.username}.txt"`,
  });
  res.end(lines.join('\n'));
}

function sendPrintExport(res, session, entries) {
  const name = session.display_name || session.username;
  const cards = entries.map(e => {
    const content = domain.videos.split(e.content);
    return `
      <div class="card">
        <div class="card-head">
          <div>
            <div class="card-title">${renderInlineContent(e.title)}</div>
            <div class="card-meta">${[e.childName, formatBulgarianDate(e.happenedOn), e.ageNote].filter(Boolean).map(escapeHtml).join(' · ')}</div>
          </div>
          ${e.category ? `<span class="badge">${escapeHtml(e.category)}</span>` : ''}
        </div>
        ${content.text ? `<div class="content">${renderInlineContent(content.text)}</div>` : ''}
        ${renderEntryVideoLinks(content.videos)}
        ${(Array.isArray(e.photos) ? e.photos : (e.photo ? [e.photo] : []))
          .map(photo => `<img class="photo" src="${escapeHtml(photo)}" alt="">`).join('')}
        ${e.mood ? `<div class="mood">${escapeHtml(e.mood)}</div>` : ''}
        ${(e.tags || []).length ? `<div class="tags">${e.tags.map(t => `<span class="tag">${escapeHtml(t)}</span>`).join('')}</div>` : ''}
      </div>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="bg"><head>
<meta charset="UTF-8">
<title>${escapeHtml(domain.brand.name)} - ${escapeHtml(name)}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Georgia, serif; font-size: 13px; color: #2c1a0e; background: #fff; padding: 28px 36px; }
  h1 { font-size: 1.6rem; font-weight: 800; margin-bottom: 0.2rem; }
  .subtitle { color: #888; font-size: 0.85rem; margin-bottom: 2rem; }
  .card { border: 1px solid #e0d5c8; border-radius: 10px; padding: 14px 16px; margin-bottom: 16px; break-inside: auto; }
  .card-head { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
  .card-title { font-weight: 700; font-size: 1rem; font-family: 'Trebuchet MS', sans-serif; }
  .inline-emoticon { display: inline-block; width: 1.45em; height: 1.45em; margin: 0 0.06em; vertical-align: -0.38em; }
  .card-meta { font-size: 0.78rem; color: #888; margin-top: 2px; }
  .badge { font-size: 0.7rem; font-weight: 700; padding: 2px 8px; border-radius: 99px; background: #f3e9d5; color: #7a5020; white-space: nowrap; }
  .content { font-size: 0.96rem; color: #4f4036; line-height: 1.65; margin: 6px 0; }
  .photo { display: block; max-width: 100%; max-height: 520px; object-fit: contain; border-radius: 10px; margin: 8px 0; break-inside: avoid; }
  .mood { font-size: 0.75rem; color: #888; margin-top: 6px; }
  .tags { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 4px; }
  .tag { font-size: 0.7rem; padding: 1px 7px; border-radius: 99px; background: #ede8f0; color: #5a3a7a; }
  @media print { body { padding: 0; } }
</style>
</head><body>
<h1>${escapeHtml(domain.brand.name)}</h1>
<div class="subtitle">${escapeHtml(name)} · Изтеглено ${new Date().toLocaleDateString('bg-BG')}</div>
${cards}
<script>window.addEventListener('load', () => window.print());<\/script>
</body></html>`;

  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function handleExport(req, res, session) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const format = url.searchParams.get('format') || 'txt';
  const entries = db.listHowlers(session.user_id);

  if (format === 'txt') {
    sendTxtExport(req, res, session, entries);
    return;
  }

  if (format === 'pdf') {
    sendPrintExport(res, session, entries);
    return;
  }

  send(res, 400, { error: 'Непознат формат. Използвай ?format=txt или ?format=pdf.' });
}

module.exports = { handleExport };
