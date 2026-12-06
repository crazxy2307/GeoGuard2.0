# Change inventory — finalized 2026-12-06

Paths include both implementation passes. Baseline-only edits/deletions are preserved separately; a modified path can include earlier user work as noted in the log. No commit/reset was performed.

## New files

- `.github/workflows/verify.yml`
- `IMPLEMENTATION_LOG.md`
- `backend/src/controllers/syncController.js`
- `backend/src/domain/media.js`
- `backend/src/domain/safety.js`
- `backend/src/middleware/reportSync.js`
- `backend/src/models/journey.js`
- `backend/src/models/mediaUpload.js`
- `backend/src/models/notificationReceipt.js`
- `backend/src/models/pushSubscription.js`
- `backend/src/models/regionRevision.js`
- `backend/src/models/reportSyncGrant.js`
- `backend/src/models/syncSnapshot.js`
- `backend/src/routes/alerts.js`
- `backend/src/routes/journeys.js`
- `backend/src/routes/reportSync.js`
- `backend/src/routes/uploads.js`
- `backend/src/services/emergencyDispatch.js`
- `backend/src/services/geminiModel.js`
- `backend/src/services/journeyTimer.js`
- `backend/src/services/mediaCleanup.js`
- `backend/src/services/pushDelivery.js`
- `backend/src/services/smsProvider.js`
- `backend/src/services/voiceProvider.js`
- `backend/src/sockets/incidentEvents.js`
- `backend/test/email.test.js`
- `backend/test/gemini.test.js`
- `backend/test/integration.test.js`
- `backend/test/safety.test.js`
- `backend/test/socket.test.js`
- `calling_agent/.env.example`
- `docs/ANDROID_USB_TESTING.md`
- `docs/API_CHANGES.md`
- `docs/ARCHITECTURE.md`
- `docs/CHANGE_INVENTORY.md`
- `docs/DATABASE_INDEX_CHECK.json`
- `docs/DEPENDENCY_AUDIT.json`
- `docs/MANUAL_TESTING_GUIDE.md`
- `docs/MOBILE_DESIGN.md`
- `docs/NATIVE_APP_ROADMAP.md`
- `docs/OFFLINE_ARCHITECTURE.md`
- `docs/PERFORMANCE.json`
- `docs/PROVIDER_CHECKS.json`
- `docs/PWA_GUIDE.md`
- `docs/SECURITY_AND_PRIVACY.md`
- `docs/TEST_REPORT.md`
- `docs/VISUAL_REVIEW.md`
- `docs/android-evidence/checks.json`
- `docs/android-evidence/emergency-confirmation.png`
- `docs/android-evidence/hindi-settings.png`
- `docs/android-evidence/map.png`
- `docs/android-evidence/normal-map-check.json`
- `docs/android-evidence/offline-report.png`
- `docs/android-evidence/submitted-report.png`
- `frontend/build/pwa.js`
- `frontend/eslint.config.js`
- `frontend/playwright.config.js`
- `frontend/public/icons/apple-touch-icon.png`
- `frontend/public/icons/icon-192.png`
- `frontend/public/icons/icon-512.png`
- `frontend/public/icons/maskable-512.png`
- `frontend/public/manifest.webmanifest`
- `frontend/scripts/android-preview.mjs`
- `frontend/scripts/check-android-offline.mjs`
- `frontend/scripts/check-android.mjs`
- `frontend/scripts/measure-performance.mjs`
- `frontend/src/components/map/OfflineMapView.jsx`
- `frontend/src/components/mobile/MobileNavigation.jsx`
- `frontend/src/components/mobile/NearbySheet.jsx`
- `frontend/src/components/safety/ConnectionStatus.jsx`
- `frontend/src/components/safety/EmergencyDialog.jsx`
- `frontend/src/components/safety/JourneyCheckIn.jsx`
- `frontend/src/components/safety/LocalMediaInput.jsx`
- `frontend/src/components/safety/PhotoRedaction.jsx`
- `frontend/src/components/safety/SafetyRuntime.jsx`
- `frontend/src/components/safety/SafetyTools.jsx`
- `frontend/src/domain/hindiMessages.js`
- `frontend/src/domain/messages.js`
- `frontend/src/domain/reportSuggestions.js`
- `frontend/src/domain/safety.js`
- `frontend/src/hooks/useDialogFocus.js`
- `frontend/src/services/location/browserLocation.js`
- `frontend/src/services/network.js`
- `frontend/src/services/offline/alertReceipts.js`
- `frontend/src/services/offline/backgroundReports.js`
- `frontend/src/services/offline/backgroundWorker.js`
- `frontend/src/services/offline/database.js`
- `frontend/src/services/offline/identity.js`
- `frontend/src/services/offline/media.js`
- `frontend/src/services/offline/reportQueue.js`
- `frontend/src/services/offline/reportTransport.js`
- `frontend/src/services/offline/safetyPacks.js`
- `frontend/src/services/offline/sessionPrivacy.js`
- `frontend/src/services/offline/sync.js`
- `frontend/src/services/push.js`
- `frontend/src/services/pwa.js`
- `frontend/src/services/translations.js`
- `frontend/src/store/useSafetyStore.js`
- `frontend/src/styles/mobile.css`
- `frontend/test/background.test.js`
- `frontend/test/e2e/fixture-server.mjs`
- `frontend/test/e2e/pwa.spec.js`
- `frontend/test/offline.test.js`
- `frontend/test/pwa.test.js`
- `frontend/test/safety.test.js`
- `frontend/test/translations.test.js`

## Modified tracked files

- `.gitignore`
- `README.md`
- `backend/.env.example`
- `backend/package-lock.json`
- `backend/package.json`
- `backend/server.js`
- `backend/src/app.js`
- `backend/src/config/redis.js`
- `backend/src/controllers/adminController.js`
- `backend/src/controllers/authController.js`
- `backend/src/controllers/incidentController.js`
- `backend/src/controllers/mediaController.js`
- `backend/src/controllers/newsController.js`
- `backend/src/controllers/userController.js`
- `backend/src/models/incident.js`
- `backend/src/models/sosAlert.js`
- `backend/src/routes/incidents.js`
- `backend/src/routes/media.js`
- `backend/src/routes/users.js`
- `backend/src/send_sms/sms.js`
- `backend/src/services/aiVerification.service.js`
- `backend/src/services/cloudinary.service.js`
- `backend/src/services/dataFusion.service.js`
- `backend/src/services/email.service.js`
- `backend/src/services/gemini.service.js`
- `backend/src/services/prediction.service.js`
- `backend/src/sockets/index.js`
- `calling_agent/caller.py`
- `calling_agent/main.py`
- `frontend/.env.example`
- `frontend/index.html`
- `frontend/package-lock.json`
- `frontend/package.json`
- `frontend/src/app/App.jsx`
- `frontend/src/components/3d/FloatingOrbs.jsx`
- `frontend/src/components/3d/GeoGlobe.jsx`
- `frontend/src/components/3d/ParticleField.jsx`
- `frontend/src/components/map/MapControls.jsx`
- `frontend/src/components/map/MapView.jsx`
- `frontend/src/components/overlays/BottomBar.jsx`
- `frontend/src/components/overlays/IncidentDetailPanel.jsx`
- `frontend/src/components/overlays/NavigationHUD.jsx`
- `frontend/src/components/overlays/NotificationToast.jsx`
- `frontend/src/components/overlays/TopBar.jsx`
- `frontend/src/components/ui/Toast.jsx`
- `frontend/src/features/ai/AiAssistant.jsx`
- `frontend/src/features/analytics/AnalyticsPanel.jsx`
- `frontend/src/features/auth/AuthModal.jsx`
- `frontend/src/features/auth/LandingPage.jsx`
- `frontend/src/features/incidents/ReportPanel.jsx`
- `frontend/src/features/map/FilterPanel.jsx`
- `frontend/src/features/map/MapDashboard.jsx`
- `frontend/src/features/routing/RoutingPanel.jsx`
- `frontend/src/features/share/ShareLocationView.jsx`
- `frontend/src/features/user/ProfilePanel.jsx`
- `frontend/src/features/user/SettingsPanel.jsx`
- `frontend/src/features/user/UserMenu.jsx`
- `frontend/src/hooks/useGeolocation.js`
- `frontend/src/hooks/useIncidentComments.js`
- `frontend/src/hooks/useIncidents.js`
- `frontend/src/hooks/useSocket.js`
- `frontend/src/main.jsx`
- `frontend/src/services/api.js`
- `frontend/src/services/socket.js`
- `frontend/src/store/useAppStore.js`
- `frontend/src/styles/globals.css`
- `frontend/vite.config.js`

## Preserved baseline changes

Baseline-only edits: `flowchart.html`, `backend/src/middleware/rateLimiter.js`, `backend/src/routes/news.js`; pre-existing dirty `calling_agent/__pycache__/main.cpython-312.pyc` (bytecode may be regenerated by syntax checks). Existing `.taste-skill/` and `PRODUCTION_ARCHITECTURE.md` were not reset. Design runs added only their own evidence/direction files beneath `.taste-skill/`.

The pre-existing deletions remain untouched:
- `backend/test_backend.js`
- `backend/test_email.js`
- `backend/test_fetch.js`
- `backend/test_gnews.js`
- `backend/test_nom.js`
- `backend/test_nom_2.js`
- `backend/test_useNews.js`
- `file.txt`
- `test_gnews.js`


## Generated local evidence

Own design review artifacts were added under `.taste-skill/geoguard-followup/` and `.taste-skill/geoguard-followup-final/`; pre-existing design files remain. `frontend/dist`, ignored `frontend/dist-phone`, browser downloads, `/tmp` logs and private `.env` files are runtime/verification artifacts, not new tracked application sources. The initial new `.eslintrc.cjs` was replaced by `eslint.config.js`.

API/model/storage purpose and acceptance boundaries are in IMPLEMENTATION_LOG.md, API_CHANGES.md and TEST_REPORT.md.


## 2026-12-06 — appearance and browser-bound OAuth

New: `frontend/src/domain/mapStyle.js`, `frontend/test/theme.test.js`, `frontend/scripts/check-themes.mjs`, `frontend/scripts/check-android-theme.mjs`, `docs/theme-evidence/*`, `backend/src/models/oauthFlow.js`, `backend/src/services/oauthFlow.js`, `backend/test/oauth.test.js`.

Changed: semantic text/border/translucent-fill classes across existing frontend components/features; `frontend/src/styles/{globals,mobile}.css`, `frontend/tailwind.config.js`, `frontend/index.html`, app/store, live/offline/shared maps, SettingsPanel, SafetyTools, Hindi catalog, BottomBar, IncidentFeed and E2E cases. Existing brand/type/layout and all underlying workflows are retained. Theme is a device preference using the existing persisted store. Daylight contrast now adds a stronger outline within the chosen mode. Native map controls and attribution also follow appearance; satellite imagery is unchanged.

OAuth changes touch backend Passport/auth controller/auth routes/app CORS, frontend AuthModal/App/API transport and environment example. Private local configuration adds only the USB app return origin; secrets stay untracked. The new state/ticket collections use additive TTL indexes. Backend preview restarted with all dispatch/cleanup flags disabled. README, testing/manual/API/security/visual documentation and implementation log were updated. Existing dirty user files/deletions remain preserved; no commit or deployment.


## 2026-12-06 — sliding workspace navigation

New: `frontend/src/components/ui/AppDrawer.jsx`, `frontend/src/domain/panels.js`, `frontend/src/styles/drawers.css`, `frontend/test/panels.test.js`, `frontend/scripts/preview-drawers.mjs`, `frontend/scripts/check-android-navigation.mjs`, and `docs/navigation-evidence/*`. Local screenshots/inspector reports are under `.taste-skill/drawer-*`.

Changed: panel state in `useAppStore`, MapDashboard, MobileNavigation, NearbySheet, TopBar, BottomBar; outer frames in RoutingPanel, ReportPanel, SettingsPanel, UserMenu, SafetyTools, FilterPanel, NewsPanel, AiAssistant, AnalyticsPanel, ProfilePanel, LeaderboardModal, AdminPanel, IncidentDetailPanel and LocationSharePanel. AuthModal uses a body portal and retains modal focus behavior. LocalMediaInput releases processing state during cleanup. Main imports the shared drawer stylesheet; Tailwind explicitly supports existing fractional opacity values; unsupported `bg-surface/98` surfaces are now solid. Settings toggles have larger touch targets and its icons are simpler. Hindi navigation names and E2E coverage were extended.

Documentation changed: README, MOBILE_DESIGN, MANUAL_TESTING_GUIDE, TEST_REPORT, VISUAL_REVIEW, this inventory and IMPLEMENTATION_LOG. No API, database schema, credential, provider flag or package/dependency changes were made for this navigation correction. Existing dirty source/deletions were preserved. No commit or deployment was performed.


## Repository merge — 2026-12-06

Merged incoming main at `7ab5bdc` from the user's `crazxy2307/GeoGuard2.0` repository without rewriting remote history. Preserved incoming route controller/routes, server/client safe-routing utilities, text/image assessment services and EXIF utility; reconciled shared files with local PWA/privacy/navigation behavior. Added `backend/src/services/aiTimeout.js`, `backend/test/merge.test.js`, and `frontend/test/routing.test.js`, extended isolated backend integration checks, and documented explicit development-only fallback flags in the environment example. Removed incoming numbered comment filler; `.taste-skill` and arbitrary private `.env.*` variants are now ignored while `.env.example` stays tracked. Modified local bytecode remains outside the commits.
