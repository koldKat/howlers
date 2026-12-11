# Howlers Webapp Technical Documentation

## Purpose and stack

Howlers Webapp is the repository name. The Bulgarian product name shown in the UI is **Семейни бисери**.

The application is intentionally small and self-contained:

- Node.js built-in HTTP server
- SQLite through `better-sqlite3`
- vanilla JavaScript ES modules in the browser
- server-sent events for live updates
- no frontend framework or build step
- Bulgarian UI strings loaded through a lightweight i18n module

Maintained browser assets use clean, unversioned URLs. The static server sends `Cache-Control: no-cache` and a content ETag, so each load revalidates the file, unchanged files return `304 Not Modified`, and deployments do not require a manual `?v=N` cache-busting cascade.

## Requirements and startup

`public/startup-recovery.js` loads independently before the application module. Startup failures use session-scoped retry counts with 2/5/10-second delays, wait while offline, and expose manual recovery after three attempts. Critical startup requests time out after 20 seconds. HTTP 401 clears an expired session; temporary network/server failures preserve the saved token. Successful startup removes the recovery handlers and timers.

Runtime requirements:

- Node.js 18 or newer
- npm
- `zip` available on `PATH` for automatic database archives

Install and run:

```bash
npm install
npm start
```

The default address is `http://localhost:3019`.

Environment variables:

- `PORT`: listener port, default `3019`
- `DATABASE_PATH`: absolute path or a path resolved from the process working directory, default `database.sqlite` in the repository root
- `DISABLE_BACKUPS=1`: disables backup scheduling
- `PUBLIC_URL`: trusted origin used in password-reset links, default `https://biseri.net`

The server binds through `server.listen(PORT)` and is therefore reachable on the interfaces selected by Node.js for the host. Admin routes require a localhost socket and reject requests carrying `Forwarded`, `X-Forwarded-*`, or `X-Real-IP`.

## Repository layout

Server composition:

- `server.js`: process entry point, HTTP listener, SSE hub wiring, session cleanup, and backup startup
- `server/app.js`: central request dispatcher and error boundary
- `server/config.js`: paths, limits, backup policy, MIME types, and protected usernames
- `shared/domain.js`: browser/server contract for brand copy, supported entry values, shared assets, and validation limits
- `server/http.js`: JSON responses, bounded request parsing, token extraction, and localhost detection
- `server/date-validation.js`: shared local date formatting and real calendar date validation
- `server/entry-ages.js`: backward-compatible per-child age snapshots for multi-child entries
- `server/auth.js`: authenticated session guard
- `server/auth-rate-limit.js`: process-local failed-authentication window by client IP
- `server/mailer.js`: SMTP settings, validation, encoded multipart message generation, bounded connections, and TLS delivery
- `server/db.js`: stable persistence facade used by routes and services
- `server/db/connection.js`: SQLite connection and startup initialization
- `server/db/schema.js`: idempotent schema creation, migrations, and family bootstrap
- `server/db/accounts.js`: credentials, email, lockouts, reset tokens, sessions, viewer data, and profile persistence
- `server/db/families.js`: family membership, invitations, merges, and children
- `server/db/entries.js`: entry queries, writes, mapping, and summaries
- `server/db/admin.js`: admin reports, mutations, maintenance, and backup snapshots
- `server/child-names.js`: singular and multi-child compatibility normalization
- `server/state.js`: authenticated and guest state builders
- `server/sse.js`: live client registry and state publishing
- `server/static.js`: static files under `public/` plus the shared browser/server domain module at `/js/domain.js`
- `server/public.js`: public and private-link post HTML, sitemap, and robots output
- `server/export.js`: TXT and print/PDF export rendering
- `server/archive-export.js`: streaming ZIP export with an offline index, structured post data and stored media
- `server/image-validation.js`: raster data URL size and signature checks
- `server/howler-validation.js`: entry normalization and validation
- `server/inline-content.js`: safe server-side formatting and SVG emoticon rendering for direct pages and print export
- `server/backup.js`: daily ZIP creation and 30-day retention
- `server/routes/session.js`: registration, login, password reset, logout, state, export, and SSE handlers
- `server/routes/profile.js`: profile, avatar, and password handlers
- `server/routes/families.js`: child and family-invitation handlers
- `server/routes/entries.js`: entry create, update, and delete handlers
- `server/routes/admin.js`: localhost-only admin handlers

Browser code:

- `public/index.html`: main app and modal structure
- `public/site.webmanifest`, `public/favicon.svg`, and `public/icons/`: install metadata and app icon assets
- `public/js/app.js`: application boot, auth lifecycle, editor submission, dialogs, and SSE orchestration
- `public/js/app/api.js`: token storage and JSON API wrapper
- `public/js/app/constants.js`: browser access to shared domain values plus client-only formatting constants
- `public/js/app/dom.js`: DOM references and backdrop dismissal
- `public/js/app/child-picker.js`: multi-child selection and age-note calculation
- `public/js/app/date-picker.js`: Bulgarian `dd/mm/yyyy` input masking and themed calendar dialog
- `public/js/app/editor-tools.js`: cursor-aware shared formatting and emoticon controls, shortcuts, photo processing, and editor controls; the shared tool strip keeps formatting left and a horizontally scrollable emote row right without a visible scrollbar
- `public/js/app/entry-presentation.js`: entry labels, metadata, inline formatting, and SVG emoticon rendering
- `public/js/app/feed.js`: paged public and private feed loading, archive-wide search, rendering, and summary presentation
- `public/js/app/feed-loading.js`: reusable feed-loader cloning and localized status updates
- `public/js/app/auth.js`: login, registration, forgot-password, and reset-password controller
- `public/js/app/post-detail.js`: public/private-link detail dialog, browser history, and Web Share integration
- `public/js/app/format.js`: escaping, dates, and data URL sizing
- `public/js/app/image-viewer.js`: full-size entry-photo dialog controller
- `public/js/app/video-uploads.js`: file selection and upload progress during post save
- `public/js/app/entry-videos.js`: manual playback of local entry video files
- `public/js/app/kids.js`: child-list rendering and child create/delete actions
- `public/js/app/profile.js`: profile modal, non-editable initial dialog focus, avatars, passwords, exports, and family invitations
- `public/js/i18n.js`: locale loading and DOM translation
- `public/js/startup.js`: early parallel locale and authenticated/public state requests during HTML parsing
- `public/locales/bg.json`: Bulgarian strings
- `public/admin.html`, `public/js/admin.js`, `public/js/admin/*`, `public/css/admin.css`: admin panel

The page footer follows the Gamebooks and games-app family branding: **koldKat productions** followed by a copyright year. It reuses the page grid but occupies only the feed column, so its text is centered under the feed rather than the viewport. Dark burnt orange and slate text keep the notice readable over the grass band. `COPYRIGHT_START_YEAR` is defined in `public/js/app/constants.js`; the browser keeps `2026` during the starting year and automatically expands it to a normal-hyphen year range later. The page uses a column flex layout so the footer rests at the bottom of the viewport when content is short and follows the content when the page is longer.

The sticky `.site-nav` retains its translucent decorative gradient over an opaque sky-colored base. The opaque base prevents feed cards and text from showing through the navigation controls while the document scrolls.

`shared/domain.js` is the source of truth for brand copy used by runtime code, post categories and moods, emoticon slugs and asset path, and limits that must agree between the browser and server. It uses a small UMD wrapper: Node loads it with `require()`, while `index.html` loads `/js/domain.js` before the ES-module application. Static index metadata remains in HTML for crawlers. Direct post pages add `#post-detail-schema`; the client removes only that ID on close and preserves `#website-schema`.

Documentation and verification:

- `scripts/regression-test.js`: isolated HTTP regression suite
- `scripts/docs-guard.js`: staged-change documentation guard
- `scripts/generate-docs.js`: Markdown to HTML documentation generator and sync checker
- `.githooks/pre-commit`: repository pre-commit hook
- `docs/*.md`: documentation sources
- `docs/*.html`: generated standalone equivalents

## Request flow

`server.js` constructs the application dependencies and starts the listener. `server/app.js` parses the URL, dispatches explicit API and SEO routes to feature handlers, and falls back to static GET handling. Its awaited dispatch is the shared error boundary for synchronous and asynchronous route failures. JSON request bodies are limited to 5 MiB to accommodate six compressed photos and must contain an object. Oversized requests, malformed JSON, non-object JSON, and malformed encoded paths return `400` or `413` as appropriate. A reverse proxy should allow at least 6 MiB request bodies so it does not reject a valid application payload first.

API responses use JSON unless the route explicitly returns HTML, XML, plain text, an export, or an SSE stream. Unmatched non-GET routes return `404`.

New usernames are trimmed and limited to 60 characters. Registration and password changes require passwords from 6 through 256 characters. Login remains compatible with existing credentials created before these limits were enforced.

Static serving resolves paths below `public/` and rejects traversal outside that root.

The install manifest exposes the SVG favicon with `purpose: any` and opaque 192 px and 512 px PNG icons with `purpose: any maskable`. The maskable declaration lets adaptive Android launchers clip the sky-blue `#57b9ff` canvas directly instead of placing it inside a white fallback circle. New sky-icon filenames prevent reuse of older cached black icon files. The separate 180 px Apple touch icon uses the same sun artwork on the same sky-blue background. The manifest uses `#57b9ff` for browser chrome and `#fff6dc` for the launch background, matching the app's sky and cream theme colors. PNG and web manifest files have explicit response MIME types.

The feed starts with a functional loading state whose sun matches `public/favicon.svg`. Its eight rays are grouped into four opposite pairs and animated only through opacity, so each pair appears and disappears together. `public/js/app/feed-loading.js` retains the initial semantic loader as a template and restores it before public-feed transitions; this clears authenticated cards immediately during logout or session expiry instead of leaving private content visible while `/api/feed` is pending. Successful public or authenticated rendering replaces the loader directly. `prefers-reduced-motion: reduce` disables the ray animation and leaves all pairs visible.

`domain.js`, `startup.js`, and the module entry point are discovered in the document head. The classic startup module reads the shared token key and begins the Bulgarian locale request plus either `/api/state` or `/api/feed` while the remainder of the HTML is still parsing. Rejections are captured to avoid premature unhandled-promise events. `initI18n()` and the main boot flow consume these promises, with their normal request paths retained as fallbacks. This avoids a late serial locale-then-state waterfall and duplicate startup requests.

Private and public feeds load 25 entries at a time. The server returns `entries` plus page metadata containing `offset`, `limit`, `total`, `hasPrevious`, `previousOffset`, `hasMore`, and `nextOffset`. Previous and next navigation replaces the current page instead of appending to it, so the feed retains at most 25 entry cards. Feed entries contain `photoCount` and versioned `photoUrls`, not base64 image bodies or duplicate legacy text fields. The first feed photo starts immediately with high fetch priority, while an `IntersectionObserver` starts other photos at low priority when they are within 120 px of the viewport. Private requests include the bearer token. Themed placeholders reserve image space until decoding finishes, and object URLs are revoked whenever the page is replaced. Entry update timestamps advance monotonically, including multiple edits in one second, so an edited photo always receives a new immutable URL. Versioned public photos use immutable public caching; authenticated photos use immutable private caching with `Vary: Authorization`, so repeat loads avoid transfers without sharing private responses across credentials. Opening the editor fetches the single complete entry, including its photos. After replacement has completed layout, the next animation frame jumps directly to the first card without scroll animation; `scroll-margin-top` keeps it below the sticky header. Stale requests are invalidated when search, navigation, or a live update changes the active page. Search is evaluated over all matching entry text and private tags on the server without returning image bodies. Public search does not inspect private tags.

Feed and shared-post photos use intrinsic dimensions (`width: auto; height: auto`) with `max-width: 100%` and the existing height limits. Automatic inline margins center each photo. Small images are not enlarged to fill a card; large images remain contained within the available space.

## Database and migrations

The database connection module enables WAL mode and foreign keys at startup, then delegates initialization to the schema module. Schema creation is idempotent. Older databases are upgraded with `addColumnIfMissing()` calls and a family bootstrap transaction. Feature repositories import the initialized connection and are combined through `server/db.js`, which keeps the existing persistence API stable for callers.

### `users`

- `id`, `username`, `password_hash`, `salt`, `created_at`
- `locale`, currently normalized to `bg`
- optional `display_name`
- optional `avatar` data URL
- optional case-insensitively unique `email`
- `failed_login_attempts` and optional `locked_until`; `-1` represents an indefinite admin lock

Avatars must be JPEG, PNG, WebP, or GIF and decode to no more than 300 KiB.

### `families` and `family_members`

Each user belongs to exactly one family through a unique `family_members.user_id`. A new user receives a new family. Entries and children are scoped by `family_id` so every family member sees the shared archive.

### `family_invites`

Invites record the target family, inviter, invitee, status, creation time, and response time. Status is `pending`, `accepted`, or `cancelled`.

Accepting an invite runs in a transaction. It moves the invitee family's entries, children, members, and relevant pending invites into the inviter family, then removes the old family row. This is a merge, not a reversible membership toggle.

### `sessions`

- bearer `token`
- `user_id`
- `created_at`
- `last_active_at`

`getSession()` updates `last_active_at`. At server startup, sessions inactive for more than seven days are purged. Session deletion is also used by logout and admin session clearing.

### `password_reset_tokens` and `mail_settings`

Reset rows store a SHA-256 token hash, user, expiry, optional use time, and creation time. Raw 256-bit reset tokens exist only in the generated email link. Tokens expire after one hour and are one-time use.

`mail_settings` contains one row with SMTP host, port, `tls`, `starttls`, or `none` security, username, password, sender, and update time. Admin responses expose only `hasPassword`, never the password value.

### `kids`

Children have an owner `user_id`, shared `family_id`, name, optional `dob`, and creation time. Removing a child from the family list does not alter existing entry text.

### `howlers`

Important columns:

- owner `user_id` and shared `family_id`
- legacy first-child `child_name`, full `child_names_json`, `title`, `happened_on`, and `age_note`
- legacy `quote` plus current `story`
- legacy first-image `photo`, ordered `photos_json`, `category`, `mood`, and `tags_json`
- `is_favorite` and `is_public`
- optional unique `share_token` for private link sharing
- `created_at` and `updated_at`

`child_names_json` stores the complete ordered child-name list. `child_name` remains populated with the first name for backward storage compatibility. Startup migration backfills existing rows as one-item lists. API objects expose `childNames` plus a compatibility `childName` label that joins all names with commas. Create and update requests accept `childNames`; requests using the former singular `childName` remain valid.

The browser derives `age_note` from the entry date and every selected saved child that has a birth date. A single child keeps the compact age value. Multiple children use semicolon-separated name-to-age pairs so the stored snapshot and all feed/export views remain unambiguous. A manually edited age note is preserved.

When editing, the child picker compares the existing age note with its current calculated value. A matching value is treated as automatically generated and recalculated after an event-date change; a nonmatching value remains a manual override. Entry photos render as an ordered single-column gallery of accessible buttons that open the selected image in the image-viewer dialog. Editor previews use the same vertical order without cropping. The same entry-photo button markup is used in client-rendered feed/detail cards and server-rendered direct post pages.

API objects expose derived `content` by joining non-empty `quote` and `story` values with one blank line. Current clients store the combined editor content in `story`; the old columns remain readable so earlier records are not lost.

`photos_json` stores up to six ordered data URLs. `photo` retains the first item for backward compatibility. Rows created before the collection column was introduced fall back to `photo` automatically, so existing images are not lost. Complete entry objects expose both `photos` and the compatibility `photo` value. Paged feed objects omit both fields and expose lightweight photo URLs instead.

Entry photos use allowlisted raster data URLs and each decodes to no more than 512 KiB. Images and avatars are stored inside SQLite, so they contribute directly to database and backup size.

`idx_howlers_family_feed` and `idx_howlers_public_feed` support chronological private and public page queries. Export and sitemap generation intentionally use the complete matching collection rather than the paged feed API.

The editor processes selected photos sequentially and uses an operation generation to discard stale asynchronous results after a reset or replacement. While processing is active, further photo selection, removal, and saving are disabled. `saveEntry()` also checks the processing state defensively before constructing the request.

## Authentication and authorization

Passwords are hashed with `crypto.scrypt` and a random per-user salt. Session tokens are 32 random bytes encoded as hexadecimal.

Five consecutive incorrect passwords temporarily lock a normal account for 15 minutes. Successful authentication or admin unlock clears the account counter. A process-local IP throttle blocks subsequent login or registration requests after eight failures within 15 minutes and is cleared by successful authentication. Forwarded addresses are trusted only when the immediate peer is localhost; when local Nginx appends a chain, the throttle uses its last address rather than a client-controlled first value. Expired per-address buckets are purged every 15 minutes. `slanchoff` and `koldkat` bypass automatic and manual lock logic.

An admin lock uses `locked_until = -1`, revokes all sessions, and closes active SSE clients. Resetting a password clears temporary lock state and revokes sessions, but does not bypass an indefinite admin lock.

Forgot-password requests return the same message for present, absent, and email-less accounts. A separate process-local limit allows three reset requests per client address in 15 minutes. A token is stored only after SMTP accepts the reset message. Links are built from trusted `PUBLIC_URL`, never the request `Host` header. SMTP connections time out after 15 seconds, and non-ASCII sender names and subjects use encoded mail headers.

Normal API clients send `Authorization: Bearer <token>`. EventSource and browser export navigation use `?token=` because those browser APIs do not set the bearer header in this app.

Authorization boundaries:

- authenticated archive routes are scoped to the session user's family
- every family member can create, edit, and delete entries in that shared archive
- public feed and public post routes expose only entries with `is_public = 1`
- public entry objects replace tags with an empty array
- private link routes require a valid random share token and also replace tags with an empty array
- admin routes depend on a direct localhost socket with no forwarding headers, not a user role
- `slanchoff` and `koldkat` cannot be deleted or locked through the admin API

Tokens are stored in browser `localStorage`. Deployments should use HTTPS when accessed across a network and should avoid logging URLs containing export or SSE tokens.

## API routes

### Authentication and profile

- `POST /api/register`: `{ username, password, email? }`, returns `{ token, username }`
- `POST /api/login`: `{ username, password }`, returns `{ token, username }`
- `POST /api/password-reset/request`: `{ identity }`, returns a non-enumerating delivery message
- `POST /api/password-reset`: `{ token, password, passwordConfirm }`, consumes a one-time token
- `POST /api/logout`: deletes the supplied session and closes its SSE clients
- `GET /api/me`: returns `{ username, email, displayName, locale, avatar }`
- `POST /api/locale`: authenticated compatibility endpoint that normalizes the account locale to `bg`
- `GET /api/profile`: profile, family members, and pending invites
- `PATCH /api/profile`: updates `displayName` and optional recovery `email`, then returns the refreshed profile
- `POST /api/profile/password`: changes a password after verifying the current password
- `POST /api/profile/avatar`: stores or clears an avatar data URL

### State and public content

- `GET /api/state`: authenticated application state with the first private feed page
- `GET /api/events`: guest or authenticated SSE stream
- `GET /api/feed?offset=&limit=&q=`: one public page without private tags
- `GET /api/public/howlers/:id`: one public entry without private tags
- `GET /api/public/howlers/:id/photos/:index`: one public photo with versioned immutable browser caching
- `GET /api/shared/:token`: one link-shared entry without private tags
- `GET /posts/:id`: server-rendered public entry or `404` for a private/missing entry
- `GET /shared/:token`: server-rendered link-shared entry with `noindex` metadata
- `GET /sitemap.xml`: root page plus up to 50,000 public entry URLs
- `GET /robots.txt`: crawler rules and sitemap address

Authenticated state contains `app`, `viewer`, a lightweight `profile` identity, `attention`, `summary`, the first `entries` page with `entriesPage`, `kids`, and a public fallback page only when the private archive is empty. Full family members and invitation lists are loaded from `/api/profile` only when the profile dialog opens. Logged-in startup requests `/api/state` directly instead of serially requesting `/api/me` first. Guest SSE state contains `app`, `publicFeed`, and `publicFeedPage`. The client appends the next batch from the public feed or archive endpoint as the end of the list approaches the viewport. Changing the search cancels the previous request and loads the first matching batch.

### Entries and children

- `POST /api/howlers`: creates an entry and returns `{ ok, entry, state }`
- `GET /api/howlers?offset=&limit=&q=`: one authenticated archive page
- `GET /api/howlers/:id`: one complete authenticated entry for editing
- `GET /api/howlers/:id/photos/:index`: one authenticated private or public entry photo
- `PUT /api/howlers/:id`: replaces an entry and returns `{ ok, entry, state }`
- `DELETE /api/howlers/:id`: deletes an entry and returns `{ ok, state }`
- `POST /api/howlers/:id/share`: returns a public path or creates and returns a stable private share path
- `GET /api/kids`: lists shared family children
- `POST /api/kids`: creates a child and returns `{ ok, kid }`
- `DELETE /api/kids/:id`: removes a child from the shared list

Current entry input uses `childNames`, `content`, and `photos`. Legacy `childName`, `quote`, `story`, and singular `photo` input remains accepted. Every entry requires at least one child name and either non-empty text or at least one valid photo. A missing title is accepted for photo entries and normalized to `Снимка`. Child names are deduplicated case-insensitively and a request may contain up to 20 names. Empty category and mood use `said` and `golden`; non-empty values must be in the fixed lists from `public/js/app/constants.js`.

New entries without `happenedOn` receive the server's current local date. The custom Bulgarian date controls display and accept `dd/mm/yyyy`, provide a themed Monday-first calendar, and convert valid values to ISO `YYYY-MM-DD` for the API and storage. Direct pages, exports, and admin timestamps also display dates as `dd/mm/yyyy`. Updates do not add a date to an intentionally undated old entry.

Private and public feed queries sort by immutable `created_at DESC, id DESC`. `happened_on` is event metadata only and does not affect feed position. Updating an entry changes `updated_at` but does not move it to the top of the feed.

### Family invites

- `POST /api/family/invites`: sends an invite by username
- `POST /api/family/invites/:id/accept`: accepts an incoming invite and merges families
- `DELETE /api/family/invites/:id`: declines an incoming invite or cancels an outgoing invite

### Export

- `GET /api/export?format=zip`: streams the signed-in user’s full family archive as a ZIP attachment
- `GET /api/export?format=txt`: downloads UTF-8 plain text
- `GET /api/export?format=pdf`: returns print-oriented HTML and opens the browser print dialog

The ZIP contains `index.html`, `entries.json`, and the stored photo and video files referenced by both. It uses the same family access scope as TXT and PDF. The server decodes one photo at a time and streams video from disk. It sends already-compressed media unchanged and streams the ZIP in the response without creating a temporary archive. The response is private and is never cached.

The PDF route does not generate a PDF file on the server. The user selects PDF in the browser print dialog.

TXT export records the number of attached photos but cannot contain image files. Print/PDF embeds every attached photo and permits a multi-photo card to continue across pages while keeping each image intact. Neither format is a machine-restorable archive of the stored image data.

### Admin

All admin routes require a direct localhost request. Requests with forwarding headers receive `404`, even when the reverse proxy connects from localhost. Browser requests use the same themed 404 page as missing pages and unavailable posts. Admin API requests return a JSON 404.

- `GET /admin`
- `GET /api/admin/stats`
- `GET /api/admin/users`
- `GET /api/admin/entries`
- `PATCH /api/admin/entries/:id`
- `DELETE /api/admin/entries/:id`
- `DELETE /api/admin/users/:id`
- `DELETE /api/admin/users/:id/sessions`
- `PATCH /api/admin/users/:id/lock`
- `GET /api/admin/mail`
- `PUT /api/admin/mail`
- `POST /api/admin/mail/test`
- `POST /api/admin/vacuum`

Admin entry mutation returns `404` when the entry does not exist. Protected-user deletion and locking return `403`. Saving SMTP with a blank password preserves the existing secret.

## Entry validation

Server validation enforces:

- one through 20 children per entry, deduplicated without regard to letter case
- each child name up to 60 characters
- title up to 120 characters, with `Снимка` supplied for untitled photo entries
- current combined content up to 5,000 characters
- legacy quote up to 800 and story up to 4,000 characters
- a real calendar date in `YYYY-MM-DD` form when present
- fixed category and mood values
- zero through six ordered photos
- raster image MIME, decoded size of at most 512 KiB per photo, and matching file signature

Entry validation errors include both `error` and a stable `field` name. The editor keeps the message in its bottom alert and applies `aria-invalid`, `aria-describedby`, and the red `editor-field-invalid` style to the matching control. Editing that control clears its visual error state and the stale message.

An entry must contain text, at least one photo, or a completed video attachment. Photo-only and video-only entries do not require filler text.

Video uploads reserve an ID with `POST /api/videos` and send chunks of up to 512 KiB with `PUT /api/videos/:id?offset=…`. A post may reference only finished uploads within its own family or new uploads owned by the saving account. The editor sends the final post request after the uploads finish. The server stores video files under `uploads/videos` by default, or under the path in `HOWLERS_VIDEO_DIR`. The SQLite backup contains attachment metadata. Include the video directory for a full media backup. Unattached uploads expire after one day.

Playback starts only when the viewer presses Play over the centered still frame. FFmpeg and ffprobe generate the JPEG and its oriented dimensions when uploading finishes. The preview and player share the same dimensions. The poster endpoint checks the same family, shared-link, and public visibility rules as the video. Private streaming requires a short-lived access ticket.

Tags are normalized by trimming, removing empty values and duplicates, and keeping at most eight.

## Live update model

The browser hydrates over HTTP and then opens `/api/events`.

- authenticated clients receive family metadata and one private feed page
- guest clients receive one current public-feed page
- entry mutations publish to all clients because they may affect public content
- profile, child, and invite changes publish to affected family users
- create, update, delete, and live events refresh the active page; if deletion empties the last page, the client moves to the new final page
- the first SSE snapshot is compared with the HTTP startup snapshot and ignored only when identical, preventing a duplicate initial feed render and duplicate first-photo request without losing a change that occurred between the two connections
- invalidated sessions receive `{ sessionExpired: true }` before the stream closes
- failed streams are removed so they cannot make later mutations fail
- EventSource reconnects after transient network loss

There is no custom SSE heartbeat. Reverse proxies should allow long-lived event-stream responses and disable buffering for `/api/events`.

## Backups and recovery

At startup the scheduler waits until the next clock-hour boundary. It then runs every hour.

Each run:

1. creates a consistent temporary SQLite snapshot with `VACUUM INTO`
2. compresses it as `backups/database-YYYY-MM-DD_HH-00-00.zip`
3. removes the temporary snapshot
4. deletes `.zip` and `.sqlite` backup files older than 14 days
5. logs creation and retention results

If snapshot creation or `zip` fails, the error is logged and later hourly attempts remain scheduled. A server restart does not create an immediate backup.

Recovery is manual. Stop the server, preserve the current database files, extract a selected archive, place the recovered SQLite file at `DATABASE_PATH`, and then restart. Test recovery on a copy before replacing production data.

## Public pages and SEO

The home page uses Bulgarian title, description, Open Graph metadata, PWA metadata, and `WebSite` JSON-LD that explicitly describe it as a place for детски бисери, смешни детски реплики, and family stories. Public entry pages use `/posts/:id` and include canonical metadata, Open Graph fields, JSON-LD article data, and the normal application shell. Only public entries are included in the sitemap.

Private entries are shared through `/shared/:token`. The token is 24 cryptographically random bytes encoded as a 32-character base64url value and protected by a partial unique database index. Conditional creation prevents simultaneous share requests from replacing a token that another request just returned. The token is created only by the authenticated share endpoint, remains stable for later shares, and is never included in state, feed, SSE, or sitemap payloads. The link is intentionally accessible without login to anyone who knows it. Both the HTML response header and page metadata mark it `noindex, nofollow`. The response also uses `Cache-Control: private, no-store` and `Referrer-Policy: no-referrer`; the JSON link endpoint and private-entry API are non-cacheable as well. `/shared/` is not blocked in `robots.txt`, because a crawler must be allowed to fetch the response before it can honor `noindex`. Private numeric `/posts/:id` routes still return `404`.

The authenticated feed keeps a share action for private entries so a family member can create or reuse the token. Once `/shared/:token` is opened, the server renders the detail share control with `hidden`, and the client controller keeps it hidden based on the route kind. Public `/posts/:id` details retain the share action.

The base URL is built from `X-Forwarded-Proto`, `X-Forwarded-Host`, or `Host`. A reverse proxy must provide trustworthy values so canonical and sitemap URLs are correct.

## Frontend behavior

The main client keeps token and UI state in module scope, renders escaped user text, and converts the supported lightweight formatting markers and emoticon tokens to safe HTML.

Post bodies use justified alignment through the shared `.entry-content` rule, including feed cards, hydrated detail dialogs, and server-rendered detail content. `overflow-wrap: anywhere` protects narrow screens, while `hyphens: auto` can use the document's Bulgarian language metadata when supported by the browser.

Modal dismissal accepts Escape, the close button, or an intentional click on the backdrop. Pointer dragging that starts inside a dialog does not dismiss it when released outside.

The editor and profile overlays follow `window.visualViewport.height` and `offsetTop`, updating on viewport resize and scroll. This avoids positioning either mobile sheet against the larger layout viewport while browser chrome or the software keyboard reduces the visible area. CSS `100dvh` is the fallback, safe-area insets pad both overlays, and background scrolling is locked while either is open. On mobile the editor and profile use the full visible height from the top edge, scroll internally, and keep their headers sticky.

The shared-post dialog keeps the entry title only inside the entry card. Its compact header contains the shared-post label and close control, avoiding a duplicate visible title. The dialog uses `height: fit-content` because Brave's native modal top-layer rules stretch `height: auto` to the available viewport after `showModal()` hydration. It keeps an 8 px viewport margin on narrow screens and gives long posts a bounded, internally scrolling body. Private shared links hide the otherwise empty footer because they deliberately have no share action. Server-rendered detail routes use explicit 50% positioning and translation so the pre-hydration dialog is centered without stretching to the viewport. On narrow screens the family settings sheet receives dialog semantics, moves focus to its close control, traps keyboard focus while open, closes on Escape, and returns focus to its opener.

Hydrated post details preserve the server view's semantic `h1`. Closing a direct detail route restores the root title, canonical link, description, and Open Graph metadata, and removes detail-only robots, referrer, and JSON-LD elements. Reopening the mobile editor resets its scroll container to the top before it becomes visible.

Direct `/posts/:id` and `/shared/:token` responses mark their populated dialog with `data-server-rendered`. The server uses the same safe formatting renderer as print export, so supported text markers and SVG emoticons are visible before JavaScript runs. CSS fixes that dialog above the app with an opaque viewport-covering shadow before JavaScript runs. During boot, `openInitialRoute()` consumes the embedded entry immediately after localization and before authentication or feed loading. The main feed then hydrates behind the already visible modal, so a direct share hit presents the requested post first while retaining instant close-to-feed navigation. Optional footer nodes are guarded during startup, allowing a newly deployed client to hydrate an older in-memory server shell during a rolling restart.

The CSS uses three responsive ranges:

- up to 860 px: the layout becomes one column
- up to 600 px: controls stack and editor/profile dialogs use the full visible mobile viewport
- up to 860 px: family summary and child management move into a full-screen settings sheet opened from an SVG cog in the app header; its sticky close row and `z-index: 120` keep it above the `z-index: 100` navigation bar
- the narrow-screen child form applies full width only to its direct submit button; the nested date-picker trigger retains its fixed input-sized dimensions, and its SVG is explicitly constrained to the button box
- up to 400 px: compact actions stack where necessary

The background illustration is fixed to the viewport. Its doodles are aligned with the sky, sand, and grass color bands.

## Internationalization

`public/js/i18n.js` loads JSON locale files, applies `data-i18n`, placeholder, and tooltip attributes, and exposes `t()` for dynamic text. Only `bg` is currently supported.

To add a locale, create a matching JSON file, add its code to `SUPPORTED`, and provide a UI selection and persistence flow. Server-side errors and rendered public pages also need translation work before the application can be considered multilingual.

## Verification and documentation workflow

Available commands:

```bash
npm test
npm run docs:build
npm run docs:html-check
npm run docs:check
npm run hooks:install
```

`npm test` starts the server on a temporary port with a temporary SQLite database and backups disabled. It covers malformed and oversized requests, duplicate emails, automatic and manual account locks, forwarded-address throttling, reset-request limits, protected accounts, password reset consumption, write-only SMTP settings, profiles, passwords, avatars, invites, family merge, children and calendar dates, single-child and multi-child entries, formatting tokens, single and multiple photos, authenticated and public lazy-photo routes, legacy-photo migration fallback, lightweight feed payloads, default and custom feed pages, archive-wide search beyond the first page, public and private-link sharing, sitemap exclusion, public feed, SEO routes, export, logout, and direct-only admin routes.

`docs/*.md` files are the source of truth. `npm run docs:build` regenerates standalone HTML equivalents, while `npm run docs:html-check` fails if generated HTML is stale.

`npm run docs:check` examines staged application changes, including deletions, requires a staged Markdown documentation update when behavior, API, storage, setup, or maintainability changed, and verifies that all generated HTML files match their Markdown sources. A Git inspection error fails the check. `DOCS_GUARD_BYPASS=1` skips only the relevance check and still checks HTML synchronization.
