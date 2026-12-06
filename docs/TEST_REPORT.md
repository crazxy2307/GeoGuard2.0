# Verification report — 2026-12-06

The software checks below cover the implemented PWA/reporting boundaries. Physical Android USB checks now supplement browser automation. This is not full production acceptance. SMS and voice live testing are deferred by the user; no real emergency message, email or call was sent. Historical results and failures remain in IMPLEMENTATION_LOG.md.

## Environment and isolation

Node 22.22.2; React 18, Vite 7, Tailwind 3; Linux Chrome plus Playwright Firefox/WebKit. Backend integration uses Supertest, real loopback Socket.IO and isolated MongoDB Memory Server databases. It does not insert test incidents into the configured MongoDB account. Provider unit tests inject adapters; Nodemailer JSON transport constructs all account emails without network delivery.

Browser tests use production `dist`, the real service worker and IndexedDB, emulated location and a blank Mapbox token. A synthetic HTTP API on loopback 5077 serves all three browsers through preview port 4180. This is essential: page-level request interception did not reliably catch worker-controlled WebKit requests. The fixture never connects to MongoDB/providers. CI installs all three engines; it has not run remotely.

Physical testing used the user's Android 14 RMX3392, Chrome 157.0.8103.78, viewport 360×705 at DPR 3, USB localhost forwarding and Chrome DevTools. No native APK was installed. Fixture preview port 4175 was isolated from the normal configured app at 4173. Device serials, debugging keys and precise coordinates are omitted from evidence.

## Executed commands and results

| Command from repository root | Expected / actual |
| --- | --- |
| `npm test --prefix frontend` | PASS: 31 tests, zero failures |
| `npm test --prefix backend` | PASS: 33 tests, zero failures |
| `npm run lint --prefix frontend` | PASS: zero errors, zero warnings |
| `npm run check --prefix backend` | PASS: backend JavaScript parses |
| `VITE_MAPBOX_TOKEN='' VITE_API_URL='' VITE_SOCKET_URL='' npm run build --prefix frontend` | PASS: production build, worker and shell; large library chunk warning remains |
| `npm run test:e2e --prefix frontend` | PASS: 48 tests (16 each Chromium/Firefox/WebKit) |
| `npm ci --prefix frontend --dry-run --ignore-scripts --no-audit --no-fund` and same in backend | PASS: lockfile/manifest consistency; not a second clean installation |
| `npm audit --prefix frontend --json` and same in backend | PASS snapshot: zero advisories in both; [DEPENDENCY_AUDIT.json](DEPENDENCY_AUDIT.json) |
| `node frontend/scripts/check-android.mjs` then `node frontend/scripts/check-android-offline.mjs` with documented isolated fixture setup | PASS on physical phone; [checks.json](android-evidence/checks.json) |
| Design skill source lint in new drawer/CSS scope | 0 FAIL / 2 WARN; both flag explicit `box-shadow: none` resets |
| Design skill inspector, isolated drawer preview at 4183 | Light settings: 0 FAIL / 4 WARN; dark menu: 0 FAIL / 5 WARN at desktop/tablet/mobile; explanations in VISUAL_REVIEW.md |

**112 automated test cases pass** (31 frontend + 33 backend + 48 browser cases). Physical USB observations are recorded separately, not added to this count. No type checker is configured. Python source is checked with `ast.parse` without rewriting pre-existing bytecode changes. The only repository `git diff --check` issue is pre-existing `flowchart.html:30` whitespace; do not attribute it to this pass.

## What is covered

Frontend: uncertainty/freshness/geofencing, network tiers, owner-scoped IndexedDB, atomic snapshots and cursor recovery, idempotent queues/leases/backoff, metadata acknowledgment retention, resumable chunk skipping/stable IDs, background limited-grant expiry and account checks, failed/wrong-account push handling and shared cooldowns, worker precache/update/expiry/private-content handling, static `Vary` cache regression, optional keyword/duplicate hints and essential Hindi catalog coverage.

Backend: concurrent report idempotency/conflicts; auth/ownership/projection; real geospatial snapshot/delta/tombstone/expiry queries; votes/confirmation deltas; private expiring SOS and signed monotonic receipts; mocked provider/push deduplication; journey consent/cancellation/timers; MIME spoof rejection; resumable parts/hash/finalization/retry/ownership; report-only grants/expiry/revocation/no account/SOS access; bounded mocked orphan cleanup preserving incident references; Nodemailer compatibility/escaping; real socket regional relevance and reconnect/rejoin.

Browser workflows: seven widths (320, 360, 375, 390, 430, 768, 1440); SOS confirmation/cancel and tablet filters; packs, offline reload and durable queued report recovery with one submission; detail hydration, rejected vote rollback, authoritative deletion; emergency failure without false delivery; Hindi reporting/SOS states; photo cover pixels, saved-image re-encoding and nested-dialog keyboard focus/Escape.

Physical phone: secure context, active worker, no horizontal overflow, SOS confirmation/cancel, manual zero coordinates and unknown accuracy, Hindi settings, cached reload after removing the USB preview reverse port, report/pack persistence across unavailable backend and reload, and exactly one submission when forwarding returns. A normal preview with the configured public Mapbox token rendered streets; style responses were HTTP 200. Initial real location acquisition timed out; a later browser location fix became available without recording coordinates. Accurate/outdoor GPS acceptance remains open.

## Failures found and corrected in this follow-up

- Background worker entry exports were tree-shaken away in the first build. Explicit entry signature preservation restored executable worker exports; actual offline browser checks caught this.
- Android Chrome module requests include an `Origin` header. Static precache responses had `Vary: Origin`, causing header-sensitive cache misses and a blank disconnected reload. Static lookups now normalize to the allowlisted asset path and ignore response variation for these build assets only; APIs/uploads remain excluded. A regression assertion and the physical disconnected reload now pass.
- Nested editor focus traps competed, and an immediate Escape could occur before focus moved inside. Only the top visible modal traps Tab; photo review handles Escape at document capture and restores focus. Safety dialogs are portaled above page navigation/toasts.
- Attachment preparation could capture an old file list. Selection is serialized and uses the current list, with recording/review disabled while processing.
- Local deletion wording now acknowledges that text metadata may already be on the server while media is pending.
- Hindi tests first assumed decorative category emoji were part of the label and later matched two location labels. Decorative icons are hidden from accessibility names and tests select the emergency dialog explicitly. Missing essential labels/states and Hindi speech-recognition locale were corrected.
- Page-level API mocks missed service-worker-controlled WebKit fetches; the real loopback fixture server fixes test isolation across engines. Earlier Firefox offline failure also disappeared with this fixture; the final three-engine run passes without skipping offline assertions.
- Live badges now require a connected socket. Existing Mapbox branding/attribution was hidden in legacy CSS. Required controls were restored and mobile buttons repositioned above the attribution row.

The original pass also fixed missing index precache, interrupted delta writes, lost upload acknowledgments, false SOS success, compact/full-detail mismatches and mobile overlay interception. See the central history for exact prior results.

## Real configured-service probes

[PROVIDER_CHECKS.json](PROVIDER_CHECKS.json): MongoDB/Redis connected through normal local startup; SMTP authentication and Cloudinary ping succeeded without sending mail or publishing incident media. Mapbox style fetch/render succeeded. **The user replaced the initially invalid Gemini key.** Model listing succeeded, but the previous `gemini-2.5-flash` returned 404 (unavailable to new users). The shared default is now `gemini-3.5-flash-lite`, overridable with `GEMINI_MODEL`; the existing SDK passed a JSON connectivity call and the actual chat service returned its expected connection-check reply. This is service integration evidence, not validation of safety judgments. No key is printed in evidence. Google OAuth, real media publication and push delivery were not claimed tested.

[DATABASE_INDEX_CHECK.json](DATABASE_INDEX_CHECK.json): read-only inspection found all declared indexes for the 11 safety/sync/upload/grant models. Normal app startup uses additive Mongoose collection/index creation; the audit inserted/deleted no documents. No destructive production migration was executed.

## Remaining acceptance work

- Home Screen standalone launch was confirmed by the user. Outdoor location, permission denial/recovery, camera/microphone, keyboard/rotation, lock/unlock, battery and browser eviction still need acceptance. USB checks are narrower than these lifecycle requirements.
- Actual Google OAuth/device redirects, real route/reroute/corridor behavior, full desktop/admin/news/community regression, and configured media publication/recovery under real interruptions.
- Deliberate real Web Push permission/subscription/delivery on a signed-in test account; VAPID keys exist privately but dispatch stays disabled. SMS/voice remain deferred. No claimed delivery receipt from a mocked adapter is treated as live delivery.
- Reviewed AI outputs and calibrated prediction still need real historical data and evaluation. Manual photo covers are implemented; automatic face/plate detection is not.
- Secondary legacy Hindi screens and arbitrary provider error translation, accessible screen-reader checks and full two-tab/upgrade/device lifecycle review.
- Public HTTPS deployment-origin checks, distributed workers/spatial fanout/load, memory/battery, independent security review, monitoring/backups/retention. Existing session JWT storage remains exposed to any successful same-origin XSS.
- Licensed offline street maps/rerouting, raw cell data and guaranteed closed-app GPS are not provided by this browser PWA.

Historical [PERFORMANCE.json](PERFORMANCE.json) is one earlier mocked, unthrottled localhost run, not a physical benchmark. Current chunk splitting and Vite build time do not establish mobile speed or battery improvement. No release or production deployment was performed.


## Appearance and OAuth follow-up — 2026-12-06

The repeat three-engine run passed 42/42 browser cases. New cases switch light/dark at 390 and 1440 pixels, check dialog surface/text and browser theme color, reload offline and switch back. Two new domain tests cover light/dark/satellite/unconfigured map styles and route-source/layer restoration. Existing reporting, redaction, account queue, sync and SOS checks remain passing. Three isolated-Mongo OAuth cases cover browser binding, exact return origins, state/code expiry, replay, disabled accounts and JWT-free redirects; one app-level test checks the CORS allowlist. These checks do not exercise Google's live consent service.

Real Mapbox dark-v11 and light-v11 returned HTTP 200 and rendered streets in a fresh desktop Chromium profile. Light maps were photographed at 1440/768/390 pixels without horizontal overflow; dark styling and reload persistence also passed. See [theme evidence](theme-evidence/checks.json). No location permission, authentication, incident creation or dispatch was used. Physical Android Chrome passed selecting and reloading both appearances on the isolated fixture origin; [device evidence](theme-evidence/android-checks.json). This is distinct from the user's confirmation of standalone Home Screen launch.

Source lint remains 0 FAIL / 7 WARN. Final visual inspection: light 0 FAIL / 0 WARN; dark 0 FAIL / 1 WARN (existing functional icon controls). Initial light contrast failures were fixed, and the empty desktop feed was shortened. Details and photographs are in VISUAL_REVIEW.md. Configured phone output is refreshed in ignored dist-phone at localhost:4173. Large existing library chunk warnings remain. Live Google sign-in, real media/provider recovery, full installed-app lifecycle/outdoor readability, push and broader load/security/legacy acceptance remain pending; SMS/voice remain deferred.


## Sliding navigation follow-up — 2026-12-06

Current clean run: **48/48 browser cases passed in 9.7 minutes**, 16 each in Chromium, Firefox and WebKit. Frontend unit tests pass 28/28; backend integration tests pass 29/29. Frontend lint has zero errors/warnings. Blank-token production and separate configured-phone builds pass; existing large library chunk warnings remain. No dependencies changed in this navigation pass.

The new store test iterates every routine section and verifies exclusive switching, map-picking reset and preservation of theme/authentication/navigation state. Six new browser cases (390/1440 × three engines) verify solid drawer surfaces, reachable header/bottom navigation, retained report text after section switching, compact map picking/manual placement, and return to the map without overflow. Existing offline, sync, theme, photo/privacy, Hindi, SOS and incident-detail regressions pass.

An earlier full run had 42 passes and six failures because the old tablet/desktop Filters text selector matched both the new region title and a control. The assertion now selects the Filters region semantically; the clean full run above passed without skips. Initial extraction errors (a null incident guard and removed motion import) were corrected before that run. The first Android attempt timed out with the fixture page outside the foreground; explicitly bringing only that fixture tab forward fixed the automation setup.

Physical Android Chrome passed header switching while a section is open, direct bottom Routes navigation, report draft retention, opaque light/dark panels, Map dismissal and zero page overflow. See [device results](navigation-evidence/android-checks.json), [light screenshot](navigation-evidence/android-light.png) and [dark screenshot](navigation-evidence/android-dark.png). The synthetic fixture used no real account, submission, location sharing, configured database writes or dispatch. These observations do not validate native keyboard, rotation, outdoor GPS, assistive technology or app lifecycle behavior.

The normal preview at localhost:4173 contains the configured build. User-reported Home Screen standalone launch remains separate evidence. Broader acceptance items above, including live OAuth/media/push, remain open; SMS and voice stay deferred.


## Repository merge verification — 2026-12-06

Merged the incoming `crazxy2307/GeoGuard2.0` main at `7ab5bdc` with the local implementation, retaining both histories. Final merged run: **31 frontend + 33 backend + 48 browser = 112 passing cases**, zero skipped. The three-engine browser rerun took 3.3 minutes. Frontend lint reports zero errors/warnings; backend source parsing and both blank-token/configured-phone production builds pass. The existing library chunk-size warnings remain. No dependencies changed during this merge.

Seven added regressions cover route-segment hazards between vertices, reasonable bypass ranking, excessively long detour exclusion, missing Mapbox configuration without a fabricated road, combined text assessment/non-Latin fallback, rejection of private-host media fetching without authenticity claims, and actual isolated-Mongo corridor queries/invalid coordinates. The incoming routing/search/assessment behavior was reconciled with local owner-scoped offline data, location provenance, shared appearance and sliding sections. Development OTP/database fallback requires explicit flags and development mode. Credentials, generated bytecode/builds and local inspector artifacts are excluded from the commits; staged private-credential scans passed.

This is local post-merge verification. Earlier physical screenshots remain pre-merge evidence; fresh full device lifecycle/live-service acceptance and a remote GitHub Actions result are not claimed. Public main is the requested publication target; no force push or production deployment is required.
