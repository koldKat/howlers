import { t } from '../i18n.js';
import { apiFetch } from './api.js';
import { escapeHtml } from './format.js';

const sharePath = /^\/shared\/([A-Za-z0-9_-]{32})$/;

export function renderEntryVideos(entry) {
  const share = entry.sharePath?.match(sharePath)?.[1] || '';
  return (entry.videos || []).map(video => `<figure class="entry-video">
    <figcaption>${escapeHtml(video.name)}</figcaption>
    <button class="ghost-btn small-btn" type="button" data-open-entry-video="${escapeHtml(video.id)}" data-video-share="${escapeHtml(share)}">${escapeHtml(t('post_video_open'))}</button>
    <p class="entry-video-error" role="status" hidden></p>
  </figure>`).join('');
}

export function bindEntryVideos() {
  document.addEventListener('click', async event => {
    const button = event.target.closest('[data-open-entry-video]');
    if (!button || button.disabled) return;
    button.disabled = true;
    const message = button.nextElementSibling;
    message.hidden = true;
    try {
      const result = await apiFetch('/api/videos/' + button.dataset.openEntryVideo + '/play', {
        method:'POST',
        body:JSON.stringify({ shareToken:button.dataset.videoShare }),
      });
      if (!button.isConnected) return;
      const player = document.createElement('video');
      player.controls = true;
      player.playsInline = true;
      player.preload = 'none';
      player.src = result.url;
      player.addEventListener('error', () => {
        message.textContent = t('post_video_unavailable');
        message.hidden = false;
        player.replaceWith(button);
        button.disabled = false;
      });
      button.replaceWith(player);
      player.focus();
    } catch (error) {
      message.textContent = error.message || t('post_video_unavailable');
      message.hidden = false;
      button.disabled = false;
    }
  });
}
