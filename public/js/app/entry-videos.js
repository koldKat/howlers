import { t } from '../i18n.js';
import { escapeHtml } from './format.js';

const videos = globalThis.HowlersDomain.videos;

export function renderEntryVideos(items) {
  return items.map(video => {
    const play = t('post_video_play', { provider: video.provider });
    const open = t('post_video_open', { provider: video.provider });
    return `<figure class="entry-video">
      <button class="ghost-btn small-btn" type="button" data-play-video="${escapeHtml(video.url)}">${escapeHtml(play)}</button>
      <a href="${escapeHtml(video.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(open)}</a>
    </figure>`;
  }).join('');
}

export function bindEntryVideos() {
  document.addEventListener('click', event => {
    const button = event.target.closest('[data-play-video]');
    if (!button) return;
    const video = videos.parseUrl(button.dataset.playVideo);
    if (!video) return;

    const frame = document.createElement('iframe');
    const source = new URL(video.embedUrl);
    source.searchParams.set('autoplay', '1');
    frame.title = t('post_video_play', { provider: video.provider });
    frame.referrerPolicy = 'strict-origin';
    frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation');
    frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
    frame.allowFullscreen = true;
    frame.src = source.toString();
    button.replaceWith(frame);
    frame.focus();
  });
}
