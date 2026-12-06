# Android USB testing

Use USB debugging and Chrome. Tethering alone does not authorize ADB. On Ubuntu install `adb android-sdk-platform-tools-common`, reload udev rules, reconnect the cable and accept the separate computer fingerprint popup while the phone is unlocked. See [Android hardware setup](https://developer.android.com/studio/run/device). If no popup appears, revoke USB debugging authorizations (clears the trusted-computer list), toggle debugging, reconnect and select File transfer.

`adb devices` must show one `device`, rather than `unauthorized` or `no permissions`. Do not publish device serial numbers or debugging keys.

## Local app with your configured backend

Start `npm start --prefix backend` on port 5000 after reviewing provider flags. Keep `SOS_DISPATCH_ENABLED`, `VOICE_DISPATCH_ENABLED`, `SMS_INBOUND_ENABLED`, `PUSH_DISPATCH_ENABLED` and `MEDIA_CLEANUP_ENABLED` false during these checks. In another terminal:

```bash
npm run android:preview --prefix frontend -- --open
```

This builds a production PWA with same-origin API/socket URLs, forwards the phone's localhost:4173 to the computer and opens the URL if requested. Existing public Mapbox configuration is retained; no server credentials enter the bundle. The preview proxies to the local backend. An existing process on 4173 must be stopped first. Use `ADB_PATH` if ADB is outside PATH. OAuth provider callback/origin setup is separate. Do not submit synthetic incidents into your actual database.

The phone uses a loopback secure context, which permits service-worker testing. A USB loopback preview is not a public HTTPS deployment or a replacement for deployment-origin acceptance. Installation, notification permission and microphone prompts require user interaction.

## Isolated physical-device regression

The 2026-12-05 run used Android 14 (RMX3392), Chrome 157.0.8103.78 and a 360×705 CSS-pixel viewport at DPR 3. The synthetic API was bound to computer loopback port 5078, preview on 4175, and Chrome DevTools forwarding on 9223. This preview is distinct from the live-database app. No native test APK was installed. Precise device coordinates were not captured in evidence.

Reproduce after building with empty VITE API/socket/Mapbox variables:

```bash
GEOGUARD_FIXTURE_PORT=5078 node frontend/test/e2e/fixture-server.mjs
# Separate terminal:
GEOGUARD_PROXY_TARGET=http://127.0.0.1:5078 npm run preview --prefix frontend -- --host 127.0.0.1 --port 4175 --strictPort
adb reverse tcp:4175 tcp:4175
adb forward tcp:9223 localabstract:chrome_devtools_remote
adb shell am start -a android.intent.action.VIEW -d 'http://localhost:4175/?view=map' com.android.chrome
node frontend/scripts/check-android.mjs
node frontend/scripts/check-android-offline.mjs
```

The scripts select only the dedicated localhost:4175 tab. They seed an explicitly synthetic author there, exercise confirmation without dispatch, switch Hindi/manual fallback, then temporarily remove the dedicated USB reverse port to check cached reload, durable report saving and recovery. They restore that port in `finally`. Results and screenshots are in [android-evidence/checks.json](android-evidence/checks.json). This does not test emergency delivery or carrier behavior.

After finishing, remove only the test forwards with `adb reverse --remove tcp:4175` and `adb forward --remove tcp:9223`. Close the test tab. Keep debugging enabled only as long as you need it.

## Still observe personally

- Install from Chrome's menu and launch from the Home Screen; check keyboard, rotation and display cutouts.
- Allow/deny location and microphone; observe outdoor location freshness/accuracy, then lock/unlock and resume. The browser cannot guarantee closed-app tracking.
- Check camera/audio files, photo privacy edits and browser permission recovery.
- Test app updates with two tabs and pending work, and browser storage/eviction behavior with staging data.
- Web Push requires deliberate opt-in, configured server dispatch and a verified subscription on this phone. A subscription alone is not evidence of delivery.
- SMS/voice live testing remains deferred by request.

Final normal-preview checks are in [normal-map-check.json](android-evidence/normal-map-check.json): real Mapbox streets and required attribution visible, no horizontal overflow. The initial GPS request timed out; a later browser location fix became available without logging precise coordinates. This does not replace outdoor/accuracy testing.
