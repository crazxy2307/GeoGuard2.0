# GeoGuard 2.0

GeoGuard is a geospatial safety-information platform with incident reporting, community moderation, risk-aware route comparison, location sharing and consent-based emergency contact requests. Its responsive React application now includes an installable PWA shell, owner-scoped offline data, safety packs and a durable reporting queue. Reports and heuristics can be incomplete: absence of reports never establishes safety.

**Development status:** the core PWA and safety-state changes are implemented with automated verification. Real provider delivery, physical Android/iOS behavior and broader security/operational acceptance are release blockers. This repository is not certified production-ready. See [IMPLEMENTATION_LOG.md](IMPLEMENTATION_LOG.md) for actual progress, changes and deferred work.

## Features

- Solid sliding workspace panels with one active section, direct section tabs, reachable header/mobile navigation and retained report drafts. Routine panels do not cover the app with a blocking backdrop.
- Shared desktop dashboard and mobile Map/Alerts/SOS/Routes/Profile navigation, expandable nearby list, touch controls, safe-area/reduced-motion support and daylight controls. Persistent light/dark appearance applies to the full interface, online street maps and the offline diagram; change it in **Offline & safety → Settings → Appearance**. Satellite imagery keeps its original colors.
- Versioned static-shell service worker, regular/maskable icons, Android/browser installation prompt and iOS Home Screen instructions. Offline startup requires a completed online initialization.
- IndexedDB regional incident snapshots, named circular/route-corridor safety packs, cached route instructions and an offline coordinate diagram/list. No unauthorized bulk tile downloads or offline street-routing promises.
- Browser/manual/last-known location with accuracy, timestamps and freshness. Foreground local warnings account for uncertainty, incident expiry and persisted deduplication. No claimed background GPS or raw cellular tower access.
- Durable offline reports with local images/audio/video, explicit pending/error/acknowledged statuses, account isolation, backoff, multi-tab leases and server-side idempotent creation. Reconnection uses HTTP revisions as well as Socket.IO hints.
- Honest SOS confirmation/expiry, owner-only status, SMS acceptance versus delivery receipts, optional separately consented voice requests and server-side missed-check-in timers.
- Optional opt-in regional/corridor Web Push, category/severity preferences and signed inbound/status SMS webhooks. User-reviewed SMS composer/copy fallback. Real delivery requires separately verified provider credentials, country support, phone ownership/consent and devices.
- Existing auth, reporting categories, comments/votes, profiles/leaderboard, admin controls, analytics, news, AI suggestions, route navigation and revocable sharing retained. AI suggestions do not establish verification or calibrated confidence. Missing providers return unavailable data, not fabricated results.
- English/Hindi core reporting, offline settings and emergency workflows; secondary legacy screens and external server errors may remain English.

## Stack and local setup

React 18, Vite 7, Tailwind 3, Zustand, TanStack Query, Mapbox GL JS and Socket.IO; Express, Mongoose/MongoDB, Redis; optional FastAPI voice service, Twilio, Cloudinary, Gemini and Web Push.

Use Node 22.22+ and MongoDB. Redis is recommended; process-memory fallback is for development and does not provide durable/multi-instance sharing.

```bash
npm ci --prefix backend
npm ci --prefix frontend
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
npm run dev --prefix backend
npm run dev --prefix frontend
```

Edit the local environment files privately. Set MongoDB URI, a long random JWT secret and frontend/backend origins. Mapbox's public browser token enables street maps/search/routing. Without it the coordinate diagram/list remains available. Empty frontend API/socket URLs use the page origin; Vite proxies `/api` and Socket.IO during development. Vite configuration is public: never place provider secrets in `VITE_*`.

```bash
npm run build --prefix frontend
npm run preview:test --prefix frontend
```

Open **Offline & safety → Settings** and wait for shell initialization before testing offline reload. Download safety packs separately. For iOS use Safari → Share → Add to Home Screen. Installation is optional; HTTPS is required outside localhost. Production must serve the SPA and `/api`/WebSocket proxy at the configured origin; preview is a local test server, not production hosting.

## Optional delivery setup

Delivery flags default to false. Never enable them in routine automated tests.

- SMS: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, canonical `PUBLIC_BASE_URL`; `SOS_DISPATCH_ENABLED=true` only after sandbox/consent/receipt verification. Status callback: `/api/alerts/sms/status`.
- Inbound queries: verify a reply-capable number and country/provider requirements, configure signed `/api/alerts/sms/inbound`, then enable `SMS_INBOUND_ENABLED`. `VITE_SMS_QUERY_NUMBER` is the user-reviewed composer recipient, not a silent send target.
- Push: generate VAPID keys with the installed web-push CLI; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Explicit device opt-in and supported installation are required. Acceptance is not guaranteed delivery.
- Voice: configure private `CALLING_AGENT_URL`, matching `CALLING_AGENT_SECRET` and `VOICE_DISPATCH_ENABLED` on backend/service, plus service-only `BLAND_API_KEY`. Install `calling_agent/requirements.txt` in an isolated Python environment. The PWA never directly invokes this service. Voice requests need separate user consent; recordings are disabled.

No critical-incident SMS subscription/phone ownership verification flow is claimed complete. SOS is not an emergency-services dispatch system. Direct trusted-contact links open the device dialer.

## Verification

```bash
npm test --prefix frontend
npm run lint --prefix frontend
npm run build --prefix frontend
npm test --prefix backend
npm run check --prefix backend
VITE_MAPBOX_TOKEN= VITE_API_URL= VITE_SOCKET_URL= npm run build --prefix frontend
npm run test:e2e --prefix frontend
```

Backend tests download an isolated MongoDB binary to a local cache on first run; no production database is used. Browser tests run Chromium, Firefox and WebKit against an isolated loopback fixture API on port 5077 and preview on 4180. Install browsers with `cd frontend && npx playwright install --with-deps chromium firefox webkit`; `CHROMIUM_PATH` can override the local Chrome executable. Real GPS, Android/iOS installation, SMS links, push, screen locking and background behavior require manual testing. The test report distinguishes passing checks from unavailable external/hardware verification and remaining acceptance limits.

## Documentation

- [Implementation history and phase status](IMPLEMENTATION_LOG.md)
- [Architecture](docs/ARCHITECTURE.md)
- [PWA setup/deployment](docs/PWA_GUIDE.md)
- [Offline storage and synchronization](docs/OFFLINE_ARCHITECTURE.md)
- [API/schema/index changes](docs/API_CHANGES.md)
- [Actual test results](docs/TEST_REPORT.md)
- [Manual/device checklist](docs/MANUAL_TESTING_GUIDE.md)
- [Security, privacy and provider constraints](docs/SECURITY_AND_PRIVACY.md)
- [Native migration roadmap](docs/NATIVE_APP_ROADMAP.md)

Follow-up reliability: resumable 256 KiB media uploads, metadata-first reporting with explicit attachment acknowledgment, optional one-hour report-only Background Sync authorization, local manual photo covers, optional category/duplicate hints and unified same-device alert cooldowns are implemented. Browser scheduling is not guaranteed; SOS is never queued. Both dependency audit snapshots currently show zero advisories; re-run audits before release.

For an Android USB preview, use `npm run android:preview --prefix frontend -- --open` after starting the local backend. See [ANDROID_USB_TESTING.md](docs/ANDROID_USB_TESTING.md) for setup, isolated physical-device evidence and remaining manual checks. Local VAPID keys may be configured privately without enabling dispatch: keep `PUSH_DISPATCH_ENABLED=false` until a deliberate device delivery test. SMS and voice live testing are deferred by request.

Gemini uses `GEMINI_MODEL` (default `gemini-3.5-flash-lite`) in both AI services. A key/model connection check passed after updating the local key; this does not validate safety judgments. The previous Gemini 2.5 model returned unavailable for new users.


### Merged routing and assessment services

Route comparison evaluates hazards against every route segment, loads active corridor reports and compares reasonable bypass alternatives. “Lower estimated risk” describes a report-based heuristic; missing reports or a zero score do not establish safety. Directions require a configured Mapbox token and connectivity; no navigable road is invented when configuration is absent.

Text and image/location assessment outputs support review and do not establish report truth or automatically penalize an author. Image assessment fetches are restricted to the configured Cloudinary origin. For local development only, `ALLOW_DEV_OTP=true` can return an OTP when SMTP fails, and `MONGODB_LOCAL_FALLBACK_ENABLED=true` can select a local database if the configured one fails; both additionally require `NODE_ENV=development` and default to disabled.
