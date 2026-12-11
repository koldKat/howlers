#!/usr/bin/env node

const assert = require('assert/strict');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const Database = require('better-sqlite3');
const { buildMultiChildAgeNote, calculateAgeAtDate } = require('../server/entry-ages');
const { formatBulgarianDate } = require('../server/date-validation');
const domain = require('../shared/domain');

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'howlers-regression-'));
const databasePath = path.join(tempDir, 'database.sqlite');
const port = 3197;
const baseUrl = `http://127.0.0.1:${port}`;
const root = path.join(__dirname, '..');
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

const server = spawn(process.execPath, ['server.js'], {
  cwd: root,
  env: {
    ...process.env,
    PORT: String(port),
    DATABASE_PATH: databasePath,
    HOWLERS_VIDEO_DIR: path.join(tempDir, 'videos'),
    DISABLE_BACKUPS: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

let serverOutput = '';
server.stdout.on('data', chunk => { serverOutput += chunk; });
server.stderr.on('data', chunk => { serverOutput += chunk; });

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (server.exitCode !== null) throw new Error(`Server exited early:\n${serverOutput}`);
    try {
      const response = await fetch(`${baseUrl}/api/feed`);
      if (response.ok) return;
    } catch {}
    await sleep(50);
  }
  throw new Error(`Server did not start:\n${serverOutput}`);
}

async function request(pathname, {
  token, method = 'GET', body, bodyText, raw = false, binary = false, headers: extraHeaders = {},
} = {}) {
  const headers = { ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined || bodyText !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers,
    body: bodyText !== undefined ? bodyText : body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    headers: response.headers,
    body: binary ? Buffer.from(await response.arrayBuffer()) : raw ? await response.text() : await response.json(),
  };
}

async function register(username, password = 'secret12', email = '') {
  const result = await request('/api/register', {
    method: 'POST',
    body: { username, password, email },
  });
  assert.equal(result.status, 200);
  assert.ok(result.body.token);
  return result.body.token;
}

function entryBody(overrides = {}) {
  return {
    childName: 'Mila',
    title: 'Test entry',
    quote: 'Hello',
    story: '',
    category: 'said',
    happenedOn: '2026-06-01',
    ageNote: '4',
    mood: 'golden',
    photo: '',
    tags: ['family', 'test'],
    isFavorite: true,
    isPublic: false,
    ...overrides,
  };
}

function localDateString(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function main() {
  assert.equal(formatBulgarianDate('2026-09-02'), '02/09/2026');
  assert.equal(formatBulgarianDate('2026-05-09'), '09/05/2026');
  assert.equal(formatBulgarianDate('invalid'), 'invalid');
  assert.equal(domain.brand.name, 'Семейни бисери');
  assert.ok(domain.categories.includes('said'));
  assert.ok(domain.emoticons.includes('angry'));
  assert.equal(buildMultiChildAgeNote(
    ['Mila', 'Niki'],
    [{ name: 'Mila', dob: '2022-01-15' }, { name: 'Niki', dob: '2021-05-04' }],
    '2026-06-01'
  ), 'Mila: 4 г. 4 мес.; Niki: 5 г.');
  assert.equal(calculateAgeAtDate('2019-01-12', '2026-05-09'), '7 г. 3 мес.');
  await waitForServer();

  let result = await request('/', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /<title>Детски бисери и семейни истории \| Семейни бисери<\/title>/);
  assert.match(result.body, /<meta name="description" content="Детски бисери, смешни детски реплики/);
  assert.match(result.body, /"@type":"WebSite"/);
  assert.match(result.body, /<script src="\/js\/domain\.js"><\/script>/);
  assert.match(result.body, /<head>[\s\S]*<script src="\/js\/startup\.js"><\/script>[\s\S]*<\/head>/);
  assert.match(result.body, /<script type="module" src="\/js\/app\.js"><\/script>/);
  assert.match(result.body, /id="happened-on" data-date-picker[^>]*placeholder="дд\/мм\/гггг"/);
  assert.match(result.body, /id="kid-dob-input" data-date-picker[^>]*placeholder="дд\/мм\/гггг"/);
  assert.match(result.body, /id="date-picker-dialog"/);
  assert.match(result.body, /id="image-viewer-dialog"/);
  assert.match(result.body, /id="feed-load-more"/);
  assert.match(result.body, /id="feed-load-status" role="status"/);
  assert.match(result.body, /id="feed-load-button"/);
  assert.doesNotMatch(result.body, /id="feed-pagination"/);
  assert.match(result.body, /id="post-photo-input"[^>]*multiple/);
  assert.match(result.body, /id="post-photo-preview" class="post-photo-preview-grid"/);
  assert.match(result.body, /<nav class="site-nav">[\s\S]*id="mobile-family-settings"[\s\S]*<\/nav>/);
  assert.match(result.body, /class="mobile-family-settings-icon"/);
  assert.match(result.body, /id="mobile-family-settings-close"/);

  result = await request('/%E0%A4%A', { raw: true });
  assert.equal(result.status, 400);
  assert.match(result.body, /Невалиден адрес/);

  result = await request('/emoticons.svg', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /<symbol id="happy"/);
  assert.match(result.body, /<symbol id="proud"/);
  assert.match(result.body, /<symbol id="angry"/);
  assert.match(result.body, /<symbol id="cool"/);

  result = await request('/js/domain.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /HowlersDomain/);

  const staticResponse = await fetch(`${baseUrl}/js/app.js`);
  assert.equal(staticResponse.status, 200);
  assert.equal(staticResponse.headers.get('cache-control'), 'no-cache');
  const staticEtag = staticResponse.headers.get('etag');
  assert.ok(staticEtag);
  await staticResponse.arrayBuffer();
  const revalidatedStatic = await fetch(`${baseUrl}/js/app.js`, {
    headers: { 'If-None-Match': staticEtag },
  });
  assert.equal(revalidatedStatic.status, 304);
  assert.equal(revalidatedStatic.headers.get('cache-control'), 'no-cache');

  result = await request('/js/app.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /createFeedController/);
  assert.match(result.body, /kidsController\.render\(\[\]\)/);
  assert.match(result.body, /window\.visualViewport/);
  assert.match(result.body, /syncOverlayViewport\(els\.profileModal, 'profile'\)/);
  assert.match(result.body, /profileController\.isOpen\(\)/);
  assert.match(result.body, /await postDetailController\.openInitialRoute\(\);\s+editorTools\.initializeControls\(\)/);
  assert.match(result.body, /els\.editorDialog\.scrollTop = 0/);
  assert.match(result.body, /async function hydrateApp\(\)\s*\{\s*const state = await takeStartupData\(true\) \|\| await apiFetch\('\/api\/state'\)/);
  assert.match(result.body, /function eventSnapshotKey\(payload\)/);
  assert.match(result.body, /const isDuplicate = eventSnapshotKey\(payload\) === initialSnapshotKey/);
  assert.match(result.body, /if \(isDuplicate\) return/);
  assert.match(result.body, /openEvents\(state\)/);
  assert.match(result.body, /els\.feedList\.addEventListener\('click', async event =>/);
  assert.match(result.body, /fillForm\(await apiFetch\(`\/api\/howlers\/\$\{editButton\.dataset\.editId\}`\)\)/);
  assert.doesNotMatch(result.body, /latestKids/);

  result = await request('/js/startup.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /localePromise: capture\(jsonRequest\('\/locales\/bg\.json'\)\)/);
  assert.match(result.body, /jsonRequest\('\/api\/state'/);
  assert.match(result.body, /jsonRequest\('\/api\/feed\?offset=0'\)/);

  result = await request('/js/i18n.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /HowlersStartup\?\.localePromise/);

  result = await request('/', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /id="profile-card"[^>]*tabindex="-1"/);

  result = await request('/js/app/profile.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /elements\.profileCard\.focus\(\{ preventScroll: true \}\)/);

  result = await request('/js/app/editor-tools.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /getPhotos:\s*\(\) => \[\.\.\.postPhotos\]/);
  assert.match(result.body, /isProcessingPhotos:\s*\(\) => processingPhotos/);
  assert.match(result.body, /workId === photoWorkId/);
  assert.match(result.body, /data-remove-photo-index/);

  result = await request('/css/style.css', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /--editor-viewport-height/);
  assert.match(result.body, /--profile-viewport-height/);
  assert.match(result.body, /#profile-modal\s*\{[\s\S]*top:\s*var\(--profile-viewport-top[\s\S]*height:\s*var\(--profile-viewport-height[\s\S]*align-items:\s*stretch/);
  assert.match(result.body, /\.profile-card\s*>\s*\.panel-head\s*\{[\s\S]*position:\s*sticky/);
  assert.doesNotMatch(result.body, /#profile-modal\s*\{\s*padding:\s*0;\s*align-items:\s*flex-end/);
  assert.match(result.body, /\.editor-dialog-head\s*\{[\s\S]*position: sticky/);
  assert.match(result.body, /\.post-detail-dialog\[data-server-rendered\]\[open\]/);
  assert.match(result.body, /\.post-detail-dialog\[data-server-rendered\]\[open\]\s*\{[\s\S]*?top:\s*50%[\s\S]*?transform:\s*translate\(-50%,\s*-50%\)/);
  assert.match(result.body, /\.post-detail-dialog\s*\{[\s\S]*?height:\s*fit-content/);
  assert.match(result.body, /\.post-detail-footer:has\(#post-detail-share\[hidden\]\):has\(\.post-detail-share-status:empty\)/);
  assert.doesNotMatch(result.body, /\.post-detail-dialog\s*\{\s*width:\s*100vw;\s*height:\s*100dvh;/);
  assert.match(result.body, /\.entry-content\s*\{[\s\S]*text-align: justify/);
  assert.match(result.body, /\.entry-photo-gallery\s*\{[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(result.body, /\.post-photo-preview-grid\s*\{[\s\S]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(result.body, /input\.editor-field-invalid[\s\S]*border-color:\s*#cf3f5b/);
  assert.match(result.body, /#mobile-family-settings,\s*\.mobile-sidebar-head\s*\{ display: none; \}/);
  assert.match(result.body, /@media \(max-width: 860px\)[\s\S]*#mobile-family-settings\s*\{ display: inline-flex; \}/);
  assert.match(result.body, /\.site-nav\s*\{[\s\S]*background:[\s\S]*#9fe2ff/);
  assert.match(result.body, /\.kid-add-form\s*>\s*button\s*\{\s*width:\s*100%/);
  assert.doesNotMatch(result.body, /\.kid-add-form button\s*\{\s*width:\s*100%/);
  assert.match(result.body, /\.date-picker-trigger svg\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%/);

  result = await request('/js/app/feed.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /export function createFeedController/);
  assert.match(result.body, /\/api\/howlers/);
  assert.match(result.body, /new IntersectionObserver/);
  assert.match(result.body, /function loadNextPage/);
  assert.match(result.body, /feedList\.append\(batch\.content\)/);
  assert.match(result.body, /function usesPublicFeed/);
  assert.match(result.body, /pendingRequest\?\.abort\(\)/);
  assert.match(result.body, /els\.searchInput\.value = ''/);

  result = await request('/js/app/entry-presentation.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /loading="lazy" decoding="async"/);
  assert.match(result.body, /export function activateDeferredPhotos/);
  assert.match(result.body, /IntersectionObserver/);
  assert.match(result.body, /Authorization: `Bearer \$\{token\}`/);
  assert.match(result.body, /priority: image\.dataset\.photoPriority === 'high' \? 'high' : 'low'/);
  assert.match(result.body, /load\(firstImage\);\s+loadRemaining\(\)/);

  result = await request('/js/app/post-detail.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /prepareDialog\(entry\.isPublic && !isPrivateLink\)/);
  assert.match(result.body, /<h1 class="list-item-title">/);
  assert.match(result.body, /restoreBaseMetadata/);

  result = await request('/js/app/kids.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /export function createKidsController/);

  result = await request('/js/app/child-picker.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /const selectedCount = selectedKids\.length \+ customNames\(\)\.length/);
  assert.match(result.body, /ages\.map\(\(\{ kid, age \}\) => `\$\{kid\.name\}: \$\{age\}`\)\.join\('; '\)/);

  const manifestResponse = await fetch(`${baseUrl}/site.webmanifest`);
  assert.equal(manifestResponse.status, 200);
  assert.match(manifestResponse.headers.get('content-type') || '', /^application\/manifest\+json/);
  const manifest = await manifestResponse.json();
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.background_color, '#fff6dc');
  assert.equal(manifest.theme_color, '#57b9ff');
  assert.deepEqual(manifest.icons.map(icon => icon.purpose), ['any', 'any maskable', 'any maskable']);

  const iconResponse = await fetch(`${baseUrl}/icons/app-icon-sky-192.png`);
  assert.equal(iconResponse.status, 200);
  assert.equal(iconResponse.headers.get('content-type'), 'image/png');
  const iconBytes = Buffer.from(await iconResponse.arrayBuffer());
  assert.deepEqual([...iconBytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(iconBytes.readUInt8(25), 2);

  result = await request('/', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /<link rel="manifest" href="\/site\.webmanifest">/);
  assert.match(result.body, /<link rel="apple-touch-icon" sizes="180x180" href="\/icons\/apple-touch-icon-sky\.png">/);
  assert.match(result.body, /<meta name="theme-color" content="#57b9ff">/);
  assert.match(result.body, /class="feed-loading" role="status" aria-live="polite"/);
  assert.match(result.body, /class="panel-head editor-dialog-head"/);
  assert.match(result.body, /class="app-footer" aria-label="Copyright">[\s\S]*class="app-footer-content">[\s\S]*class="footer-studio">[\s\S]*class="app-footer-brand" tabindex="0"[\s\S]*data-copyright-year>© 2026[\s\S]*https:\/\/pathmap\.net[\s\S]*https:\/\/gamekat\.net/);
  assert.equal((result.body.match(/class="text-format-toolbar"/g) || []).length, 1);
  assert.equal((result.body.match(/class="inline-emote-picker"/g) || []).length, 1);
  assert.ok(result.body.includes('class="editor-inline-tools"'));
  assert.doesNotMatch(result.body, /data-format-target="title"|data-emote-target="title"/);
  assert.match(result.body, /id="form-error" class="inline-error" role="alert" aria-live="assertive"/);
  assert.equal((result.body.match(/class="feed-loading-spoke feed-loading-spoke-\d"/g) || []).length, 4);
  assert.match(result.body, /feed-loading-spoke-1[^>]*><path d="M32 7\.5v9" \/><path d="M32 47\.5v9"/);

  result = await request('/js/app/feed-loading.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /export function createFeedLoader/);
  assert.match(result.body, /container\.replaceChildren\(loader\)/);

  result = await request('/js/app/auth.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /\/api\/password-reset\/request/);
  assert.match(result.body, /history\.replaceState/);

  result = await request('/js/app/editor-tools.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /function activeTextTarget/);
  assert.match(result.body, /activeTextFormatFieldId = 'content'/);
  assert.match(result.body, /insertEmoticon\(activeTextTarget\(picker\.dataset\.emoteTarget\)/);

  result = await request('/js/app.js', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /markEditorValidationError\(error\.field\)/);
  assert.match(result.body, /copyrightYear > COPYRIGHT_START_YEAR[\s\S]*`© \$\{COPYRIGHT_START_YEAR\}-\$\{copyrightYear\}`/);
  assert.doesNotMatch(result.body, /showAuthModal/);

  result = await request('/css/style.css', { raw: true });
  assert.equal(result.status, 200);
  assert.ok(result.body.includes('grid-template-columns: auto minmax(0, 1fr)'));
  assert.ok(result.body.includes('justify-content: flex-end'));
  assert.ok(result.body.includes('overflow-x: auto'));
  assert.ok(result.body.includes('scrollbar-width: none'));
  assert.match(result.body, /\.inline-emote-picker::\-webkit-scrollbar\s*\{ display: none; \}/);
  assert.match(result.body, /\.app-footer\s*\{[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\) 300px/);
  assert.match(result.body, /\.app-footer-content\s*\{[\s\S]*grid-column:\s*1[\s\S]*text-align:\s*center/);
  assert.match(result.body, /\.app-footer-brand\s*\{[\s\S]*color:\s*#873800[\s\S]*font-weight:\s*700/);
  assert.match(result.body, /@keyframes feed-sun-spokes/);
  assert.match(result.body, /prefers-reduced-motion: reduce/);

  result = await request('/api/register', {
    method: 'POST',
    bodyText: '{"username":',
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Невалидни JSON данни.');

  result = await request('/api/register', {
    method: 'POST',
    body: null,
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'JSON данните трябва да са обект.');

  result = await request('/api/register', {
    method: 'POST',
    body: { username: 'short-password', password: '12345' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Паролата трябва да е между 6 и 256 символа.');

  result = await request('/api/register', {
    method: 'POST',
    body: { username: 'x'.repeat(61), password: 'secret12' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Потребителското име трябва да е до 60 символа.');

  result = await request('/api/login', {
    method: 'POST',
    body: { username: 123, password: 'secret12' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Потребителското име и паролата са задължителни.');

  const alpha = await register('alpha');
  const beta = await register('beta');
  const gamma = await register('gamma');
  await register('koldkat');
  await register('slanchoff');
  const resetUser = await register('reset-user', 'secret12', 'reset@example.com');

  result = await request('/api/register', {
    method: 'POST',
    body: { username: 'alpha', password: 'secret12' },
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, 'Потребителското име вече е заето.');

  result = await request('/api/register', {
    method: 'POST',
    body: { username: 'duplicate-email', password: 'secret12', email: 'RESET@example.com' },
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, 'Потребителското име или имейлът вече се използват.');

  result = await request('/api/register', {
    method: 'POST',
    body: { username: 'bad-email', password: 'secret12', email: 'not-an-email' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Въведи валиден имейл адрес или остави полето празно.');

  await register('lockout-user');
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    result = await request('/api/login', {
      method: 'POST',
      body: { username: 'lockout-user', password: 'wrong-password' },
    });
    assert.equal(result.status, attempt === 5 ? 423 : 401);
  }
  result = await request('/api/login', {
    method: 'POST',
    body: { username: 'lockout-user', password: 'secret12' },
  });
  assert.equal(result.status, 423);
  assert.equal(result.body.manual, false);
  const usersAfterLockout = (await request('/api/admin/users')).body;
  const lockoutUserId = usersAfterLockout.find(user => user.username === 'lockout-user').id;
  assert.equal((await request(`/api/admin/users/${lockoutUserId}/lock`, {
    method: 'PATCH', body: { locked: false },
  })).status, 200);
  assert.equal((await request('/api/login', {
    method: 'POST', body: { username: 'lockout-user', password: 'secret12' },
  })).status, 200);

  for (let attempt = 0; attempt < 5; attempt += 1) {
    result = await request('/api/login', {
      method: 'POST', body: { username: 'koldkat', password: 'wrong-password' },
    });
    assert.equal(result.status, 401);
  }
  assert.equal((await request('/api/login', {
    method: 'POST', body: { username: 'koldkat', password: 'secret12' },
  })).status, 200);

  result = await request('/api/password-reset/request', {
    method: 'POST', body: { identity: 'missing-account' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.message, 'Ако профилът има имейл адрес, изпратихме връзка за нова парола.');

  for (let attempt = 0; attempt < 3; attempt += 1) {
    result = await request('/api/password-reset/request', {
      method: 'POST',
      headers: { 'X-Forwarded-For': `${198 + attempt}.51.100.1, 203.0.113.9` },
      body: { identity: 'missing-account' },
    });
    assert.equal(result.status, 200);
  }
  result = await request('/api/password-reset/request', {
    method: 'POST',
    headers: { 'X-Forwarded-For': '192.0.2.1, 203.0.113.9' },
    body: { identity: 'missing-account' },
  });
  assert.equal(result.status, 429);

  const resetToken = crypto.randomBytes(32).toString('base64url');
  const testDb = new Database(databasePath);
  const resetUserId = testDb.prepare('SELECT id FROM users WHERE username = ?').get('reset-user').id;
  testDb.prepare('INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(crypto.createHash('sha256').update(resetToken).digest('hex'), resetUserId, Math.floor(Date.now() / 1000) + 3600);
  testDb.close();
  result = await request('/api/password-reset', {
    method: 'POST', body: { token: resetToken, password: 'new-secret12', passwordConfirm: 'new-secret12' },
  });
  assert.equal(result.status, 200);
  assert.equal((await request('/api/me', { token: resetUser })).status, 401);
  assert.equal((await request('/api/login', {
    method: 'POST', body: { username: 'reset-user', password: 'secret12' },
  })).status, 401);
  assert.equal((await request('/api/login', {
    method: 'POST', body: { username: 'reset-user', password: 'new-secret12' },
  })).status, 200);
  assert.equal((await request('/api/password-reset', {
    method: 'POST', body: { token: resetToken, password: 'another-secret', passwordConfirm: 'another-secret' },
  })).status, 400);

  result = await request('/api/profile', {
    token: alpha,
    method: 'PATCH',
    body: { displayName: 'x'.repeat(5 * 1024 * 1024) },
  });
  assert.equal(result.status, 413);
  assert.equal(result.body.error, 'Заявката е прекалено голяма.');

  result = await request('/api/profile', {
    token: alpha,
    method: 'PATCH',
    body: { displayName: 'x'.repeat(61) },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Показваното име трябва да е до 60 символа.');

  result = await request('/api/profile', {
    token: alpha,
    method: 'PATCH',
    body: { displayName: 'Alpha', email: 'alpha@example.com' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.profile.email, 'alpha@example.com');
  result = await request('/api/profile', {
    token: beta,
    method: 'PATCH',
    body: { email: 'ALPHA@example.com' },
  });
  assert.equal(result.status, 409);
  assert.equal(result.body.error, 'Този имейл вече се използва от друг профил.');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ childName: '' }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Избери поне едно дете.');
  assert.equal(result.body.field, 'children');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ title: '' }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Заглавието е задължително.');
  assert.equal(result.body.field, 'title');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ childNames: ['Mila', { name: 'Niki' }] }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Имената на децата трябва да са текст.');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ happenedOn: '2026-02-30' }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Въведи валидна дата във формат ДД/ММ/ГГГГ.');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ category: 'invented' }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Невалиден вид на записа.');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ mood: 'invented' }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Невалидно настроение.');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ title: 'Default classification', category: '', mood: '' }),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.entry.category, 'said');
  assert.equal(result.body.entry.mood, 'golden');
  assert.equal((await request(`/api/howlers/${result.body.entry.id}`, {
    token: alpha,
    method: 'DELETE',
  })).status, 200);

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({
      title: '',
      quote: '',
      story: '',
      photos: [TINY_PNG, TINY_PNG],
      happenedOn: '2018-03-14',
      isPublic: true,
    }),
  });
  assert.equal(result.status, 200);
  const backdatedPhotoId = result.body.entry.id;
  assert.equal(result.body.entry.title, 'Снимка');
  assert.equal(result.body.entry.content, '');
  assert.equal(result.body.entry.photo, TINY_PNG);
  assert.deepEqual(result.body.entry.photos, [TINY_PNG, TINY_PNG]);
  assert.equal(result.body.entry.happenedOn, '2018-03-14');
  assert.equal(result.body.state.entries[0].id, backdatedPhotoId);
  const initialBackdatedPhotoUrl = result.body.state.entries[0].photoUrls[0];
  result = await request(`/api/howlers/${backdatedPhotoId}`, {
    token: alpha,
    method: 'PUT',
    body: entryBody({
      title: 'Updated photo entry',
      quote: '',
      story: '',
      photos: [TINY_PNG, TINY_PNG],
      happenedOn: '2018-03-14',
      isPublic: true,
    }),
  });
  assert.equal(result.status, 200);
  assert.notEqual(result.body.state.entries[0].photoUrls[0], initialBackdatedPhotoUrl);
  result = await request('/api/feed');
  assert.equal(result.body.entries[0].id, backdatedPhotoId);
  assert.equal(result.body.page.offset, 0);
  assert.equal((await request(`/api/howlers/${backdatedPhotoId}`, {
    token: alpha,
    method: 'DELETE',
  })).status, 200);

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ quote: '', story: '', photo: '' }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Добави текст, снимка или видео към записа.');
  assert.equal(result.body.field, 'content');

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({
      title: 'Alpha [b]:happy: entry[/b]',
      quote: 'Hello [u]:love:[/u]',
      story: 'Original story details.',
      photo: TINY_PNG,
      isPublic: true,
    }),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.entry.title, 'Alpha [b]:happy: entry[/b]');
  assert.equal(result.body.entry.quote, 'Hello [u]:love:[/u]');
  assert.equal(result.body.entry.story, 'Original story details.');
  assert.equal(result.body.entry.content, 'Hello [u]:love:[/u]\n\nOriginal story details.');
  assert.equal(result.body.entry.photo, TINY_PNG);
  assert.equal(result.body.state.entries.some(entry => entry.id === result.body.entry.id), true);
  const alphaEntryId = result.body.entry.id;

  const legacyPhotoDb = new Database(databasePath);
  legacyPhotoDb.prepare("UPDATE howlers SET photos_json = '[]' WHERE id = ?").run(alphaEntryId);
  legacyPhotoDb.close();
  result = await request('/api/state', { token: alpha });
  const legacyPhotoEntry = result.body.entries.find(entry => entry.id === alphaEntryId);
  assert.equal(legacyPhotoEntry.photoCount, 1);
  assert.match(legacyPhotoEntry.photoUrls[0], new RegExp(`^/api/howlers/${alphaEntryId}/photos/0\\?v=\\d+$`));
  assert.equal(Object.prototype.hasOwnProperty.call(legacyPhotoEntry, 'photos'), false);
  assert.equal((await request(`/api/howlers/${alphaEntryId}/photos/0`)).status, 401);
  result = await request(`/api/howlers/${alphaEntryId}/photos/0`, { token: alpha, binary: true });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'image/png');
  assert.equal(result.headers.get('cache-control'), 'private, max-age=31536000, immutable');
  assert.equal(result.headers.get('vary'), 'Authorization');
  assert.deepEqual(result.body, Buffer.from(TINY_PNG.split(',')[1], 'base64'));

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({
      title: 'Auto-dated entry',
      happenedOn: '',
      isPublic: false,
    }),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.entry.happenedOn, localDateString());
  assert.equal((await request(`/api/howlers/${result.body.entry.id}`, {
    token: alpha,
    method: 'DELETE',
  })).status, 200);

  const oversizedPhoto = `data:image/png;base64,${Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.alloc(512 * 1024),
  ]).toString('base64')}`;
  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ title: 'Oversized photo', photo: oversizedPhoto }),
  });
  assert.equal(result.status, 400);

  result = await request('/api/howlers', {
    token: alpha,
    method: 'POST',
    body: entryBody({ photos: Array(domain.limits.maxPostPhotos + 1).fill(TINY_PNG) }),
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, `Можеш да добавиш най-много ${domain.limits.maxPostPhotos} снимки.`);
  assert.equal(result.body.field, 'photo');

  result = await request('/api/kids', {
    token: beta,
    method: 'POST',
    body: { name: 'Niki', dob: '2021-05-04' },
  });
  assert.equal(result.status, 200);
  const betaKidId = result.body.kid.id;

  result = await request('/api/kids', {
    token: beta,
    method: 'POST',
    body: { name: 'Impossible birthday', dob: '2021-02-30' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Въведи валидна дата на раждане във формат ДД/ММ/ГГГГ.');

  result = await request('/api/kids', {
    token: beta,
    method: 'POST',
    body: { name: 'x'.repeat(61), dob: '' },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Името трябва да е до 60 символа.');

  result = await request('/api/howlers', {
    token: beta,
    method: 'POST',
    body: entryBody({
      childName: 'Niki',
      title: 'Beta entry',
      quote: '',
      story: 'Before [b]merge[/b] :happy:',
      category: 'did',
      happenedOn: '',
      mood: 'sweet',
      tags: 'merge',
      isFavorite: false,
    }),
  });
  assert.equal(result.status, 200);
  const betaEntryId = result.body.entry.id;

  result = await request('/api/family/invites', {
    token: alpha,
    method: 'POST',
    body: { username: 'gamma' },
  });
  assert.equal(result.status, 200);
  const cancelledInviteId = result.body.inviteId;

  result = await request('/api/family/invites', {
    token: alpha,
    method: 'POST',
    body: { username: 'gamma' },
  });
  assert.equal(result.status, 400);

  result = await request('/api/profile', { token: gamma });
  assert.equal(result.body.incomingInvites[0].id, cancelledInviteId);

  result = await request(`/api/family/invites/${cancelledInviteId}/accept`, {
    token: beta,
    method: 'POST',
  });
  assert.equal(result.status, 400);

  result = await request(`/api/family/invites/${cancelledInviteId}`, {
    token: alpha,
    method: 'DELETE',
  });
  assert.equal(result.status, 200);
  result = await request('/api/profile', { token: gamma });
  assert.equal(result.body.incomingInvites.length, 0);
  result = await request('/api/profile', { token: alpha });
  assert.equal(result.body.outgoingInvites.length, 0);

  result = await request('/api/family/invites', {
    token: alpha,
    method: 'POST',
    body: { username: 'beta' },
  });
  assert.equal(result.status, 200);
  const mergeInviteId = result.body.inviteId;

  result = await request('/api/state', { token: beta });
  assert.equal(result.body.attention.pendingInviteCount, 1);
  assert.equal(result.body.attention.pendingInviteSenders[0].username, 'alpha');

  result = await request(`/api/family/invites/${mergeInviteId}/accept`, {
    token: beta,
    method: 'POST',
  });
  assert.equal(result.status, 200);

  const alphaState = await request('/api/state', { token: alpha });
  const betaState = await request('/api/state', { token: beta });
  assert.deepEqual(
    alphaState.body.entries.map(entry => entry.id).sort(),
    [alphaEntryId, betaEntryId].sort()
  );
  assert.deepEqual(
    betaState.body.entries.map(entry => entry.id).sort(),
    [alphaEntryId, betaEntryId].sort()
  );
  assert.equal(alphaState.body.kids.some(kid => kid.id === betaKidId), true);
  assert.equal(Object.prototype.hasOwnProperty.call(betaState.body.profile, 'familyMembers'), false);
  assert.equal((await request('/api/profile', { token: beta })).body.familyMembers.length, 2);
  assert.equal(alphaState.body.viewer.id, alphaState.body.profile.id);
  assert.equal(alphaState.body.viewer.locale, 'bg');
  assert.ok(Number.isInteger(alphaState.body.viewer.familyId));
  assert.equal(alphaState.body.viewer.familyId, betaState.body.viewer.familyId);

  result = await request('/api/family/invites', {
    token: alpha,
    method: 'POST',
    body: { username: 'beta' },
  });
  assert.equal(result.status, 400);

  result = await request('/api/kids', {
    token: alpha,
    method: 'POST',
    body: { name: 'Mila', dob: '2022-01-15' },
  });
  assert.equal(result.status, 200);

  result = await request(`/api/howlers/${alphaEntryId}`, {
    token: beta,
    method: 'PUT',
    body: entryBody({
      childNames: ['Mila', 'Niki', 'mila'],
      title: 'Edited [b]:laugh: by beta[/b]',
      quote: undefined,
      story: undefined,
      content: 'Shared [u]:surprised:[/u]\n\nA [i]silly ending :silly:[/i] then [s]angry :angry:[/s]',
      photos: [TINY_PNG, TINY_PNG],
      category: 'mixed',
      mood: 'hilarious',
      tags: ['shared'],
      isFavorite: false,
      isPublic: true,
    }),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.entry.title, 'Edited [b]:laugh: by beta[/b]');
  assert.deepEqual(result.body.entry.childNames, ['Mila', 'Niki']);
  assert.equal(result.body.entry.childName, 'Mila, Niki');
  assert.equal(result.body.entry.ageNote, 'Mila: 4 г. 4 мес.; Niki: 5 г.');
  assert.equal(result.body.entry.quote, '');
  assert.equal(result.body.entry.story, 'Shared [u]:surprised:[/u]\n\nA [i]silly ending :silly:[/i] then [s]angry :angry:[/s]');
  assert.equal(result.body.entry.content, 'Shared [u]:surprised:[/u]\n\nA [i]silly ending :silly:[/i] then [s]angry :angry:[/s]');
  assert.equal(result.body.entry.photo, TINY_PNG);
  assert.equal(result.body.state.entries.find(entry => entry.id === alphaEntryId).photoCount, 2);
  assert.equal(result.body.state.entries.find(entry => entry.id === alphaEntryId).photoUrls.length, 2);
  assert.deepEqual(result.body.state.entries.find(entry => entry.id === alphaEntryId).childNames, ['Mila', 'Niki']);
  assert.deepEqual(result.body.state.summary.kidsBreakdown, [
    { childName: 'Niki', total: 2 },
    { childName: 'Mila', total: 1 },
  ]);

  result = await request('/api/feed');
  assert.equal(result.body.entries.some(entry => entry.id === alphaEntryId), true);
  assert.equal(result.body.entries.find(entry => entry.id === alphaEntryId).title, 'Edited [b]:laugh: by beta[/b]');
  assert.match(result.body.entries.find(entry => entry.id === alphaEntryId).content, /Shared \[u\]:surprised:/);
  assert.equal(result.body.entries.find(entry => entry.id === alphaEntryId).photoCount, 2);
  assert.deepEqual(
    result.body.entries.find(entry => entry.id === alphaEntryId).photoUrls.map(url => url.replace(/\?v=\d+$/, '')),
    [`/api/public/howlers/${alphaEntryId}/photos/0`, `/api/public/howlers/${alphaEntryId}/photos/1`]
  );
  assert.deepEqual(result.body.entries.find(entry => entry.id === alphaEntryId).childNames, ['Mila', 'Niki']);
  assert.deepEqual(result.body.entries.find(entry => entry.id === alphaEntryId).tags, []);
  assert.equal(result.body.entries.some(entry => entry.id === betaEntryId), false);

  result = await request(`/api/public/howlers/${alphaEntryId}/photos/1`, { binary: true });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('content-type'), 'image/png');
  assert.equal(result.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.deepEqual(result.body, Buffer.from(TINY_PNG.split(',')[1], 'base64'));

  result = await request(`/api/howlers/${alphaEntryId}`, { token: alpha });
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.photos, [TINY_PNG, TINY_PNG]);

  result = await request('/api/state', { token: alpha });
  assert.deepEqual(result.body.entries.find(entry => entry.id === alphaEntryId).tags, ['shared']);
  assert.equal(JSON.stringify(result.body.entries).includes('data:image/'), false);
  assert.ok(result.body.entries.length <= domain.limits.feedPageSize);
  assert.equal(result.body.entriesPage.offset, 0);
  assert.equal(Object.prototype.hasOwnProperty.call(result.body.summary, 'recent'), false);
  assert.equal(JSON.stringify(result.body).includes('share_token'), false);
  assert.equal(JSON.stringify(result.body).includes('shareToken'), false);

  result = await request('/api/howlers?limit=1', { token: alpha });
  assert.equal(result.status, 200);
  assert.equal(result.body.entries.length, 1);
  assert.equal(result.body.page.hasPrevious, false);
  assert.equal(result.body.page.hasMore, true);
  const firstPageEntryId = result.body.entries[0].id;
  result = await request(`/api/howlers?limit=1&offset=${result.body.page.nextOffset}`, { token: alpha });
  assert.equal(result.status, 200);
  assert.equal(result.body.page.hasPrevious, true);
  assert.equal(result.body.page.previousOffset, 0);
  assert.equal(result.body.entries.length, 1);
  assert.notEqual(result.body.entries[0].id, firstPageEntryId);

  result = await request('/api/howlers?limit=1&q=SHARED', { token: alpha });
  assert.equal(result.status, 200);
  assert.equal(result.body.page.total, 1);
  assert.equal(result.body.entries[0].id, alphaEntryId);

  result = await request(`/api/howlers/${alphaEntryId}/share`, { token: alpha, method: 'POST' });
  assert.equal(result.status, 200);
  assert.equal(result.body.path, `/posts/${alphaEntryId}`);

  result = await request(`/api/howlers/${betaEntryId}/share`, { method: 'POST' });
  assert.equal(result.status, 401);
  result = await request(`/api/howlers/${betaEntryId}/share`, { token: gamma, method: 'POST' });
  assert.equal(result.status, 404);

  result = await request(`/api/howlers/${betaEntryId}/share`, { token: beta, method: 'POST' });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.match(result.body.path, /^\/shared\/[A-Za-z0-9_-]{32}$/);
  const privateSharePath = result.body.path;
  const privateShareToken = privateSharePath.split('/').pop();

  result = await request(`/api/howlers/${betaEntryId}/share`, { token: beta, method: 'POST' });
  assert.equal(result.body.path, privateSharePath);

  result = await request(`/api/shared/${privateShareToken}`);
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(result.body.id, betaEntryId);
  assert.equal(result.body.isPublic, false);
  assert.deepEqual(result.body.tags, []);
  assert.equal(JSON.stringify(result.body).includes(privateShareToken), false);

  result = await request(`/api/public/howlers/${alphaEntryId}`);
  assert.equal(result.status, 200);
  assert.equal(result.body.id, alphaEntryId);
  result = await request(`/api/public/howlers/${betaEntryId}`);
  assert.equal(result.status, 404);

  result = await request('/sitemap.xml', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, new RegExp(`<loc>http://127\\.0\\.0\\.1:${port}/</loc>`));
  assert.match(result.body, new RegExp(`<loc>http://127\\.0\\.0\\.1:${port}/posts/${alphaEntryId}</loc>`));
  assert.doesNotMatch(result.body, new RegExp(`/posts/${betaEntryId}</loc>`));
  assert.doesNotMatch(result.body, new RegExp(privateShareToken));

  result = await request('/robots.txt', { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, new RegExp(`Sitemap: http://127\\.0\\.0\\.1:${port}/sitemap\\.xml`));
  assert.match(result.body, /Disallow: \/api\//);
  assert.doesNotMatch(result.body, /Disallow: \/shared\//);

  result = await request(`/posts/${alphaEntryId}`, { raw: true });
  assert.equal(result.status, 200);
  assert.match(result.body, /<link rel="canonical"/);
  assert.match(result.body, /Семейни бисери/);
  assert.match(result.body, /"datePublished":"\d{4}-\d{2}-\d{2}T/);
  assert.match(result.body, /data-server-rendered="true"/);
  assert.match(result.body, /id="website-schema" type="application\/ld\+json"/);
  assert.match(result.body, /id="post-detail-schema" type="application\/ld\+json"/);
  assert.match(result.body, /data-view-photo/);
  assert.equal((result.body.match(/data-view-photo/g) || []).length, 2);
  assert.match(result.body, /id="image-viewer-dialog"/);
  assert.match(result.body, /class="meta-line">[^<]*\d{2}\/\d{2}\/\d{4}/);
  assert.match(result.body, /<button id="post-detail-share"/);
  assert.doesNotMatch(result.body, /<button hidden id="post-detail-share"/);
  assert.doesNotMatch(result.body, /shared/);
  assert.doesNotMatch(result.body, /id="post-detail-title"/);
  assert.match(result.body, /<strong><svg class="inline-emoticon"[^>]*><use href="\/emoticons\.svg#laugh"><\/use><\/svg> by beta<\/strong>/);
  assert.match(result.body, /Shared <u><svg class="inline-emoticon"[^>]*><use href="\/emoticons\.svg#surprised"><\/use><\/svg><\/u>/);

  result = await request(privateSharePath, { raw: true });
  assert.equal(result.status, 200);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(result.headers.get('x-robots-tag'), 'noindex, nofollow');
  assert.match(result.body, /<meta name="robots" content="noindex,nofollow">/);
  assert.match(result.body, /<meta name="referrer" content="no-referrer">/);
  assert.match(result.body, /id="post-detail-dialog"/);
  assert.match(result.body, /data-server-rendered="true"/);
  assert.match(result.body, /<button hidden id="post-detail-share"/);
  assert.match(result.body, /aria-labelledby="post-detail-eyebrow"/);
  assert.doesNotMatch(result.body, /id="post-detail-title"/);
  assert.match(result.body, /id="initial-post-detail"/);
  assert.match(result.body, new RegExp(privateShareToken));
  assert.match(result.body, /Before <strong>merge<\/strong> <svg class="inline-emoticon"[^>]*><use href="\/emoticons\.svg#happy"><\/use><\/svg>/);

  result = await request('/shared/not-a-valid-token', { raw: true });
  assert.equal(result.status, 404);

  result = await request(`/shared/${'A'.repeat(32)}`, { raw: true });
  assert.equal(result.status, 404);
  assert.equal(result.headers.get('cache-control'), 'private, no-store');
  assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(result.headers.get('x-robots-tag'), 'noindex, nofollow');

  result = await request(`/posts/${betaEntryId}`, { raw: true });
  assert.equal(result.status, 404);

  result = await request('/api/profile', {
    token: alpha,
    method: 'PATCH',
    body: { displayName: 'Alpha Parent' },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.displayName, 'Alpha Parent');
  assert.equal(result.body.profile.displayName, 'Alpha Parent');
  assert.equal(result.body.profile.username, 'alpha');

  result = await request('/api/profile', { token: alpha });
  assert.equal(result.body.displayName, 'Alpha Parent');

  result = await request('/api/profile/avatar', {
    token: alpha,
    method: 'POST',
    body: { avatar: TINY_PNG },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.avatar, TINY_PNG);
  result = await request('/api/profile/avatar', {
    token: alpha,
    method: 'POST',
    body: { avatar: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' },
  });
  assert.equal(result.status, 400);
  result = await request('/api/profile/avatar', {
    token: alpha,
    method: 'POST',
    body: {
      avatar: `data:image/png;base64,${Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        Buffer.alloc(300 * 1024),
      ]).toString('base64')}`,
    },
  });
  assert.equal(result.status, 400);
  result = await request('/api/profile/avatar', {
    token: alpha,
    method: 'POST',
    body: { avatar: null },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.avatar, null);

  result = await request('/api/profile/password', {
    token: alpha,
    method: 'POST',
    body: { currentPassword: 'secret12', newPassword: 'changed12' },
  });
  assert.equal(result.status, 200);
  result = await request('/api/profile/password', {
    token: alpha,
    method: 'POST',
    body: { currentPassword: 'changed12', newPassword: 'x'.repeat(257) },
  });
  assert.equal(result.status, 400);
  assert.equal(result.body.error, 'Новата парола трябва да е между 6 и 256 символа.');
  result = await request('/api/login', {
    method: 'POST',
    body: { username: 'alpha', password: 'changed12' },
  });
  assert.equal(result.status, 200);

  result = await request('/api/export?format=txt', { token: beta, raw: true });
  assert.match(result.body, /Edited \[b\]:laugh: by beta\[\/b\]/);
  assert.match(result.body, /Beta entry/);
  assert.match(result.body, /Дете:\s+Mila, Niki/);
  assert.match(result.body, /Възраст:\s+Mila: 4 г\. 4 мес\.; Niki: 5 г\./);
  assert.match(result.body, /Shared \[u\]:surprised:\[\/u\]/);
  assert.match(result.body, /A \[i\]silly ending :silly:\[\/i\] then \[s\]angry :angry:\[\/s\]/);
  assert.match(result.body, /\[Прикачени снимки: 2\]/);

  assert.equal((await request('/api/export?format=zip')).status, 401);
  const familyArchive = await request('/api/export?format=zip', { token: beta, binary: true });
  assert.equal(familyArchive.status, 200);
  assert.equal(familyArchive.headers.get('content-type'), 'application/zip');
  assert.match(familyArchive.headers.get('content-disposition'), /^attachment; filename="biseri-/);
  assert.equal(familyArchive.headers.get('cache-control'), 'private, no-store');
  const familyZip = path.join(tempDir, 'family.zip');
  fs.writeFileSync(familyZip, familyArchive.body);
  execFileSync('unzip', ['-tq', familyZip]);
  const familyEntries = JSON.parse(execFileSync('unzip', ['-p', familyZip, 'entries.json']));
  const familyHtml = execFileSync('unzip', ['-p', familyZip, 'index.html'], { encoding: 'utf8' });
  assert.match(familyHtml, /<use href="#laugh"><\/use>/);
  assert.match(familyHtml, /Beta entry/);
  const photoEntry = familyEntries.find(entry => entry.photos.length === 2);
  assert.equal(photoEntry.photos.length, 2);
  for (const file of photoEntry.photos) {
    assert.match(file, /^media\/\d+\/photo-\d+\.png$/);
    assert.deepEqual(execFileSync('unzip', ['-p', familyZip, file]), Buffer.from(TINY_PNG.split(',')[1], 'base64'));
    assert.ok(familyHtml.includes(`src="${file}"`));
  }

  result = await request('/api/export?format=pdf', { token: beta, raw: true });
  assert.match(result.body, /<use href="\/emoticons\.svg#laugh"><\/use>/);
  assert.match(result.body, /<use href="\/emoticons\.svg#silly"><\/use>/);
  assert.match(result.body, /<use href="\/emoticons\.svg#angry"><\/use>/);
  assert.match(result.body, /<strong><svg class="inline-emoticon"/);
  assert.match(result.body, /<em>silly ending <svg class="inline-emoticon"/);
  assert.match(result.body, /<s>angry <svg class="inline-emoticon"/);
  assert.match(result.body, /<img class="photo" src="data:image\/png;base64,/);
  assert.equal((result.body.match(/<img class="photo"/g) || []).length, 2);
  assert.match(result.body, /\.card \{[^}]*break-inside: auto/);
  assert.match(result.body, /\.photo \{[^}]*break-inside: avoid/);

  result = await request(`/api/howlers/${alphaEntryId}`, {
    token: alpha,
    method: 'PUT',
    body: entryBody({
      title: 'Edited [b]:laugh: by beta[/b]',
      quote: undefined,
      story: undefined,
      content: 'Shared [u]:surprised:[/u]\n\nA [i]silly ending :silly:[/i] then [s]angry :angry:[/s]',
      photos: [],
      category: 'mixed',
      mood: 'hilarious',
      tags: ['shared'],
      isFavorite: false,
      isPublic: true,
    }),
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.entry.photo, '');
  assert.deepEqual(result.body.entry.photos, []);
  assert.equal(result.body.state.entries.find(entry => entry.id === alphaEntryId).photoCount, 0);
  assert.deepEqual(result.body.state.entries.find(entry => entry.id === alphaEntryId).photoUrls, []);

  result = await request('/api/admin/stats');
  assert.equal(result.status, 200);
  assert.equal(result.body.totalUsers, 7);
  for (const headers of [{ 'X-Forwarded-For': '203.0.113.10' }, { 'X-Forwarded-Proto': 'https' }]) {
    const blockedApi = await request('/api/admin/stats', { headers });
    assert.equal(blockedApi.status, 404);
    assert.deepEqual(blockedApi.body, { error: 'Страницата не е намерена.' });
  }
  for (const target of ['/admin', '/admin/', '/admin.html', '/missing-page', '/posts/999999']) {
    const missing = await request(target, { raw: true, headers: { 'X-Forwarded-Proto': 'https', Accept: 'text/html' } });
    assert.equal(missing.status, 404, target);
    assert.match(missing.headers.get('content-type'), /text\/html/);
    assert.match(missing.body, /href="\/">← Към Семейни бисери/);
    assert.match(missing.body, /class="error-art" src="\/icons\/lost-under-the-sofa\.webp"/);
  }
  assert.equal((await request('/admin', { raw: true })).status, 200);
  assert.equal((await request('/css/not-found.css', { raw: true })).status, 200);
  const errorArt = await request('/icons/lost-under-the-sofa.webp', { raw: true });
  assert.equal(errorArt.status, 200);
  assert.equal(errorArt.headers.get('content-type'), 'image/webp');
  const adminScript = await request('/js/admin.js', { raw: true, headers: { 'X-Forwarded-Proto': 'https', 'Sec-Fetch-Dest': 'script' } });
  assert.equal(adminScript.status, 404);
  assert.match(adminScript.headers.get('content-type'), /text\/plain/);
  result = await request('/api/admin/users');
  assert.equal(result.status, 200);
  const adminUsers = result.body;
  const protectedUser = adminUsers.find(user => user.username === 'koldkat');
  assert.ok(protectedUser);
  assert.equal(protectedUser.isProtected, true);
  const protectedSlanchoff = adminUsers.find(user => user.username === 'slanchoff');
  assert.ok(protectedSlanchoff);
  assert.equal(protectedSlanchoff.isProtected, true);
  assert.equal((await request(`/api/admin/users/${protectedUser.id}/lock`, {
    method: 'PATCH', body: { locked: true },
  })).status, 403);
  assert.equal((await request(`/api/admin/users/${protectedSlanchoff.id}/lock`, {
    method: 'PATCH', body: { locked: true },
  })).status, 403);
  result = await request(`/api/admin/users/${protectedUser.id}`, { method: 'DELETE' });
  assert.equal(result.status, 403);
  assert.equal(result.body.error, 'Този администратор е защитен и не може да бъде изтрит.');

  const gammaUser = adminUsers.find(user => user.username === 'gamma');
  result = await request(`/api/admin/users/${gammaUser.id}/lock`, { method: 'PATCH', body: { locked: true } });
  assert.equal(result.status, 200);
  assert.equal((await request('/api/me', { token: gamma })).status, 401);
  result = await request('/api/login', {
    method: 'POST', body: { username: 'gamma', password: 'secret12' },
  });
  assert.equal(result.status, 423);
  assert.equal(result.body.manual, true);
  assert.equal((await request(`/api/admin/users/${gammaUser.id}/lock`, {
    method: 'PATCH', body: { locked: false },
  })).status, 200);

  result = await request('/api/admin/mail');
  assert.equal(result.status, 200);
  assert.equal(result.body.configured, false);
  assert.equal(Object.hasOwn(result.body, 'password'), false);
  result = await request('/api/admin/mail', {
    method: 'PUT',
    body: {
      host: 'mail.example.com', port: 465, security: 'tls',
      username: 'sender@example.com', password: 'smtp-secret', sender: 'sender@example.com',
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.configured, true);
  assert.equal(result.body.hasPassword, true);
  assert.equal(Object.hasOwn(result.body, 'password'), false);
  result = await request('/api/admin/mail', {
    method: 'PUT',
    body: {
      host: 'mail.example.com', port: 465, security: 'tls',
      username: 'sender@example.com', password: '', sender: 'sender@example.com',
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.hasPassword, true);
  result = await request('/api/admin/entries');
  assert.equal(result.status, 200);
  assert.equal(result.body.length, 2);
  result = await request('/api/admin/entries/999999', { method: 'PATCH' });
  assert.equal(result.status, 404);
  assert.equal(result.body.error, 'Записът не е намерен.');
  result = await request('/api/admin/entries/999999', { method: 'DELETE' });
  assert.equal(result.status, 404);
  assert.equal(result.body.error, 'Записът не е намерен.');

  result = await request('/api/logout', { token: gamma, method: 'POST' });
  assert.equal(result.status, 200);
  result = await request('/api/me', { token: gamma });
  assert.equal(result.status, 401);

  assert.equal((await request(`/api/kids/${betaKidId}`, {
    token: alpha,
    method: 'DELETE',
  })).status, 200);
  result = await request(`/api/howlers/${betaEntryId}`, {
    token: alpha,
    method: 'DELETE',
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.state.entries.some(entry => entry.id === betaEntryId), false);
  assert.equal((await request(`/api/shared/${privateShareToken}`)).status, 404);

  const pagingDb = new Database(databasePath);
  const pagingOwner = pagingDb.prepare(`SELECT u.id, fm.family_id FROM users u
    JOIN family_members fm ON fm.user_id = u.id WHERE u.username = ?`).get('alpha');
  const insertPagingEntry = pagingDb.prepare(`INSERT INTO howlers (
    user_id, family_id, child_name, child_names_json, title, story, category, happened_on, mood
  ) VALUES (?, ?, 'Mila', '["Mila"]', ?, ?, 'said', '2026-08-01', 'golden')`);
  const pagingIds = pagingDb.transaction(() => Array.from({ length: domain.limits.feedPageSize + 1 }, (_value, index) =>
    Number(insertPagingEntry.run(
      pagingOwner.id,
      pagingOwner.family_id,
      index === 0 ? 'Deep archive needle' : `Page filler ${index}`,
      `Paged content ${index}`
    ).lastInsertRowid)
  ))();
  pagingDb.close();

  result = await request('/api/state', { token: alpha });
  assert.equal(result.body.entries.length, domain.limits.feedPageSize);
  assert.equal(domain.limits.feedPageSize, 25);
  assert.equal(result.body.entriesPage.hasMore, true);
  const firstDefaultPageIds = new Set(result.body.entries.map(entry => entry.id));
  result = await request(`/api/howlers?offset=${result.body.entriesPage.nextOffset}`, { token: alpha });
  assert.ok(result.body.entries.length > 0);
  assert.equal(result.body.entries.some(entry => firstDefaultPageIds.has(entry.id)), false);

  result = await request('/api/howlers?q=deep%20archive%20needle', { token: alpha });
  assert.equal(result.body.page.total, 1);
  assert.equal(result.body.entries[0].title, 'Deep archive needle');

  const fullZip = path.join(tempDir, 'full.zip');
  const fullArchive = await request('/api/export?format=zip&token=' + encodeURIComponent(alpha), { binary: true });
  assert.equal(fullArchive.status, 200);
  fs.writeFileSync(fullZip, fullArchive.body);
  const fullEntries = JSON.parse(execFileSync('unzip', ['-p', fullZip, 'entries.json']));
  assert.ok(pagingIds.every(id => fullEntries.some(entry => entry.id === id)));

  const pagingCleanupDb = new Database(databasePath);
  const placeholders = pagingIds.map(() => '?').join(', ');
  pagingCleanupDb.prepare(`DELETE FROM howlers WHERE id IN (${placeholders})`).run(...pagingIds);
  pagingCleanupDb.close();

  // Saving a post must wait for every local video to finish.
  const movieFile = path.join(tempDir, 'portrait.webm');
  execFileSync('ffmpeg', ['-loglevel','error','-f','lavfi','-i','color=c=teal:s=80x120:r=8:d=1',
    '-an','-c:v','libvpx-vp9','-threads','1',movieFile], { stdio:'pipe' });
  const movie = fs.readFileSync(movieFile);
  const videoOwner = await register('video-owner');
  const unrelatedViewer = await register('video-outsider');
  const reserve = await request('/api/videos', { token:videoOwner, method:'POST',
    body:{name:'First video.webm',mime:'video/webm',size:movie.length} });
  assert.equal(reserve.status, 201);
  const clip = reserve.body.id;
  const uploadPath = '/api/videos/' + clip;
  const videoEntry = entryBody({title:'',quote:'',story:'',videoIds:[clip]});
  assert.equal((await request('/api/howlers', {token:videoOwner,method:'POST',body:videoEntry})).status, 400);
  const part = await request(uploadPath + '?offset=0', {token:videoOwner,method:'PUT',bodyText:movie.subarray(0,16)});
  assert.equal(part.status, 200);
  assert.equal(part.body.received, 16);
  assert.equal((await request('/api/howlers',{token:videoOwner,method:'POST',body:videoEntry})).status, 400);
  const complete = await request(uploadPath + '?offset=16', {token:videoOwner,method:'PUT',bodyText:movie.subarray(16)});
  assert.equal(complete.body.received, movie.length);
  assert.equal((await request('/api/howlers',{token:unrelatedViewer,method:'POST',body:videoEntry})).status, 400);
  const posted = await request('/api/howlers', {token:videoOwner,method:'POST',body:videoEntry});
  assert.equal(posted.status, 200);
  assert.equal(posted.body.entry.title, 'Видео');
  assert.equal(posted.body.entry.videos[0].name, 'First video.webm');
  const {width:posterWidth,height:posterHeight} = posted.body.entry.videos[0];
  assert.equal(posterWidth / posterHeight, 2 / 3);
  assert.equal((await request(uploadPath+'/poster',{binary:true})).status,404);
  assert.equal((await request(uploadPath+'/poster',{token:unrelatedViewer,binary:true})).status,404);
  const poster=await request(uploadPath+'/poster',{token:videoOwner,binary:true});
  assert.equal(poster.status,200);
  assert.equal(poster.headers.get('content-type'),'image/jpeg');
  assert.equal(poster.body.subarray(0,2).toString('hex'),'ffd8');
  const postId = posted.body.entry.id;
  const movieZip = path.join(tempDir, 'movies.zip');
  const movieArchive = await request('/api/export?format=zip', { token: videoOwner, binary: true });
  assert.equal(movieArchive.status, 200);
  fs.writeFileSync(movieZip, movieArchive.body);
  execFileSync('unzip', ['-tq', movieZip]);
  const movieEntries = JSON.parse(execFileSync('unzip', ['-p', movieZip, 'entries.json']));
  assert.deepEqual(movieEntries.map(entry => entry.id), [postId]);
  const archivedVideo = movieEntries[0].videos[0];
  assert.equal(archivedVideo.name, 'First video.webm');
  assert.deepEqual(execFileSync('unzip', ['-p', movieZip, archivedVideo.file]), movie);
  const movieHtml = execFileSync('unzip', ['-p', movieZip, 'index.html'], { encoding: 'utf8' });
  assert.ok(movieHtml.includes(`<video controls preload="none" playsinline src="${archivedVideo.file}"`));

  const outsiderArchive = await request('/api/export?format=zip', { token: unrelatedViewer, binary: true });
  assert.equal(outsiderArchive.status, 200);
  const outsiderZip = path.join(tempDir, 'outsider.zip');
  fs.writeFileSync(outsiderZip, outsiderArchive.body);
  assert.deepEqual(JSON.parse(execFileSync('unzip', ['-p', outsiderZip, 'entries.json'])), []);
  assert.equal(execFileSync('unzip', ['-Z1', outsiderZip], { encoding: 'utf8' }).trim(), 'index.html\nentries.json');
  assert.equal((await request(uploadPath + '/play',{method:'POST',body:{}})).status, 404);
  assert.equal((await request(uploadPath + '/play',{token:unrelatedViewer,method:'POST',body:{}})).status, 404);
  const play = await request(uploadPath + '/play',{token:videoOwner,method:'POST',body:{}});
  assert.equal(play.status, 200);
  const range = await request(play.body.url,{binary:true,headers:{Range:'bytes=0-11'}});
  assert.equal(range.status, 206);
  assert.deepEqual(range.body, movie.subarray(0,12));
  assert.equal((await request(uploadPath+'/stream',{binary:true})).status,404);
  const shared = await request('/api/howlers/'+postId+'/share',{token:videoOwner,method:'POST'});
  const ends = shared.body.path.split('/');
  const visitor = await request(uploadPath+'/play',{method:'POST',body:{shareToken:ends.at(-1)}});
  assert.equal(visitor.status,200);
  assert.equal((await request(uploadPath+'/poster',{headers:{'X-Howlers-Share':ends.at(-1)},binary:true})).status,200);
  assert.equal((await request(visitor.body.url,{binary:true})).status,200);
  const pub = await request('/api/howlers/'+postId,{token:videoOwner,method:'PUT',body:{...videoEntry,isPublic:true}});
  assert.equal(pub.status,200);
  assert.equal((await request(uploadPath+'/poster',{binary:true})).status,200);
  assert.deepEqual((await request(uploadPath+'/stream',{binary:true})).body,movie);
  assert.equal((await request('/api/howlers/'+postId,{token:videoOwner,method:'PUT',body:entryBody({videoIds:[]})})).status,200);
  assert.equal((await request(uploadPath+'/stream',{binary:true})).status,404);

  for (let attempt = 0; attempt < 8; attempt += 1) {
    assert.equal((await request('/api/login', {
      method: 'POST', body: { username: 'missing-throttle-user', password: 'wrong-password' },
    })).status, 401);
  }
  assert.equal((await request('/api/login', {
    method: 'POST', body: { username: 'missing-throttle-user', password: 'wrong-password' },
  })).status, 429);

  console.log('Regression suite passed: auth lockouts, password reset, SMTP settings, profiles, invites, entries, sharing, SEO, export, and admin routes.');
}

main()
  .catch(error => {
    console.error(error.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    server.kill('SIGTERM');
    fs.rmSync(tempDir, { recursive: true, force: true });
  });
