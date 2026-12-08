'use strict';

const domain = require('../shared/domain');
const EMOTICON_PATTERN = new RegExp(`:(${domain.emoticons.join('|')}):`, 'g');

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function renderInlineContent(value) {
  const text = String(value || '');
  let html = '';
  let lastIndex = 0;
  text.replace(EMOTICON_PATTERN, (token, slug, offset) => {
    html += escapeHtml(text.slice(lastIndex, offset));
    html += `<svg class="inline-emoticon" viewBox="0 0 64 64" aria-label="${escapeHtml(slug)}"><use href="${domain.assets.emoticons}#${slug}"></use></svg>`;
    lastIndex = offset + token.length;
    return token;
  });
  html += escapeHtml(text.slice(lastIndex));
  html = [
    ['b', 'strong'],
    ['i', 'em'],
    ['u', 'u'],
    ['s', 's'],
  ].reduce(
    (output, [marker, element]) => output.replace(
      new RegExp(`\\[${marker}\\]([\\s\\S]*?)\\[\\/${marker}\\]`, 'g'),
      `<${element}>$1</${element}>`
    ),
    html
  );
  return html.replace(/\n/g, '<br>');
}

function renderEntryVideoLinks(videos) {
  return videos.map(video => `<div class="entry-video"><a href="${escapeHtml(video.url)}" target="_blank" rel="noopener noreferrer">Отвори в ${video.provider}</a></div>`).join('');
}

module.exports = { renderInlineContent, renderEntryVideoLinks };
