# Native migration roadmap

No native Android/iOS application is implemented here. Reuse `domain/safety.js`, data contracts, idempotent client report IDs, synchronization revisions, provider receipt semantics and the backend. Keep location, persistent storage, connectivity, notifications and media behind adapters; replace browser IndexedDB/Geolocation only at those boundaries.

| Approach | Reuse and tradeoffs to evaluate |
| --- | --- |
| Capacitor | Greatest React/UI reuse and a staged migration. Native plugins are required for background location, secure storage and maps; their lifecycle/permissions must be audited. |
| React Native | Reuses domain/services/backend contracts, with platform UI/maps/storage adapters and a separate rendering layer. Larger UI migration, more direct platform integration. |
| Native platform clients | Most platform control, greatest duplicate UI and maintenance cost; still reuse APIs and language-neutral domain contracts. |

Android Fused Location Provider / iOS Core Location can supply richer lifecycle and background interfaces, but do not inherently guarantee better physical GPS accuracy. Native geofences, background location and check-in updates require permission, battery-policy and privacy evaluation. Android telephony/cellular observations are permission/device/operator dependent; iOS does not expose equivalent arbitrary raw tower access. Regional OpenCellID datasets need license attribution, update/coverage evaluation and security review; offline cell estimation must retain uncertainty and freshness.

Evaluate licensed native offline vector maps, route graph storage and an offline routing engine separately. Define region download limits, corruption/eviction recovery and map-data update policies. Native push/APNs/FCM still depends on delivery infrastructure and connectivity; provider acceptance is not human receipt. SMS sending/reading requires platform/store-policy review, explicit consent and restricted permissions; an app must not silently send old emergency requests. Store contacts and precise routes in platform secure storage where suitable, and encrypt durable private queues with a recoverable key design.

Bluetooth/Wi-Fi peer communication is experimental research only. There is no PWA implementation or promise of mesh, satellite or device-to-device emergency communication. The server-side journey timer remains useful when a client closes, but must clearly label missed check-ins and stale last-shared positions.
