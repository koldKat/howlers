import { apiJson, esc, fmtDate, fmtLocalDate, fmtSize, fmtUptime, numCell } from './admin/core.js';
import { createConfirmDialog, createToast } from './admin/dialogs.js';

const toast = createToast();
const { askConfirm } = createConfirmDialog();
const localeLabels = apiJson('/locales/bg.json').catch(() => ({}));
const lastMarkup = new WeakMap();
let labels = {};

function updateMarkup(element, markup) {
  if (lastMarkup.get(element) === markup) return;
  element.innerHTML = markup;
  lastMarkup.set(element, markup);
}

function renderTableRows(tbody, markup) {
  if (lastMarkup.get(tbody) === markup) return;
  updateMarkup(tbody, markup);
  const headers = Array.from(tbody.closest('table').tHead.rows[0].cells);
  for (const row of tbody.rows) {
    for (const [index, cell] of Array.from(row.cells).entries()) {
      if (cell.colSpan > 1 || cell.classList.contains('actions-cell')) continue;
      const label = document.createElement('span');
      label.className = 'mobile-cell-label';
      label.setAttribute('aria-hidden', 'true');
      label.textContent = headers[index].textContent;
      cell.prepend(label);
    }
  }
}

function labelFor(kind, key) {
  return labels[`${kind}_${key}`] || key;
}

// ── State ────────────────────────────────────────────────────

let allEntries = [];
let entrySearchQuery = '';

// ── Stats ────────────────────────────────────────────────────

async function loadStats() {
  const stats = await apiJson('/api/admin/stats');

  document.getElementById('st-dbsize-val').textContent   = fmtSize(stats.dbSize);
  document.getElementById('st-heap-val').textContent     = fmtSize(stats.heapUsed);
  document.getElementById('st-users-val').textContent    = stats.totalUsers;
  document.getElementById('st-entries-val').textContent  = stats.totalEntries;
  document.getElementById('st-public-val').textContent   = stats.totalPublic;
  document.getElementById('st-favs-val').textContent     = stats.totalFavorites;
  document.getElementById('st-kids-val').textContent     = stats.totalKids;
  document.getElementById('st-sessions-val').textContent = stats.totalSessions;
  document.getElementById('st-uptime-val').textContent   = fmtUptime(stats.uptime);

  renderBreakdown('category-bars', 'category', stats.categories || []);
  renderBreakdown('mood-bars', 'mood', stats.moods || []);
}

function renderBreakdown(containerId, kind, items) {
  const el = document.getElementById(containerId);
  if (!items.length) {
    updateMarkup(el, '<span class="cell-muted">Няма данни</span>');
    return;
  }
  const max = Math.max(...items.map(item => item.total), 1);
  updateMarkup(el, items.map(item => `
    <div class="bar-row">
      <span class="bar-label">${esc(labelFor(kind, item.label))}</span>
      <div class="bar-track" aria-hidden="true"><div class="bar-fill" style="width:${Math.round((item.total / max) * 100)}%"></div></div>
      <span class="bar-count">${item.total}</span>
    </div>
  `).join(''));
}

// ── Entries ──────────────────────────────────────────────────

async function loadEntries() {
  allEntries = await apiJson('/api/admin/entries');
  renderEntries();
}

function renderEntries() {
  const tbody = document.getElementById('entries-body');
  const q = entrySearchQuery.toLowerCase();
  const filtered = q
    ? allEntries.filter(e =>
        [e.username, e.title, e.childName, e.category, e.mood, e.happenedOn,
          labelFor('category', e.category), labelFor('mood', e.mood), fmtLocalDate(e.happenedOn)]
          .join(' ').toLowerCase().includes(q))
    : allEntries;

  if (!filtered.length) {
    renderTableRows(tbody, `<tr role="row"><td role="cell" colspan="11" class="loading-cell">${q ? 'Няма записи по този филтър.' : 'Още няма записи.'}</td></tr>`);
    return;
  }
  renderTableRows(tbody, filtered.map(e => `
    <tr role="row" data-entry-id="${e.id}">
      <td role="cell" class="num-cell cell-muted">${e.id}</td>
      <td role="cell" class="user-cell"><strong>${esc(e.username)}</strong></td>
      <td role="cell">${esc(e.childName)}</td>
      <td role="cell" class="admin-entry-title"><span>${esc(e.title)}</span></td>
      <td role="cell"><span class="pill pill-private">${esc(labelFor('category', e.category))}</span></td>
      <td role="cell" class="cell-muted">${esc(labelFor('mood', e.mood))}</td>
      <td role="cell" class="cell-muted" data-date>${esc(fmtLocalDate(e.happenedOn))}</td>
      <td role="cell" data-date>${fmtDate(e.updatedAt)}</td>
      <td role="cell" class="center-col">
        <span class="pill ${e.isPublic ? 'pill-public' : 'pill-private'}">${e.isPublic ? 'Публичен' : 'Личен'}</span>
      </td>
      <td role="cell" class="center-col">${e.isFavorite ? '<span class="pill pill-fav">★</span>' : '<span class="cell-muted">-</span>'}</td>
      <td role="cell" class="actions-cell">
        <div class="row-actions">
          <button class="btn-sm btn-sm-toggle ${e.isPublic ? 'is-public' : ''}" data-action="toggle-public" data-id="${e.id}">${e.isPublic ? 'Направи личен' : 'Направи публичен'}</button>
          <button class="btn-sm btn-sm-danger" data-action="delete-entry" data-id="${e.id}">Изтрий</button>
        </div>
      </td>
    </tr>
  `).join(''));
}

async function toggleEntryPublic(id) {
  const res = await apiJson(`/api/admin/entries/${id}`, { method: 'PATCH' });
  const entry = allEntries.find(e => e.id === id);
  if (entry) entry.isPublic = res.isPublic;
  renderEntries();
  await loadStats();
  toast(res.isPublic ? 'Записът вече е публичен.' : 'Записът вече е личен.');
}

async function deleteEntry(id) {
  const ok = await askConfirm({
    title: 'Изтриване на запис',
    message: 'Записът ще бъде изтрит завинаги. Това действие не може да се отмени.',
    okLabel: 'Изтрий'
  });
  if (!ok) return;
  await apiJson(`/api/admin/entries/${id}`, { method: 'DELETE' });
  allEntries = allEntries.filter(e => e.id !== id);
  renderEntries();
  await loadStats();
  toast('Записът е изтрит.');
}

// ── Users ────────────────────────────────────────────────────

async function loadUsers() {
  const users = await apiJson('/api/admin/users');
  const tbody = document.getElementById('users-body');
  if (!users.length) {
    renderTableRows(tbody, '<tr role="row"><td role="cell" colspan="11" class="loading-cell">Още няма потребители.</td></tr>');
    return;
  }
  renderTableRows(tbody, users.map(u => `
    <tr role="row" data-user-id="${u.id}">
      <td role="cell" class="num-cell cell-muted">${u.id}</td>
      <td role="cell" class="user-cell"><strong>${esc(u.username)}</strong></td>
      <td role="cell" class="cell-muted">${esc(u.locale)}</td>
      <td role="cell" data-date>${fmtDate(u.createdAt)}</td>
      ${numCell(u.entryCount)}
      ${numCell(u.publicCount)}
      ${numCell(u.favoriteCount)}
      <td role="cell" data-date>${fmtDate(u.lastEntryAt)}</td>
      ${numCell(u.sessionCount)}
      <td role="cell"><span class="pill ${u.isLocked ? 'pill-locked' : 'pill-public'}">${u.isProtected ? 'Защитен' : u.isManualLock ? 'Заключен' : u.isLocked ? 'Временно заключен' : 'Активен'}</span></td>
      <td role="cell" class="actions-cell">
        <div class="row-actions">
          <button class="btn-sm btn-sm-warn" data-action="clear-sessions" data-id="${u.id}">Изчисти сесиите</button>
          ${u.isProtected
            ? ''
            : `<button class="btn-sm ${u.isLocked ? 'btn-sm-toggle' : 'btn-sm-warn'}" data-action="toggle-user-lock" data-id="${u.id}" data-username="${esc(u.username)}" data-locked="${u.isLocked}">${u.isLocked ? 'Отключи' : 'Заключи'}</button>
               <button class="btn-sm btn-sm-danger" data-action="delete-user" data-id="${u.id}" data-username="${esc(u.username)}">Изтрий потребителя</button>`}
        </div>
      </td>
    </tr>
  `).join(''));
}

async function toggleUserLock(userId, username, currentlyLocked) {
  const locking = !currentlyLocked;
  const ok = await askConfirm({
    title: locking ? `Заключване на „${username}“` : `Отключване на „${username}“`,
    message: locking
      ? 'Потребителят ще бъде изкаран от всички устройства и няма да може да влиза, докато не го отключиш.'
      : 'Потребителят отново ще може да влиза в профила си.',
    okLabel: locking ? 'Заключи' : 'Отключи'
  });
  if (!ok) return;
  await apiJson(`/api/admin/users/${userId}/lock`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ locked: locking }),
  });
  toast(locking ? 'Профилът е заключен.' : 'Профилът е отключен.');
  await loadUsers();
}

// SMTP settings
const mailForm = document.getElementById('mail-settings-form');

async function loadMailSettings() {
  const settings = await apiJson('/api/admin/mail');
  mailForm.elements.host.value = settings.host || '';
  mailForm.elements.port.value = settings.port || 465;
  mailForm.elements.security.value = settings.security || 'tls';
  mailForm.elements.username.value = settings.username || '';
  mailForm.elements.password.value = '';
  mailForm.elements.sender.value = settings.sender || '';
  const status = document.getElementById('mail-status');
  status.textContent = settings.configured ? 'Настроен' : 'Не е настроен';
  status.className = `pill ${settings.configured ? 'pill-public' : 'pill-private'}`;
}

mailForm.addEventListener('submit', async event => {
  event.preventDefault();
  const fields = new FormData(mailForm);
  const body = Object.fromEntries(fields.entries());
  body.port = Number(body.port);
  const result = document.getElementById('mail-result');
  result.textContent = '';
  try {
    await apiJson('/api/admin/mail', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    result.textContent = 'Настройките са запазени.';
    await loadMailSettings();
  } catch (error) {
    result.textContent = error.message;
  }
});

document.getElementById('mail-test-btn').addEventListener('click', async event => {
  const button = event.currentTarget;
  const result = document.getElementById('mail-result');
  button.disabled = true;
  result.textContent = 'Изпращане...';
  try {
    await apiJson('/api/admin/mail/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: mailForm.elements.sender.value }),
    });
    result.textContent = 'Тестовият имейл е изпратен.';
  } catch (error) {
    result.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

async function clearUserSessions(userId) {
  const ok = await askConfirm({
    title: 'Изчистване на сесии',
    message: 'Потребителят ще бъде изкаран от всички активни сесии.',
    okLabel: 'Изчисти сесиите'
  });
  if (!ok) return;
  await apiJson(`/api/admin/users/${userId}/sessions`, { method: 'DELETE' });
  toast('Сесиите са изчистени. Потребителят ще бъде излязъл.');
  await loadUsers();
}

async function deleteUser(userId, username) {
  const ok = await askConfirm({
    title: `Изтриване на „${username}“`,
    message: 'Потребителят, всички негови записи, деца и сесии ще бъдат изтрити завинаги. Това не може да се отмени.',
    okLabel: 'Изтрий потребителя'
  });
  if (!ok) return;
  try {
    await apiJson(`/api/admin/users/${userId}`, { method: 'DELETE' });
  } catch (error) {
    toast(error.message || 'Потребителят не може да бъде изтрит.');
    return;
  }
  toast(`Потребителят „${username}“ е изтрит.`);
  await loadAll();
}

// ── Vacuum ───────────────────────────────────────────────────

async function vacuumDb() {
  const btn = document.getElementById('vacuum-btn');
  btn.disabled = true;
  btn.textContent = 'Работи...';
  try {
    await apiJson('/api/admin/vacuum', { method: 'POST' });
    toast('Базата е оптимизирана и WAL промените са записани.');
    await loadStats();
  } finally {
    btn.disabled = false;
    btn.textContent = 'Оптимизирай БД';
  }
}

// ── Refresh ──────────────────────────────────────────────────

let refreshRequest;
const refreshButton = document.getElementById('refresh-btn');
const refreshStatus = document.getElementById('refresh-countdown');
const refreshTime = new Intl.DateTimeFormat('bg-BG', { hour: '2-digit', minute: '2-digit' });

function loadAll() {
  if (refreshRequest) return refreshRequest;
  refreshButton.disabled = true;
  refreshRequest = Promise.all([loadStats(), loadEntries(), loadUsers()])
    .then(() => { refreshStatus.textContent = `Обновено в ${refreshTime.format(new Date())}`; })
    .finally(() => {
      refreshRequest = null;
      refreshButton.disabled = false;
    });
  return refreshRequest;
}

function reportError(error) {
  toast(error.message || 'Заявката е неуспешна.');
}

// ── Event delegation ─────────────────────────────────────────

document.addEventListener('click', async event => {
  const btn = event.target.closest('[data-action]');
  if (!btn || btn.hasAttribute('aria-busy')) return;
  const { action, id, username, locked } = btn.dataset;
  const numId = Number(id);
  btn.setAttribute('aria-busy', 'true');
  try {
    if (action === 'toggle-public') await toggleEntryPublic(numId);
    if (action === 'delete-entry') await deleteEntry(numId);
    if (action === 'clear-sessions') await clearUserSessions(numId);
    if (action === 'toggle-user-lock') await toggleUserLock(numId, username, locked === 'true');
    if (action === 'delete-user') await deleteUser(numId, username);
  } catch (error) {
    reportError(error);
  } finally {
    btn.removeAttribute('aria-busy');
  }
});

refreshButton.addEventListener('click', async () => {
  try {
    await loadAll();
    toast('Данните са обновени.');
  } catch (error) {
    reportError(error);
  }
});

document.getElementById('vacuum-btn').addEventListener('click', () => vacuumDb().catch(reportError));

document.getElementById('entry-search').addEventListener('input', e => {
  entrySearchQuery = e.target.value.trim();
  renderEntries();
});

// ── Boot ─────────────────────────────────────────────────────

localeLabels.then(dict => {
  labels = dict;
  return loadAll();
}).catch(reportError);
loadMailSettings().catch(reportError);
setInterval(() => {
  if (!document.hidden && !document.getElementById('confirm-overlay').classList.contains('active')) {
    loadAll().catch(reportError);
  }
}, 30_000);
