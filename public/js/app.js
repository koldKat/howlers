import { initI18n, t } from './i18n.js';
import { apiFetch, clearToken, getToken, setToken } from './app/api.js';
import { createAuthController } from './app/auth.js';
import { createChildPicker } from './app/child-picker.js';
import { COPYRIGHT_START_YEAR } from './app/constants.js';
import { bindBackdropDismiss, getAppElements } from './app/dom.js';
import { createEditorTools } from './app/editor-tools.js';
import { createVideoUploads } from './app/video-uploads.js';
import { createFeedController } from './app/feed.js';
import { createFeedLoader } from './app/feed-loading.js';
import { formatDate, parseDateInput } from './app/format.js';
import { createKidsController } from './app/kids.js';
import { createImageViewer } from './app/image-viewer.js';
import { bindEntryVideos } from './app/entry-videos.js';
import { createDatePicker } from './app/date-picker.js';
import { createPostDetailController } from './app/post-detail.js';
import { createProfileController } from './app/profile.js';

const els = getAppElements();
const feedLoader = createFeedLoader(els.feedList);
const editorTools = createEditorTools(els);
const videoUploads = createVideoUploads(els);
let editorSaving = false, editorUploading = false;
const childPicker = createChildPicker({
  container: els.childSelect,
  customInput: els.childName,
  ageNoteInput: els.ageNote,
  agePreview: els.childAgePreview,
  happenedOnInput: els.happenedOn,
});

let viewer = null;
let eventSource = null;
let confirmResolver = null;
let editorAdvancedOpen = false;
let handlingSessionExpiry = false;
const profileController = createProfileController(els, {
  getViewer: () => viewer,
  setViewer: value => { viewer = value; },
  onFamilyAccepted: () => hydrateApp(),
  onOpen: syncProfileViewport,
});
const kidsController = createKidsController(els, { childPicker, askConfirm });
const feedController = createFeedController(els, {
  feedLoader,
  onKids: kidsController.render,
  onProfileState: state => profileController.syncState({
    profile: state.profile,
    viewer: state.viewer,
    attention: state.attention,
  }),
  onViewer: nextViewer => { viewer = { ...viewer, ...nextViewer }; },
});
const postDetailController = createPostDetailController(els);
const imageViewer = createImageViewer(els);
const datePicker = createDatePicker(els);
const authController = createAuthController(els, {
  onAuthenticated: async token => {
    setToken(token);
    await hydrateApp();
  },
});

const copyrightYear = new Date().getFullYear();
if (els.copyrightYear) {
  els.copyrightYear.textContent = copyrightYear > COPYRIGHT_START_YEAR
    ? `© ${COPYRIGHT_START_YEAR}-${copyrightYear}`
    : `© ${COPYRIGHT_START_YEAR}`;
}

// ── Auth state ──────────────────────────────────────────────

function setAuthState(isLoggedIn) {
  els.navAddBtn.style.display    = isLoggedIn ? '' : 'none';
  els.mobileFamilySettings.style.display = isLoggedIn ? '' : 'none';
  els.navViewer.style.display    = isLoggedIn ? '' : 'none';
  els.navLogoutBtn.style.display = isLoggedIn ? '' : 'none';
  els.navLoginBtn.style.display  = isLoggedIn ? 'none' : '';
  els.feedToolbar.style.display  = isLoggedIn ? '' : 'none';
  els.feedKickerRow.style.display = isLoggedIn ? '' : 'none';
  els.feedSidebar.style.display  = isLoggedIn ? '' : 'none';
  els.guestSidebar.style.display = isLoggedIn ? 'none' : '';
  if (!isLoggedIn) {
    profileController.syncState({ attention: null });
  }
}
function setMobileFamilySettingsOpen(open) {
  const shouldOpen = Boolean(open) && window.matchMedia('(max-width: 860px)').matches;
  const wasOpen = els.feedSidebar.classList.contains('mobile-open');
  els.feedSidebar.classList.toggle('mobile-open', shouldOpen);
  els.mobileFamilySettings.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');
  document.body.classList.toggle('mobile-family-settings-open', shouldOpen);
  if (shouldOpen) {
    els.feedSidebar.setAttribute('role', 'dialog');
    els.feedSidebar.setAttribute('aria-modal', 'true');
    els.feedSidebar.setAttribute('aria-label', t('mobile_family_settings'));
    els.mobileFamilySettingsClose.focus();
  } else {
    els.feedSidebar.removeAttribute('role');
    els.feedSidebar.removeAttribute('aria-modal');
    els.feedSidebar.removeAttribute('aria-label');
    if (wasOpen && window.matchMedia('(max-width: 860px)').matches) els.mobileFamilySettings.focus();
  }
}

// ── Editor ──────────────────────────────────────────────────

function isEditorOpen() { return els.editorOverlay.classList.contains('active'); }

function syncOverlayViewport(overlay, prefix) {
  const viewport = window.visualViewport;
  const height = Math.round(viewport?.height || window.innerHeight);
  const top = Math.round(viewport?.offsetTop || 0);
  overlay.style.setProperty(`--${prefix}-viewport-height`, `${height}px`);
  overlay.style.setProperty(`--${prefix}-viewport-top`, `${top}px`);
}

function syncEditorViewport() { syncOverlayViewport(els.editorOverlay, 'editor'); }
function syncProfileViewport() { syncOverlayViewport(els.profileModal, 'profile'); }

function openEditor() {
  syncEditorViewport();
  els.editorDialog.scrollTop = 0;
  els.editorOverlay.classList.add('active');
  document.body.classList.add('editor-open');
}

function closeEditor() {
  if (editorUploading) return;
  els.editorOverlay.classList.remove('active');
  document.body.classList.remove('editor-open');
  els.formError.textContent = '';
  clearEditorValidation();
}

function setEditorAdvancedOpen(open) {
  editorAdvancedOpen = Boolean(open);
  els.editorAdvanced.hidden = !editorAdvancedOpen;
  els.editorAdvancedToggle.setAttribute('aria-expanded', editorAdvancedOpen ? 'true' : 'false');
  els.editorAdvancedToggle.textContent = t(editorAdvancedOpen ? 'editor_advanced_hide' : 'editor_advanced_show');
}

function hasAdvancedEntryData(entry) {
  if (!entry) return false;
  return Boolean(
    entry.happenedOn ||
    entry.category ||
    entry.mood ||
    entry.ageNote ||
    (entry.tags || []).length ||
    entry.isFavorite ||
    entry.isPublic
  );
}

const editorValidationFields = {
  children: [els.childSelect, els.childName],
  title: [els.title],
  content: [els.content],
  photo: [els.postPhotoField],
  video: [els.postVideoField],
  date: [els.happenedOn],
  category: [els.category],
  mood: [els.mood],
};

function clearEditorValidation(field = '') {
  const controls = field
    ? editorValidationFields[field] || []
    : Object.values(editorValidationFields).flat();
  controls.forEach(control => {
    control.classList.remove('editor-field-invalid');
    control.removeAttribute('aria-invalid');
    control.removeAttribute('aria-describedby');
  });
}

function markEditorValidationError(field) {
  const controls = editorValidationFields[field] || [];
  controls.forEach(control => {
    control.classList.add('editor-field-invalid');
    control.setAttribute('aria-invalid', 'true');
    control.setAttribute('aria-describedby', 'form-error');
  });
  if (['date', 'category', 'mood'].includes(field)) setEditorAdvancedOpen(true);
}

// ── Form ─────────────────────────────────────────────────────

function entryPayload() {
  const photos = editorTools.getPhotos();
  return {
    childNames: childPicker.selectedNames(),
    happenedOn: parseDateInput(els.happenedOn.value),
    title: els.title.value.trim(),
    category: els.category.value,
    mood: els.mood.value,
    content: els.content.value.trim(),
    photo: photos[0] || '',
    photos,
    ageNote: els.ageNote.value.trim(),
    tags: els.tags.value,
    isFavorite: els.isFavorite.checked,
    isPublic: els.isPublic.checked,
  };
}

function resetForm() {
  els.entryId.value = '';
  els.happenedOn.value = '';
  els.title.value = '';
  els.category.value = '';
  els.mood.value = '';
  els.content.value = '';
  editorTools.resetTextTarget();
  editorTools.setPhotos([]);
  videoUploads.load();
  childPicker.reset();
  els.tags.value = '';
  els.isFavorite.checked = false;
  els.isPublic.checked = false;
  els.editorTitle.textContent = t('editor_title_add');
  els.editorKicker.textContent = t('editor_kicker_new');
  els.deleteBtn.style.display = 'none';
  els.formError.textContent = '';
  clearEditorValidation();
  setEditorAdvancedOpen(false);
}

function fillForm(entry) {
  els.entryId.value = String(entry.id);
  const childNames = entry.childNames?.length ? entry.childNames : [entry.childName].filter(Boolean);
  childPicker.setSelectedNames(childNames);
  els.happenedOn.value = formatDate(entry.happenedOn);
  els.title.value = entry.title || '';
  els.category.value = entry.category || '';
  els.mood.value = entry.mood || '';
  els.content.value = entry.content || [entry.quote, entry.story].filter(Boolean).join('\n\n');
  editorTools.resetTextTarget();
  editorTools.setPhotos(entry.photos || (entry.photo ? [entry.photo] : []));
  videoUploads.load(entry.videos);
  childPicker.setAgeNote(entry.ageNote || '');
  els.tags.value = (entry.tags || []).join(', ');
  els.isFavorite.checked = Boolean(entry.isFavorite);
  els.isPublic.checked = Boolean(entry.isPublic);
  els.editorTitle.textContent = t('editor_title_edit');
  els.editorKicker.textContent = [entry.childName, formatDate(entry.happenedOn)]
    .filter(Boolean)
    .join(' \u2022 ');
  els.deleteBtn.style.display = 'inline-flex';
  els.formError.textContent = '';
  clearEditorValidation();
  setEditorAdvancedOpen(hasAdvancedEntryData(entry));
  openEditor();
}

// ── SSE ──────────────────────────────────────────────────────

function closeEvents() {
  if (!eventSource) return;
  eventSource.close();
  eventSource = null;
}

function eventSnapshotKey(payload) {
  if (!payload) return '';
  if (payload.publicFeed) return JSON.stringify([payload.publicFeed, payload.publicFeedPage]);
  if (payload.entries && payload.page) return JSON.stringify([payload.entries, payload.page]);
  return JSON.stringify(payload);
}

function openEvents(initialSnapshot = null) {
  closeEvents();
  let initialSnapshotKey = eventSnapshotKey(initialSnapshot);
  const token = getToken();
  const url = token ? `/api/events?token=${encodeURIComponent(token)}` : '/api/events';
  eventSource = new EventSource(url);
  eventSource.onmessage = event => {
    const payload = JSON.parse(event.data);
    if (initialSnapshotKey) {
      const isDuplicate = eventSnapshotKey(payload) === initialSnapshotKey;
      initialSnapshotKey = '';
      if (isDuplicate) return;
    }
    if (payload.sessionExpired) {
      handleSessionExpired();
      return;
    }
    if (payload.entries || payload.summary || payload.attention || payload.viewer) {
      feedController.render(payload);
      return;
    }
    if (payload.publicFeed) {
      feedController.handlePublicUpdate(payload.publicFeed, payload.publicFeedPage);
    }
  };
  eventSource.onerror = () => {};
}

// ── Confirm dialog ───────────────────────────────────────────

function askConfirm({ title, message, okLabel = 'Потвърди' }) {
  els.confirmTitle.textContent = title;
  els.confirmMessage.textContent = message;
  els.confirmOk.textContent = okLabel;
  els.confirmOverlay.classList.add('active');
  return new Promise(resolve => { confirmResolver = resolve; });
}

function closeConfirm(result) {
  els.confirmOverlay.classList.remove('active');
  if (confirmResolver) { confirmResolver(result); confirmResolver = null; }
}

// ── Auth flow ─────────────────────────────────────────────────

async function takeStartupData(authenticated) {
  const startup = globalThis.HowlersStartup;
  if (!startup || startup.consumed || startup.authenticated !== authenticated) return null;
  startup.consumed = true;
  const result = await startup.dataPromise;
  if (!result.ok) throw result.error;
  return result.data;
}

async function hydrateApp() {
  const state = await takeStartupData(true) || await apiFetch('/api/state');
  viewer = { username: state.viewer.username, displayName: state.viewer.displayName || null };
  profileController.setInitialProfile(state.profile || state.viewer);
  setAuthState(true);
  authController.close();
  feedController.render(state);
  openEvents(state);
}

async function logout() {
  closeEvents();
  try { await apiFetch('/api/logout', { method: 'POST' }); } catch {}
  await becomeGuest();
}

async function handleSessionExpired() {
  if (handlingSessionExpiry) return;
  handlingSessionExpiry = true;
  try {
    await becomeGuest();
    authController.showMain();
    authController.open(t('auth_session_expired'));
  } finally {
    handlingSessionExpiry = false;
  }
}

async function becomeGuest() {
  closeEvents();
  clearToken();
  viewer = null;
  feedController.clearState();
  kidsController.render([]);
  profileController.clear();
  closeEditor();
  resetForm();
  setAuthState(false);
  setMobileFamilySettingsOpen(false);
  authController.close();
  const feed = await feedController.loadPublicFeed(await takeStartupData(false));
  openEvents(feed);
}

// ── CRUD ─────────────────────────────────────────────────────

function lockVideoSave(locked) {
  editorUploading = locked;
  els.postVideoField.closest('form').inert = locked;
  els.editorActions.inert = locked;
  els.closeEditorBtn.disabled = locked;
  els.postVideoProgress.hidden = !locked;
  if (locked) els.postVideoProgress.focus({ preventScroll:true });
}

function updateVideoProgress(uploaded, total) {
  const percent = total ? Math.min(100, Math.floor(uploaded * 100 / total)) : 0;
  els.postVideoProgressBar.value = percent;
  const label = t('post_video_uploading', { percent });
  if (els.postVideoProgressLabel.textContent !== label) els.postVideoProgressLabel.textContent = label;
}

async function saveEntry() {
  if (editorSaving) return;
  els.formError.textContent = '';
  clearEditorValidation();
  if (editorTools.isProcessingPhotos()) {
    els.formError.textContent = t('post_photo_wait');
    markEditorValidationError('photo');
    return;
  }
  const id = els.entryId.value;
  const input = entryPayload();
  const includesUpload = videoUploads.hasFiles();
  editorSaving = true;
  try {
    if (includesUpload) {
      lockVideoSave(true);
      updateVideoProgress(0, 0);
      input.videoIds = await videoUploads.upload(updateVideoProgress);
      els.postVideoProgressLabel.textContent = t('post_video_saving');
    } else {
      input.videoIds = videoUploads.videoIds();
    }
    const result = await apiFetch(id ? `/api/howlers/${id}` : '/api/howlers', {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(input),
    });
    videoUploads.commit(input.videoIds);
    if (includesUpload) lockVideoSave(false);
    feedController.render(result.state || await apiFetch('/api/state'));
    resetForm();
    closeEditor();
  } catch (error) {
    els.formError.textContent = error.message;
    if (error.field) markEditorValidationError(error.field);
    else if (includesUpload) markEditorValidationError('video');
  } finally {
    if (editorUploading) lockVideoSave(false);
    editorSaving = false;
  }
}

async function deleteEntry() {
  const id = els.entryId.value;
  if (!id) return;
  const confirmed = await askConfirm({
    title: t('confirm_delete_title'),
    message: t('confirm_delete_message'),
    okLabel: t('confirm_delete_ok'),
  });
  if (!confirmed) return;
  els.formError.textContent = '';
  try {
    const result = await apiFetch(`/api/howlers/${id}`, { method: 'DELETE' });
    feedController.render(result.state || await apiFetch('/api/state'));
    resetForm();
    closeEditor();
  } catch (error) {
    els.formError.textContent = error.message;
  }
}

// ── Boot ─────────────────────────────────────────────────────

async function boot() {
  await initI18n();
  const resettingPassword = authController.openInitialReset();
  await postDetailController.openInitialRoute();
  editorTools.initializeControls();
  if (resettingPassword) {
    clearToken();
    setAuthState(false);
    const feed = await feedController.loadPublicFeed(await takeStartupData(false));
    openEvents(feed);
    return;
  }
  if (!getToken()) {
    setAuthState(false);
    const feed = await feedController.loadPublicFeed(await takeStartupData(false));
    openEvents(feed);
    return;
  }
  try {
    await hydrateApp();
  } catch (error) {
    if (error.status !== 401) throw error;
    clearToken();
    setAuthState(false);
    const feed = await feedController.loadPublicFeed(await takeStartupData(false));
    openEvents(feed);
  }
}

// ── Event listeners ───────────────────────────────────────────

els.navLoginBtn.addEventListener('click', () => { authController.showMain(); authController.open(); });
els.guestLoginBtn.addEventListener('click', () => { authController.showMain(); authController.open(); });
els.navLogoutBtn.addEventListener('click', logout);
els.navAddBtn.addEventListener('click', () => { resetForm(); openEditor(); });
els.mobileFamilySettings.addEventListener('click', () => setMobileFamilySettingsOpen(true));
els.mobileFamilySettingsClose.addEventListener('click', () => setMobileFamilySettingsOpen(false));
els.closeAuthBtn.addEventListener('click', authController.close);

els.closeEditorBtn.addEventListener('click', closeEditor);
els.editorAdvancedToggle.addEventListener('click', () => setEditorAdvancedOpen(!editorAdvancedOpen));
els.saveBtn.addEventListener('click', saveEntry);
els.resetBtn.addEventListener('click', resetForm);
els.deleteBtn.addEventListener('click', deleteEntry);

els.searchInput.addEventListener('input', () => feedController.scheduleRender());

els.feedList.addEventListener('click', async event => {
  const openLink = event.target.closest('[data-open-post-id]');
  if (openLink && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault();
    postDetailController.openPublic(openLink.dataset.openPostId, { entry: feedController.findEntry(openLink.dataset.openPostId) });
    return;
  }
  const shareButton = event.target.closest('[data-share-post-id]');
  if (shareButton) {
    postDetailController.share(feedController.findEntry(shareButton.dataset.sharePostId), shareButton);
    return;
  }
  const editButton = event.target.closest('[data-edit-id]');
  if (editButton) {
    editButton.disabled = true;
    try {
      fillForm(await apiFetch(`/api/howlers/${editButton.dataset.editId}`));
    } catch {
      // A concurrent deletion is reflected by the next state event.
    } finally {
      editButton.disabled = false;
    }
  }
});

els.confirmCancel.addEventListener('click', () => closeConfirm(false));
els.confirmOk.addEventListener('click', () => closeConfirm(true));
bindBackdropDismiss(els.confirmOverlay, () => closeConfirm(false));
bindBackdropDismiss(els.editorOverlay, closeEditor);
bindBackdropDismiss(els.profileModal, profileController.close);
bindBackdropDismiss(els.authModal, authController.close);

kidsController.bindEvents();
postDetailController.bindEvents();
imageViewer.bindEvents();
bindEntryVideos();
datePicker.bindEvents();

document.addEventListener('keydown', event => {
  if (editorUploading) {
    event.preventDefault();
    return;
  }
  if (event.key === 'Tab' && els.feedSidebar.classList.contains('mobile-open')) {
    const focusable = [...els.feedSidebar.querySelectorAll('button, input, select, textarea, a[href]')]
      .filter(element => !element.disabled && element.getClientRects().length);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
    return;
  }
  if (event.key === 'Escape') {
    if (els.confirmOverlay.classList.contains('active')) closeConfirm(false);
    else if (isEditorOpen()) closeEditor();
    else if (els.profileModal.style.display !== 'none') profileController.close();
    else if (els.authModal.style.display !== 'none') authController.close();
    else if (els.feedSidebar.classList.contains('mobile-open')) setMobileFamilySettingsOpen(false);
  }
});

window.matchMedia('(max-width: 860px)').addEventListener('change', event => {
  if (!event.matches) setMobileFamilySettingsOpen(false);
});

for (const eventName of ['resize', 'scroll']) {
  window.visualViewport?.addEventListener(eventName, () => {
    if (isEditorOpen()) syncEditorViewport();
    if (profileController.isOpen()) syncProfileViewport();
  });
}
window.addEventListener('resize', () => {
  if (isEditorOpen()) syncEditorViewport();
  if (profileController.isOpen()) syncProfileViewport();
});

Object.entries(editorValidationFields).forEach(([field, controls]) => {
  controls.forEach(control => {
    const eventName = control.matches('select, input[type="checkbox"]') ? 'change' : 'input';
    control.addEventListener(eventName, () => {
      clearEditorValidation(field);
      els.formError.textContent = '';
    });
  });
});
els.postPhotoPreview.addEventListener('click', event => {
  if (!event.target.closest('[data-remove-photo-index]')) return;
  clearEditorValidation('photo');
  els.formError.textContent = '';
});

resetForm();
boot().then(() => globalThis.appStartup?.ready()).catch(() => globalThis.appStartup?.fail());
