# API and database changes

Existing endpoints remain available except that media upload now requires authentication and SOS no longer broadcasts private coordinates globally. Message dispatch requires explicit consent. These intentional security changes affect callers relying on the old insecure behavior.

| Endpoint | Contract |
| --- | --- |
| `GET /api/incidents/sync` | Public compact region data. `lat`, `lng`, radius 1–50 km; optional opaque `cursor` or returned `pageToken`. Returns changes (including deletion tombstones), revision, cursor, reset, hasMore and nextPage. 410 requires fresh snapshot; 422 requires smaller region. |
| `POST /api/incidents` | Existing body plus optional UUID `clientReportId`, ISO `reportedAt`, nonnegative `locationAccuracy`. Auth required. Same owner/ID/content returns existing incident; different content returns 409. Submitted time window: 72 hours old to five minutes ahead. Original time controls active/expiry dates. |
| `POST /api/media/upload` | Auth required, at most five files, 10 MB per file / 25 MB total. MIME signatures checked. Missing Cloudinary returns 503, never placeholder success. Audio supported; unreviewed content is concealed until the viewer opts in. |
| `POST /api/users/sos` | Existing coordinates supported, plus UUID `clientRequestId`, requestedAt, locationTimestamp, locationAccuracy, `emergency_contacts` (up to five international-format contacts), `consent`, optional `voiceConsent`. Two-minute request expiry; duplicate protection; per-user rate limit. Returns server record/dispatch state, not a delivery assertion. |
| `GET /api/users/sos/:id` | Authenticated owner-only status and provider receipts. |
| `GET /api/alerts/push/config` | Public VAPID key or null when unconfigured. |
| `POST/DELETE /api/alerts/push` | Authenticated subscription ownership. POST accepts subscription endpoint/keys, region, optional corridor `regions` (max 40), radius, minimum severity and categories. Provider host allowlist and bounded preferences. Fixed areas, up to 30-day subscription lifetime. |
| `POST /api/alerts/sms/status` | Twilio-signed webhook; canonical PUBLIC_BASE_URL required. Monotonic receipt status; delivered cannot regress to queued. |
| `POST /api/alerts/sms/inbound` | Twilio-signed, rate-limited, explicitly enabled public safety query. `GG CHECK lat lng ACC=metres\|UNKNOWN TS=13-digit-epoch-ms`; location within last hour, bounded coordinates/accuracy. No private account access. |
| `GET/POST /api/journeys` | Authenticated own journey/check-in list and creation. Explicit contact consent; destination/arrival (1 minute–24 hours) and optional timestamped last position. UUID deduplication. |
| `PATCH /api/journeys/:id` | Owner-only active checkin/end/cancel. Checkin extends arrival. Five-minute grace. Already-claimed notification cannot be recalled. |

New MongoDB collections: SyncSnapshot (30-minute TTL), RegionRevision (24-hour inactivity TTL), PushSubscription (30-day TTL), NotificationReceipt (deduplication + seven-day TTL), Journey (seven-day TTL). Existing Incident gains clientReportId/requestFingerprint/reportedAt/locationAccuracy and a partial unique userId/clientReportId index. SosAlert gains request ID, consent, bounded private contacts, timestamps, expiry, dispatch state, SMS receipts and separate voice acceptance state. User profiles returned publicly are whitelisted; email/lastLocation remain private.

Socket clients may send `join_area` with `{lat, lng, radius, syncHints: true}` (radius 1–50 km). The server acknowledges subscription and sends `regional_incidents_changed: {id}` only for changes inside that circle. Existing `new_incident`/`update_incident` events remain for legacy clients. A reconnect must rejoin and request HTTP synchronization; hints are not retained delivery records. Compact HTTP snapshots include public vote, confirmation and comment counts, never voter/contact identities. Deleted records still generate regional hints using their previous coordinates.

Deploy indexes with a privileged migration account before accepting queued reports/SOS. Mongoose creates them in local/test setups, but production deployments must verify index existence rather than assume background creation. Legacy rows without client IDs remain valid. Never drop collections or rebuild indexes destructively against production. Back up first and review indexes on a staging database. Database tests use a downloaded isolated MongoDB binary and temporary database only.

No calibrated AI confidence is returned by the new verification hints. Risk/traffic values may be null when evidence is absent. AI suggestions do not set isVerified or penalize authors. News returns empty/unavailable data rather than fabricated news when its provider is missing. Consumers must support these honest unavailable states.

## Follow-up: background reporting and resumable attachments

- `POST /api/report-sync/grant` requires a normal account JWT and `{consent:true}`. Returns a random report-only token, owner and one-hour expiry. Only its hash is stored server-side (`ReportSyncGrant`, TTL index). `DELETE` revokes that account's grants. These tokens cannot authenticate account reads, SOS or profile mutations.
- Reporting routes accept `Authorization: ReportSync <token>` with a UUID report ID in the body or `X-Report-Id`. Existing JWT reporting stays compatible.
- `POST /api/uploads` initializes an owner/report/file UUID tuple with name, MIME, byte count and SHA-256. Maximum 10 MB/file, five files/25 MB per report, 50 MB reserved per account/day. Returns part size (256 KiB), ID and status. Retrying identical metadata reuses the upload.
- `GET /api/uploads/:id` lists received chunk indexes; `PUT /api/uploads/:id/parts/:index` accepts exact-size `application/octet-stream` chunks. Conflicting content is rejected. Upload ownership and grant report IDs are checked on each operation.
- `POST /api/uploads/:id/complete` validates content/hash/signature, leases finalization and returns a persistent provider receipt. Deterministic Cloudinary IDs permit receipt recovery after a lost response. Expired uploads return 410; busy finalization returns 425; ambiguous provider completion returns 503 and retains recovery state.
- `PATCH /api/incidents/:id/media` accepts `{clientReportId,uploadIds}` and attaches only completed uploads owned by that report's author. Metadata-first reports include `mediaPending:true` until attachment acknowledgment. Initial create idempotency remains stable after attaching media.
- Models: `MediaUpload` (unique user/report/file), `MediaChunk` (unique upload/index and TTL), `MediaQuota` (daily/report reservation TTL), `ReportSyncGrant` (hashed token/TTL). Unfinished chunks normally expire after one day; completed upload receipts remain for 30 days. TTL deletion is asynchronous; application checks expiry directly.
- `PUSH_DISPATCH_ENABLED=false` now gates delivery independently of VAPID configuration. `MEDIA_CLEANUP_ENABLED=false` gates bounded orphan cleanup. Cleanup examines only tracked GeoGuard resumable assets older than seven days, preserves incident references and ignores other provider assets. Enable only after staging review.

Deploy and verify these additive indexes before taking real resumable traffic. No destructive migration was run against the configured database. Existing legacy multipart routes remain for compatible clients.

AI model selection is shared across assistant/verification services through `GEMINI_MODEL`. The default is `gemini-3.5-flash-lite`, verified with the updated local key. Provider availability can change; override/configure and recheck before release. No endpoint contract or incident verification authority changed.


## Browser-bound Google sign-in — 2026-12-06

`GET /api/auth/google?returnOrigin=<exact-app-origin>` accepts only `FRONTEND_URL` or a comma-separated `AUTH_RETURN_ORIGINS` entry. The state is random, hashed in MongoDB, expires in ten minutes and is bound to an HttpOnly SameSite=Lax browser cookie. The callback consumes state atomically and redirects to `/auth/callback#code=<one-time-code>` at the approved origin. A JWT is no longer placed in redirect URLs.

`POST /api/auth/oauth/exchange` with JSON `{ "code": "..." }` requires the matching completion cookie and the exact allowed browser Origin. The code expires after 60 seconds and is consumed atomically. It returns the existing `{ user, token }` response; disabled accounts are rejected. The frontend removes the fragment before exchanging. Old `?token=` links are discarded. API bearer authentication otherwise stays unchanged. API CORS uses the same explicit origin allowlist. New additive OAuthAttempt/OAuthTicket TTL indexes require ordinary startup/index provisioning; no destructive migration.

Use HTTPS in production (cookies are Secure there). Keep the app/API on the same site, or route `/api` through the app origin; this Lax-cookie flow is not verified for unrelated cross-site frontend/API hosts. The local USB preview origin is allowlisted. Live Google consent/redirect acceptance remains pending; automated checks use an isolated database and no Google network or mail dispatch.
