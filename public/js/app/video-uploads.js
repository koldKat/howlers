import { t } from '../i18n.js';
import { apiFetch, getToken } from './api.js';
import { escapeHtml } from './format.js';

const limits = globalThis.HowlersDomain.video;
const fallbackTypes = { mp4:'video/mp4', mov:'video/quicktime', webm:'video/webm' };

function sendChunk(id, offset, chunk, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', '/api/videos/' + id + '?offset=' + offset);
    xhr.timeout = 60000;
    xhr.setRequestHeader('Authorization', 'Bearer ' + getToken());
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = event => onProgress(event.loaded);
    xhr.onload = () => {
      let result;
      try { result = JSON.parse(xhr.responseText); } catch { result = {}; }
      if (xhr.status < 200 || xhr.status >= 300 || !Number.isSafeInteger(result.received)) {
        reject(new Error(result.error || t('post_video_upload_failed')));
      } else {
        resolve(result.received);
      }
    };
    xhr.onerror = xhr.ontimeout = () => reject(new Error(t('post_video_upload_failed')));
    xhr.send(chunk);
  });
}

export function createVideoUploads(elements) {
  let selected = [];
  let committed = new Set();

  function render() {
    const remove = t('post_video_remove');
    elements.postVideoList.innerHTML = selected.map((video, index) =>
      '<li><span>' + escapeHtml(video.name) + '</span><button class="ghost-btn small-btn" type="button" data-remove-video="' +
      index + '" aria-label="' + escapeHtml(remove) + '" data-tooltip="' + escapeHtml(remove) + '">×</button></li>'
    ).join('');
    elements.postVideoList.hidden = selected.length === 0;
  }

  function discard(video) {
    if (video.file && video.id && !committed.has(video.id)) {
      apiFetch('/api/videos/' + video.id, { method:'DELETE' }).catch(() => {});
    }
  }

  function load(videos = []) {
    selected.forEach(discard);
    committed = new Set();
    selected = videos.map(video => ({ ...video }));
    elements.postVideoInput.value = '';
    elements.postVideoError.textContent = '';
    render();
  }

  function onSelect() {
    const files = Array.from(elements.postVideoInput.files);
    elements.postVideoInput.value = '';
    elements.postVideoError.textContent = '';
    if (files.length + selected.length > limits.maxFiles) {
      elements.postVideoError.textContent = t('post_video_limit', { count: limits.maxFiles });
      return;
    }
    const additions = files.map(file => {
      const ext = file.name.split('.').at(-1).toLowerCase();
      const mime = limits.types.includes(file.type) ? file.type : fallbackTypes[ext];
      return { file, mime, name:file.name, received:0 };
    });
    if (additions.some(({file,mime}) => !mime || file.size < 12 || file.size > limits.maxBytes)) {
      elements.postVideoError.textContent = t('post_video_error_format');
      return;
    }
    selected.push(...additions);
    render();
  }

  async function upload(report) {
    const pending = selected.filter(video => video.file);
    const total = pending.reduce((sum, video) => sum + video.file.size, 0);
    let completed = 0;
    for (const video of pending) {
      if (!video.id) {
        const { id } = await apiFetch('/api/videos', { method:'POST', body:JSON.stringify({
          name:video.name, size:video.file.size, mime:video.mime,
        }) });
        video.id = id;
      }
      while (video.received < video.file.size) {
        const start = video.received;
        const chunk = video.file.slice(start, start + limits.chunkBytes);
        const received = await sendChunk(video.id, start, chunk, loaded => report(completed + start + loaded, total));
        if (received <= start || received > video.file.size) throw new Error(t('post_video_upload_failed'));
        video.received = received;
        report(completed + received, total);
      }
      completed += video.file.size;
    }
    return selected.map(video => video.id);
  }

  elements.postVideoInput.addEventListener('change', onSelect);
  elements.postVideoChoose.addEventListener('click', () => elements.postVideoInput.click());
  elements.postVideoList.addEventListener('click', event => {
    const button = event.target.closest('[data-remove-video]');
    if (!button) return;
    const [video] = selected.splice(Number(button.dataset.removeVideo), 1);
    discard(video);
    render();
    elements.postVideoChoose.focus();
  });

  return {
    load, upload,
    hasFiles: () => selected.some(video => !!video.file),
    videoIds: () => selected.map(video => video.id),
    commit(ids) { committed = new Set(ids); },
  };
}
