import { t } from '../i18n.js';
import { apiFetch } from './api.js';
import {
  activateDeferredPhotos,
  categoryClass,
  categoryLabel,
  entryMetaLine,
  renderEntryPhotos,
  renderInlineContent,
} from './entry-presentation.js';
import { escapeHtml } from './format.js';
import { renderEntryVideos } from './entry-videos.js';

export function createFeedController(els, { feedLoader, onKids, onProfileState, onViewer }) {
  let latestState = null;
  let latestFeed = [];
  let publicFeedPage = null;
  let renderTimer = null;
  let requestSequence = 0;
  let pendingRequest = null;
  let retryPage = null;
  let displayedKey = null;
  let displayedCount = 0;
  let photoCleanups = [];
  const observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(records => {
        if (records.some(record => record.isIntersecting)) loadNextPage();
      }, { rootMargin: '240px 0px' })
    : null;

  function formatDateTimeFromUnix(value) {
    return value ? new Date(Number(value) * 1000).toLocaleString('bg-BG') : t('date_na');
  }

  function query() {
    return els.searchInput.value.trim();
  }

  function usesPublicFeed() {
    return !latestState?.viewer || (!query() && latestState.summary?.total === 0);
  }

  function pageUrl(path, offset, search = query()) {
    const params = new URLSearchParams({ offset: String(offset || 0) });
    if (search) params.set('q', search);
    return `${path}?${params}`;
  }

  function entryCard(entry, editable, eagerPhotos = false) {
    const title = entry.isPublic
      ? `<a class="list-item-title public-entry-link" data-open-post-id="${entry.id}" href="/posts/${entry.id}">${renderInlineContent(entry.title)}</a>`
      : `<div class="list-item-title">${renderInlineContent(entry.title)}</div>`;
    return `<article class="list-item">
      <div class="list-item-head">
        <div>${title}<div class="meta-line">${entryMetaLine(entry)}</div></div>
        ${entry.category ? `<span class="badge ${escapeHtml(categoryClass(entry.category))}">${escapeHtml(categoryLabel(entry.category))}</span>` : ''}
      </div>
      ${entry.content ? `<div class="entry-content">${renderInlineContent(entry.content)}</div>` : ''}
      ${renderEntryVideos(entry)}
      ${renderEntryPhotos(entry, { eagerFirst: eagerPhotos })}
      ${editable ? `<div class="entry-meta">
        ${entry.isFavorite ? `<span class="tag-chip favorite-chip">${escapeHtml(t('tag_favorite'))}</span>` : ''}
        ${(entry.tags || []).map(tag => `<span class="tag-chip">${escapeHtml(tag)}</span>`).join('')}
      </div>` : ''}
      <div class="entry-actions">
        ${entry.isPublic ? `<a class="secondary-link" data-open-post-id="${entry.id}" href="/posts/${entry.id}">${escapeHtml(t('entry_open_btn'))}</a>` : ''}
        <button class="secondary-link" data-share-post-id="${entry.id}">${escapeHtml(t('post_share_btn'))}</button>
        ${editable ? `<button class="secondary-link" data-edit-id="${entry.id}">${escapeHtml(t('entry_edit_btn'))}</button>` : ''}
      </div>
    </article>`;
  }

  function renderChips(target, items, labelBuilder) {
    target.innerHTML = items.length
      ? items.map(item => `<span class="data-chip">${escapeHtml(labelBuilder(item))}</span>`).join('')
      : `<span class="data-chip">${escapeHtml(t('no_data_chip'))}</span>`;
  }

  function feedKey() {
    return JSON.stringify([usesPublicFeed() ? 'public' : latestState.viewer.id, query()]);
  }

  function currentPage() {
    return usesPublicFeed() ? publicFeedPage : latestState?.entriesPage;
  }

  function renderLoadMore() {
    observer?.disconnect();
    const loading = !!pendingRequest;
    const mayLoad = !renderTimer && displayedKey === feedKey() && currentPage()?.hasMore;
    els.feedLoadStatus.textContent = loading ? t('feed_loading') : '';
    els.feedLoadButton.textContent = t(retryPage ? 'feed_retry' : 'feed_load_more');
    els.feedLoadButton.hidden = loading || (!retryPage && (!mayLoad || !!observer));
    els.feedLoadMore.hidden = !(loading || retryPage || mayLoad);
    if (!loading && !retryPage && mayLoad) observer?.observe(els.feedLoadMore);
  }

  function releasePhotos() {
    for (const cleanup of photoCleanups) cleanup();
    photoCleanups = [];
  }

  function writeCards(entries, editable, append) {
    if (append) {
      if (entries.length) {
        const batch = document.createElement('template');
        batch.innerHTML = entries.map(entry => entryCard(entry, editable)).join('');
        photoCleanups.push(activateDeferredPhotos(batch.content, { eagerFirst: false }));
        els.feedList.append(batch.content);
      }
    } else {
      releasePhotos();
      els.feedList.innerHTML = entries.length
        ? entries.map((entry, index) => entryCard(entry, editable, index === 0)).join('')
        : `<div class="empty-state">${escapeHtml(query() ? t('empty_no_filter_match') : t('feed_empty'))}</div>`;
      photoCleanups.push(activateDeferredPhotos(els.feedList));
    }
    displayedKey = feedKey();
    displayedCount = append ? displayedCount + entries.length : entries.length;
    renderLoadMore();
  }

  function mergeEntries(previous, batch) {
    const seen = new Set(previous.map(entry => entry.id));
    return batch.filter(entry => {
      if (seen.has(entry.id)) return false;
      seen.add(entry.id);
      return true;
    });
  }

  function renderPublicFeed(entries = latestFeed, page = publicFeedPage, append = false) {
    const batch = append ? mergeEntries(latestFeed, entries) : entries;
    latestFeed = append ? [...latestFeed, ...batch] : batch;
    publicFeedPage = page || null;
    writeCards(batch, false, append);
  }

  function renderArchive(entries, page, append = false) {
    const previous = latestState.entries || [];
    const batch = append ? mergeEntries(previous, entries) : entries;
    const all = append ? [...previous, ...batch] : batch;
    latestState = { ...latestState, entries: all, entriesPage: page };
    const total = latestState.summary.total;
    els.archiveKicker.textContent = query()
      ? t('archive_kicker_search', { shown: all.length, total: page?.total || 0 })
      : t(total === 1 ? 'archive_kicker_all_one' : 'archive_kicker_all_many', { total });
    writeCards(batch, true, append);
  }

  async function loadPublicFeed(preloaded = null) {
    cancelRequest();
    const sequence = requestSequence;
    feedLoader.show(t('feed_loading'));
    try {
      const result = preloaded || await fetch(pageUrl('/api/feed', 0), { signal: globalThis.appStartup?.pending ? AbortSignal.timeout(20000) : undefined }).then(response => {
        if (!response.ok) throw new Error('Feed request failed');
        return response.json();
      });
      if (sequence !== requestSequence) return null;
      renderPublicFeed(result.entries || [], result.page);
      return result;
    } catch (error) {
      if (sequence !== requestSequence) return null;
      if (globalThis.appStartup?.pending) throw error;
      renderPublicFeed([], null);
      retryPage = { offset: 0, targetCount: 0 };
      renderLoadMore();
      return null;
    }
  }

  function render(state) {
    cancelRequest();
    const previousEntries = latestState?.entries || [];
    const previousPage = latestState?.entriesPage;
    const incomingEntries = state.entries || [];
    const incomingPage = state.entriesPage;
    latestState = state;
    const preserve = displayedKey === feedKey() && displayedCount > (currentPage()?.limit || state.publicFeedPage?.limit || 0);
    if ((!usesPublicFeed() && query()) || preserve) {
      if (!usesPublicFeed()) latestState = { ...state, entries: previousEntries, entriesPage: previousPage };
      scheduleRender(0, preserve ? displayedCount : 0);
    }
    if (state.viewer) onViewer(state.viewer);
    onProfileState(state);

    els.heroMeta.textContent = state.summary.total
      ? t(state.summary.total === 1 ? 'hero_meta_with_data_one' : 'hero_meta_with_data_many', {
          total: state.summary.total,
          date: formatDateTimeFromUnix(state.summary.lastUpdatedAt),
        })
      : t('hero_meta_empty');
    els.summaryKicker.textContent = state.summary.total
      ? t('summary_kicker_with_data', {
          total: state.summary.total,
          stories: t(state.summary.total === 1 ? 'summary_story_one' : 'summary_story_many'),
          kids: state.summary.kids,
          children: t(state.summary.kids === 1 ? 'summary_kid_one' : 'summary_kid_many'),
        })
      : t('summary_kicker_empty');
    els.totalStat.textContent = String(state.summary.total || 0);
    els.totalSub.textContent = state.summary.total ? t('total_sub_with_data') : t('total_sub_empty');
    els.favoriteStat.textContent = String(state.summary.favorites || 0);
    els.favoriteSub.textContent = state.summary.favorites ? t('favorites_sub_with_data') : t('favorites_sub_empty');
    els.kidsStat.textContent = String(state.summary.kids || 0);
    els.kidsSub.textContent = state.summary.kidsBreakdown.length
      ? state.summary.kidsBreakdown.map(item => `${item.childName} ${item.total}`).join(' \u2022 ')
      : t('kids_sub_empty');
    renderChips(els.categoryStrip, state.summary.categories || [], item => `${categoryLabel(item.label)} ${item.total}`);
    renderChips(els.kidsStrip, state.summary.kidsBreakdown || [], item => `${item.childName} ${item.total}`);
    if (state.kids) onKids(state.kids);

    if (renderTimer) return;
    if (usesPublicFeed()) {
      els.archiveKicker.textContent = '';
      renderPublicFeed(state.publicFeed || [], state.publicFeedPage);
    } else {
      renderArchive(incomingEntries, incomingPage);
    }
  }

  function cancelRequest() {
    requestSequence++;
    pendingRequest?.abort();
    pendingRequest = null;
    retryPage = null;
    clearTimeout(renderTimer);
    renderTimer = null;
  }

  async function loadPage(offset = 0, targetCount = 0) {
    if (pendingRequest) return;
    const authenticatedArchive = !usesPublicFeed();
    const key = feedKey();
    const search = query();
    const sequence = ++requestSequence;
    const controller = new AbortController();
    pendingRequest = controller;
    retryPage = null;
    renderLoadMore();
    const fetchBatch = at => {
      if (authenticatedArchive) return apiFetch(pageUrl('/api/howlers', at, search), { signal: controller.signal });
      return fetch(pageUrl('/api/feed', at, search), { signal: controller.signal }).then(response => {
        if (!response.ok) throw new Error('Feed request failed');
        return response.json();
      });
    };
    try {
      let { entries, page } = await fetchBatch(offset);
      entries = entries || [];
      while (offset === 0 && entries.length < targetCount && page?.hasMore && sequence === requestSequence) {
        const nextOffset = page.nextOffset;
        const next = await fetchBatch(nextOffset);
        entries.push(...mergeEntries(entries, next.entries || []));
        page = next.page;
        if (page?.nextOffset <= nextOffset) break;
      }
      if (sequence !== requestSequence || key !== feedKey()) return;
      if (offset > 0 && page?.hasMore && page.nextOffset <= offset) page = { ...page, hasMore: false };
      if (authenticatedArchive) renderArchive(entries, page, offset > 0);
      else renderPublicFeed(entries, page, offset > 0);
    } catch {
      if (sequence === requestSequence) retryPage = { offset, targetCount };
    } finally {
      if (sequence === requestSequence) {
        pendingRequest = null;
        renderLoadMore();
      }
    }
  }

  function scheduleRender(delay = 180, targetCount = 0) {
    cancelRequest();
    renderTimer = setTimeout(() => {
      renderTimer = null;
      loadPage(0, targetCount);
    }, delay);
    renderLoadMore();
  }

  function loadNextPage() {
    if (pendingRequest || renderTimer || retryPage || displayedKey !== feedKey()) return;
    const page = currentPage();
    if (page?.hasMore && page.nextOffset > (page.offset || 0)) loadPage(page.nextOffset);
  }

  function handlePublicUpdate(entries, page) {
    cancelRequest();
    if (query() || (displayedKey === feedKey() && displayedCount > (page?.limit || 0))) {
      scheduleRender(0, displayedKey === feedKey() ? displayedCount : 0);
      return;
    }
    renderPublicFeed(entries, page);
  }

  els.feedLoadButton.addEventListener('click', () => {
    if (retryPage) loadPage(retryPage.offset, retryPage.targetCount);
    else loadNextPage();
  });

  function findEntry(id) {
    const numericId = Number(id);
    return (latestState?.entries || []).find(entry => entry.id === numericId)
      || latestFeed.find(entry => entry.id === numericId)
      || null;
  }

  return {
    clearState: () => {
      latestState = null;
      latestFeed = [];
      publicFeedPage = null;
      cancelRequest();
      displayedKey = null;
      displayedCount = 0;
      releasePhotos();
      els.searchInput.value = '';
      renderLoadMore();
    },
    currentState: () => latestState,
    findEntry,
    handlePublicUpdate,
    loadPublicFeed,
    render,
    scheduleRender,
  };
}
