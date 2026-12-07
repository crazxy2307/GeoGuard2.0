# GeoGuard — Functional Audit, Fixes and Handoff (2026-12-07)

This file lets another person or account continue the work. It covers what was audited, what was
changed, what was verified (with evidence), what is still failing and what is blocked.

## 1. How to run it

```bash
npm ci --prefix backend && npm ci --prefix frontend
npm run dev --prefix backend          # :5000 (needs backend/.env)
npm run dev --prefix frontend         # :5173
# Optional voice service: python3 -m venv calling_agent/venv && calling_agent/venv/bin/pip install -r calling_agent/requirements.txt
```

Secrets live only in `backend/.env`, `frontend/.env`, `calling_agent/.env` (git-ignored). New
settings added this session (all optional, in `backend/.env`):

| Variable | Default | Purpose |
|---|---|---|
| `AUTH_RETURN_ORIGINS` | – | Extra app origins allowed to finish Google sign-in (e.g. `http://localhost:4173` for the USB phone preview) |
| `LIVE_EVIDENCE_CATEGORIES` | `accident,hazard,infrastructure` | Categories that need an on-site in-app camera photo (empty = off) |
| `EVIDENCE_RADIUS_M` / `EVIDENCE_MAX_ACCURACY_M` / `EVIDENCE_MAX_FIX_AGE_MS` / `EVIDENCE_CAPTURE_WINDOW_MS` | 250 / 100 / 120000 / 900000 | Evidence checks |
| `META_API_KEY` | – | Added by the owner; **not used by code yet** (see §6) |

Phone testing: `npm run build --prefix frontend` with empty `VITE_API_URL`/`VITE_SOCKET_URL`, then
`npm run preview --prefix frontend -- --host 0.0.0.0 --port 4173`, `adb reverse tcp:4173 tcp:4173`
and `adb reverse tcp:5000 tcp:5000` (the second is needed for Google sign-in on the phone).

**Test-safety rule:** when running the frontend against the fixture API, start Vite with
`VITE_API_URL= VITE_SOCKET_URL=` so requests go through the proxy. With the values from
`frontend/.env` the app talks to the real backend on :5000 and the real database.

## 2. Work completed this session (chronological)

1. Ran all three servers; wired backend ↔ calling agent with a shared secret (`VOICE_DISPATCH_ENABLED=false`).
2. Responsive + PWA pass (fluid grids, touch targets, landing page, sign-in sheet, manifest shortcuts,
   maskable icon, safe-area, lazy globe: landing chunk 374 KB → 4.75 KB gzip on phones).
3. Phone UI overhaul, **phone-only** (`frontend/src/styles/mobile-ui.css`, every rule inside
   `max-width: 767px`; verified by parsing: 0 of 194 rules outside the breakpoint): header, section
   tabs, bottom nav, route guidance bottom sheet, SOS sheet, Routes, Offline & Safety, Admin, News.
4. Installed PWA on Android over USB; fixed MongoDB connect timeout (5 s → 30 s, Atlas took 14–17 s).
5. Google sign-in on the phone: allowed origin + fixed 403 caused by Android Chrome re-sending the
   OAuth callback (`replayOAuthCallback`, test in `backend/test/oauth.test.js`).
6. End-to-end safety audit and fixes (below).

## 3. Audit findings and fixes

| # | Sev | Finding (root cause) | Fix | Regression test |
|---|---|---|---|---|
| 1 | P0 | Photos attached after metadata-first submission were **never verified** (verification ran only at create, which carries no media) | `assessIncident` runs on `PATCH /incidents/:id/media` with server receipts | `audit.test.js` “photos attached after…” |
| 2 | P0 | Images the vision model could not examine **passed** (neutral fallback scores 0.63 > 0.5) | Unassessed → `needs_review`, reason `image_unassessed` | “image that the vision check cannot assess…” |
| 3 | P0 | Create accepted arbitrary `mediaUrls`/`mediaMeta` (incl. client EXIF) from the client | `sanitizeMedia`: only this deployment's Cloudinary URLs; client EXIF ignored; server extracts EXIF at upload | “client-supplied media URLs…”, “client-supplied EXIF…” |
| 4 | P0 | Text decision let any spam-free text pass (`0.45` legitimacy term ⇒ relevance ≥ 0.18 enough); wallet-for-fire, contradictions passed | Three outcomes: rejected / published-for-review / accepted; per-signal rules, contradiction, title↔description mismatch, keyword stuffing, repetition | 11 text cases in `audit.test.js` |
| 5 | P0 | Report text was pasted into the Gemini prompt (prompt injection) | JSON data block marked untrusted; instruction-like text flagged; AI cannot override structural flags | “treats report text as data…” |
| 6 | P0 | No in-app camera / no on-site evidence | `CameraCapture.jsx` (live camera + fresh GPS), `domain/evidence.js`; reports in evidence categories stay hidden until a valid capture (distance, accuracy, fix age, time window, EXIF-older check) is attached | evidence tests in `audit.test.js`; browser run 17/17 |
| 7 | P1 | Server rejections of queued reports were silent (user saw “saved”) | Queue announces outcome; toast for submitted / under review / not published | manual + browser |
| 8 | P1 | `metadata.needsReview` was written but never read | “Under review” badge, admin “Needs review only” filter with reasons, verify clears flag, sync/nearby/corridor carry the flag | – |
| 9 | P1 | Review-flagged reports had full routing weight | Weight 0.5× of a normal unverified report (verified 1.2×) in backend and client scoring | “reports flagged for review weigh less…” |
| 10 | P2 | Danger-zone warnings repeated every 5 min while inside a zone; no exit tracking | Entry/stay-quiet/exit with 20 % + 50 m hysteresis (`geofenceExited`, `markZoneExited`) | `frontend/test/background.test.js` |
| 11 | P2 | City/admin search used raw `RegExp(user input)` (wildcards, ReDoS) | `literalPattern` | “city filter treats user input as text” |
| 12 | P2 | Report rate limit per IP (carrier-NAT collateral, IP rotation bypass) | Per account when signed in | “report rate limit applies per account” |
| 13 | P2 | No image dimension/corruption check | Header dimension parse; 64–16384 px | “uploaded images with unreadable…” |
| 14 | P3 | `NaN` relevance score for non-Latin text | Return object from helper | – |

Working as designed (verified): text verification runs on the backend; upload magic-byte, size and
quota checks; idempotent report IDs; moderation is role-gated; expired/hidden/fake reports never
reach routing or sync; safety packs expire after 6 h; SOS never claims delivery without receipts.

## 4. Test results (final run)

| Suite | Result |
|---|---|
| Backend `npm test --prefix backend` (in-memory MongoDB, providers off) | **63/63 pass** |
| Frontend unit `npm test --prefix frontend` | **32/32 pass** |
| Frontend lint | clean |
| Camera/evidence browser walkthrough (fake camera, simulated GPS, isolated fixture) | **17/17 pass** (granted, camera denied, location denied, poor accuracy, non-camera category) |
| Phone layout walkthrough 320–600 px (30 scenarios) | pass (earlier in session) |
| E2E `npx playwright test --project=chromium` | **12/16 pass — 4 FAIL** (see §5) |
| Live Gemini text/image verification | **BLOCKED** — key rejected (`API_KEY_INVALID`) |
| Meta Llama API | **BLOCKED** — key rejected (`401 invalid_api_key`) |
| Real-device background geolocation, push delivery, SMS/voice | NOT TESTED (provider/device) |

## 5. Known failures — next steps (start here)

1. **4 E2E tests fail** (`frontend/test/e2e/pwa.spec.js`: offline shell report, photo covers, sliding
   sections at 390 & 1440). Cause: they submit a **Hazard** report via the gallery picker and
   “Pick on Map”; Hazard now requires the in-app camera. Fix: switch those tests to a non-evidence
   category (e.g. `weather`) or set `LIVE_EVIDENCE_CATEGORIES` for the e2e fixture, and add an e2e
   path that uses Chrome's fake camera (`--use-fake-device-for-media-stream`). Note the fixture
   server does not implement `/api/uploads` or `/api/incidents/evidence-policy`.
2. Decide the evidence category policy with the team (fire and crime deliberately excluded: asking
   people to photograph a fire or offender is unsafe). A queued report rejected for evidence cannot
   currently retake its photo; the user must file a new report.
3. Replace AI keys: valid `GEMINI_API_KEY`, or implement a Meta Llama adapter once `META_API_KEY`
   authenticates (`textVerification.service.js`, `imageVerification.service.js` use
   `@google/generative-ai` only).
4. Keyword fallback cannot catch real category words mixed into unrelated text (e.g. cricket
   chatter + “there was a crash”); needs a working model.

## 6. Limitations (not claimable as guarantees)

- GPS and capture metadata come from the device: mock locations and modified clients can still fake
  them. EXIF time has no zone, so only photos > 15 h older than the capture are detected.
- Danger-zone warnings run in the foreground only; browsers do not provide continuous background
  geolocation. Push alerts (verified incidents only) need VAPID keys and explicit opt-in.
- Offline maps: base map tiles are not downloaded; safety packs contain report metadata only.
- Reports flagged for review are still published (labelled) and still count, at reduced weight.

## 7. Files changed (main ones)

Backend: `domain/evidence.js` (new), `domain/media.js`, `domain/safety.js`, `controllers/incidentController.js`,
`controllers/adminController.js`, `controllers/syncController.js`, `routes/incidents.js`,
`routes/uploads.js`, `routes/auth.js`, `services/textVerification.service.js`,
`services/imageVerification.service.js`, `services/aiVerification.service.js`,
`services/safeRouting.service.js`, `services/oauthFlow.js`, `middleware/rateLimiter.js`,
`models/*`, `config/database.js`, tests `test/audit.test.js` (new), `integration.test.js`, `oauth.test.js`.

Frontend: `components/safety/CameraCapture.jsx` (new), `services/evidence.js` (new),
`styles/mobile-ui.css` (new), `features/incidents/ReportPanel.jsx`, `components/safety/*`,
`services/offline/{reportQueue,reportTransport,alertReceipts}.js`, `domain/safety.js`,
`utils/safeRouting.js`, admin/news/detail panels, PWA files (`build/pwa.js`, manifest, index.html),
tests `test/background.test.js`, `test/translations.test.js`.

Screenshot: `docs/audit/mobile-after-430px.png`.
