# GeoGuard Production Architecture Guide

This document explains the current GeoGuard architecture and the system-design improvements needed for production traffic, reliability, and scalability.

It is based on the current implementation in:

- `backend/server.js`
- `backend/src/app.js`
- `backend/src/config/redis.js`
- `backend/src/controllers/incidentController.js`
- `backend/src/services/aiVerification.service.js`
- `backend/src/sockets/index.js`
- `frontend/src/main.jsx`
- `frontend/src/app/App.jsx`

The goal is not to over-engineer the MVP. The goal is to understand which changes become valuable as traffic, data volume, and reliability requirements grow.

## 1. Current Architecture

```mermaid
flowchart LR
    Browser[React + Vite frontend]
    API[Express API]
    Mongo[(MongoDB)]
    Redis[(Redis cache)]
    Socket[Socket.IO]
    Gemini[Gemini / external APIs]
    Calling[Calling agent]

    Browser --> API
    Browser <--> Socket
    API --> Mongo
    API --> Redis
    API --> Socket
    API --> Gemini
    API --> Calling
```

### Current responsibilities

- The React frontend renders the map, incident feed, routing, authentication, news, AI assistant, and admin screens.
- Express exposes REST APIs for authentication, incidents, users, media, news, prediction, chat, and administration.
- MongoDB stores users, incidents, comments, SOS alerts, chat sessions, and related application data.
- Redis is currently used mainly for caching nearby incidents and cache invalidation.
- Socket.IO broadcasts new incidents, incident updates, SOS events, user counts, and danger-zone alerts.
- Gemini is used for incident verification, spam validation, safety analysis, and other AI features.
- The optional calling agent handles emergency voice escalation.

## 2. Current Incident Flow

```mermaid
sequenceDiagram
    participant User as User
    participant API as Express API
    participant DB as MongoDB
    participant Clients as Socket.IO clients
    participant AI as Gemini

    User->>API: Submit incident
    API->>API: Validate text and fields
    API->>DB: Create incident
    API->>Clients: Emit new_incident
    API-->>User: Return created incident
    API->>AI: Start background verification
    AI-->>API: Verification result
    API->>DB: Update AI fields or deactivate fake report
    API->>Clients: Emit update_incident
```

This flow is responsive, but the AI task is an in-process asynchronous operation. It is not a durable queue job.

## 3. What Is Good Already

### Clear backend boundaries

The backend separates application setup, routes, controllers, models, services, middleware, configuration, and sockets. This is a good foundation for incremental scaling.

### Fast optimistic incident creation

The incident is stored and broadcast before AI enrichment finishes. Users do not have to wait for an external AI provider before seeing a report.

### Redis cache fallback

The application can continue without Redis by using an in-memory cache. This is useful for local development and basic resilience, although the fallback is not suitable for a multi-instance production deployment.

### Real-time product model

Socket.IO is a natural fit for live incident updates, SOS notifications, danger zones, and shared location workflows.

### Feature-oriented frontend

The frontend is organized around features such as incidents, routing, map, AI, news, admin, sharing, and users. This makes future ownership and testing easier.

## 4. Main Production Risks

### 4.1 In-process background AI work

The incident controller starts AI verification after responding to the request. If the Node process crashes, restarts, or is redeployed during verification, the work can be lost.

Current limitations:

- no durable job record
- no automatic retry with backoff
- no concurrency control
- no dead-letter queue
- limited visibility into failed work
- API and AI work compete for the same process resources

### 4.2 One process owns API and realtime work

`backend/server.js` creates the HTTP server and Socket.IO server together. This is fine for one instance. With multiple instances, shared Socket.IO coordination is required.

Without a shared adapter:

- clients connected to different instances may not receive the same broadcasts
- user counts can be inconsistent
- room membership is local to each process
- danger-zone state stored in memory is not shared

### 4.3 In-memory runtime state

`backend/src/sockets/index.js` stores connected users and locations in `Map` objects. This state disappears on restart and is different on every instance.

This is acceptable for development but risky for production features such as:

- connected-user counts
- location-based danger alerts
- active socket ownership
- duplicate connection handling

### 4.4 Redis cache invalidation uses key scanning

The current cache invalidation uses Redis `KEYS` for patterns. On a large Redis dataset, `KEYS` can block Redis while scanning keys.

Production alternatives:

- use predictable versioned cache keys
- maintain sets of related keys
- use Redis `SCAN` for gradual iteration
- use short TTLs and avoid broad invalidation where possible

### 4.5 Database query growth

Nearby incident reads, recent incident feeds, filtering, and admin search will become expensive as the incident collection grows. Query patterns need indexes and regular profiling.

### 4.6 External provider dependency

Gemini, Mapbox, GNews, Cloudinary, SMTP, Twilio, and the calling agent can all fail independently. Each integration needs:

- timeout
- bounded retries
- rate-limit handling
- safe fallback behavior
- structured error logging
- provider-specific metrics

## 5. Recommended Production Target Architecture

```mermaid
flowchart TB
    User[Browser / mobile client]
    CDN[CDN and static hosting]
    LB[Load balancer / API gateway]
    API1[API instance 1]
    API2[API instance 2]
    RT[Realtime Socket.IO instances]
    Redis[(Redis cluster or managed Redis)]
    Queue[BullMQ queues]
    Worker[AI and background workers]
    Mongo[(MongoDB replica set / managed cluster)]
    Object[Object storage + CDN]
    Providers[Gemini, Mapbox, GNews, Twilio, SMTP]
    Obs[Logs, metrics, traces, alerts]

    User --> CDN
    User --> LB
    LB --> API1
    LB --> API2
    User <--> RT
    API1 <--> Redis
    API2 <--> Redis
    RT <--> Redis
    API1 --> Mongo
    API2 --> Mongo
    API1 --> Object
    API2 --> Object
    API1 --> Queue
    API2 --> Queue
    Queue --> Worker
    Worker --> Mongo
    Worker --> Providers
    Worker --> RT
    API1 --> Obs
    API2 --> Obs
    RT --> Obs
    Worker --> Obs
```

## 6. Queue-Based AI Verification

Use Redis-backed BullMQ when AI verification must be reliable and independently scalable.

### Recommended flow

1. Validate the report synchronously.
2. Store the incident with `verificationStatus: "pending"`.
3. Emit `new_incident` with the pending status.
4. Add an `incident-verification` job to BullMQ.
5. Let a worker call Gemini and process the result.
6. Update MongoDB atomically.
7. Invalidate or update relevant caches.
8. Emit `update_incident`.
9. Retry temporary failures with exponential backoff.
10. Move permanently failed jobs to a failed-job queue for inspection.

### Suggested job policy

```text
attempts: 3
backoff: exponential
initial delay: 2-5 seconds
job timeout: provider-specific, for example 30-60 seconds
remove completed jobs: keep a small history
retain failed jobs: long enough for investigation
```

### Important design rule

Do not enqueue sensitive media contents directly into Redis. Store media in object storage and put only references, incident IDs, and safe metadata in the job payload.

## 7. Split API and Worker Processes

Use separate runtime commands:

```text
npm run start:api
npm run start:worker
```

The API process should focus on:

- authentication
- validation
- REST requests
- lightweight database operations
- socket event publication

The worker should focus on:

- AI verification
- email delivery
- news refresh jobs
- prediction generation
- media processing
- notification fan-out
- cleanup tasks

This allows API instances and workers to scale independently.

## 8. Socket.IO Scaling

When running more than one backend instance:

- configure the Socket.IO Redis adapter
- use Redis-backed room coordination
- do not rely on local `Map` objects for shared state
- use sticky sessions only when required by the deployment topology
- consider a dedicated realtime service if socket traffic becomes large

Move shared data such as user locations into Redis with TTLs or a dedicated location store. A location update should expire automatically when a client disconnects or stops sending updates.

For danger-zone processing, avoid checking every user against every incident in nested loops. At higher scale:

- partition users by geographic cells
- partition incidents by geographic cells
- use geospatial queries or indexed sets
- process changes incrementally instead of rescanning everything every 30 seconds
- send one alert per incident per user with deduplication and cooldowns

## 9. MongoDB Scalability

### Indexes to review

The exact indexes should be confirmed against actual query plans, but likely candidates include:

- `location: "2dsphere"` for nearby searches
- `{ isActive: 1, createdAt: -1 }` for active feeds
- `{ category: 1, severity: 1, createdAt: -1 }` for filtered feeds
- `{ userId: 1, createdAt: -1 }` for user history
- `{ city: 1, createdAt: -1 }` for city-based queries
- `{ verificationStatus: 1, createdAt: 1 }` for worker recovery and operations

Use `explain("executionStats")` on important queries and confirm that indexes reduce scanned documents.

### Data lifecycle

Define retention policies for:

- old incident records
- location history
- chat sessions
- temporary SOS data
- audit logs
- failed processing records

Do not keep high-frequency location history forever unless there is a clear product and legal reason.

### Atomic updates

AI verification should update incident status and related trust/points changes carefully. Use transactions where multiple documents must remain consistent, or design operations to be idempotent and safely repeatable.

## 10. Redis Design

Redis should have clearly separated responsibilities:

```text
cache:*       short-lived API response cache
queue:*       BullMQ internal data
socket:*      Socket.IO adapter data
presence:*    active users and locations
rate-limit:*  request throttling
lock:*        short-lived distributed locks
```

Use TTLs for ephemeral data and avoid treating Redis as the source of truth for permanent application data.

For rate limiting and cache behavior across multiple API instances, use shared Redis rather than process-local state.

## 11. Media and CDN Architecture

Do not route large media files through the Node API when traffic grows.

Recommended flow:

1. Client requests an upload signature.
2. Backend validates the user and allowed media type.
3. Client uploads directly to Cloudinary or object storage.
4. Provider returns a media identifier and URL.
5. Backend stores metadata only.
6. CDN delivers optimized images and video.
7. Worker generates thumbnails or moderation metadata when needed.

Apply limits for:

- file size
- MIME type
- image dimensions
- video duration
- upload frequency
- malware/content scanning

## 12. API Reliability and Error Handling

Every external call should have:

- timeout
- bounded retry policy
- circuit-breaker behavior for repeated failures
- provider-specific error classification
- correlation ID
- safe client-facing error message

Use a consistent error shape, for example:

```json
{
  "error": {
    "code": "INCIDENT_VERIFICATION_UNAVAILABLE",
    "message": "The incident was received, but verification is still pending.",
    "requestId": "..."
  }
}
```

Never return raw provider errors, stack traces, or secrets to clients.

## 13. Observability

Add structured logging instead of relying only on `console.log` and `console.error`.

Every request and background job should include:

- request ID or job ID
- user ID when available
- route or job name
- duration
- outcome
- error code
- provider name when external services are involved

Track metrics such as:

- API request rate
- p50/p95/p99 latency
- error rate by endpoint
- MongoDB query latency
- Redis latency and memory
- queue depth
- job retry count
- failed jobs
- Gemini latency and failure rate
- active Socket.IO connections
- socket disconnect rate
- danger-alert processing duration

Useful tools include OpenTelemetry, Prometheus-compatible metrics, Grafana, and a centralized log platform.

## 14. Security Improvements

Production hardening should include:

- strict CORS origins per environment
- secret management through deployment secrets, not committed files
- short-lived access tokens and refresh-token rotation where appropriate
- validation and size limits on all inputs
- per-route rate limits, especially AI, auth, media, and SOS endpoints
- authorization checks on every user-owned resource
- audit logs for admin actions
- signed media URLs
- protection against abusive location updates
- dependency and container vulnerability scanning
- removal of sensitive values from logs

The `frontend/.env` file must contain only public frontend-safe values. Backend secrets such as database credentials, JWT secrets, Gemini keys, SMTP passwords, and Cloudinary secrets must never be exposed to the frontend bundle.

## 15. Deployment Model

A practical staged deployment model is:

### Stage 1: single deployment

- one API instance
- one worker process
- managed MongoDB
- managed Redis
- object storage/CDN
- centralized logs

### Stage 2: horizontally scaled API

- load balancer
- multiple stateless API instances
- Redis Socket.IO adapter
- multiple worker replicas
- MongoDB replica set
- queue monitoring

### Stage 3: high traffic

- separate realtime service
- geographic or tenant-aware event partitioning
- dedicated worker pools by job type
- MongoDB read scaling and carefully evaluated sharding
- autoscaling based on CPU, latency, active sockets, and queue depth
- multi-region strategy only after measuring the need

Do not start with microservices everywhere. Split services around scaling and failure boundaries that the product actually needs.

## 16. Recommended Implementation Roadmap

### Phase 0: measure the current system

- add request IDs
- add structured logs
- record endpoint latency
- profile MongoDB queries
- measure Socket.IO connection counts
- measure Gemini response time and failure rate
- run realistic load tests

### Phase 1: harden the existing monolith

- add MongoDB indexes
- add timeouts to external calls
- standardize error responses
- replace Redis `KEYS` invalidation
- add graceful shutdown for HTTP, Socket.IO, MongoDB, Redis, and workers
- add health and readiness endpoints
- add automated tests for incident creation and AI failure cases

### Phase 2: introduce BullMQ

- add an incident verification queue
- create a worker process
- add retry and backoff
- add idempotent job handling
- add verification status fields
- add failed-job monitoring

### Phase 3: make realtime horizontally scalable

- add the Socket.IO Redis adapter
- move presence and location state to Redis with TTLs
- add room/event partitioning
- deduplicate danger-zone alerts

### Phase 4: optimize media and data delivery

- direct-to-storage uploads
- CDN delivery
- thumbnails and transformations
- pagination and bounded response sizes
- query-plan review and cache tuning

### Phase 5: operate the platform

- dashboards and alerts
- backup and restore testing
- disaster-recovery runbook
- security scanning
- load testing in CI or staging
- documented incident-response process

## 17. What to Build Now vs Later

### Worth doing now

- consistent validation and errors
- database indexes
- external API timeouts
- structured logs
- health/readiness checks
- automated tests for critical flows
- queue design for AI work if verification failures matter

### Worth doing before real scale

- BullMQ worker architecture
- Socket.IO Redis adapter
- shared presence/location state
- object storage and CDN
- queue metrics and alerts
- horizontal API deployment

### Avoid prematurely

- splitting every feature into a microservice
- multi-region deployment
- database sharding without query and capacity evidence
- custom distributed systems where managed services are sufficient
- adding a queue to every small operation

## 18. Final Design Principle

The current architecture is a good modular monolith for an MVP. The safest production evolution is incremental:

```text
Modular monolith
    -> durable background jobs
    -> separate workers
    -> shared realtime coordination
    -> horizontally scaled API
    -> measured data and media optimization
```

The most important first architectural change is turning AI verification from an in-process background function into a durable queue job processed by an independent worker. The most important scaling change after that is making Socket.IO and runtime state shared across multiple backend instances.
