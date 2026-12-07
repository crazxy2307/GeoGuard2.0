import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// Precache only emitted immutable application assets. Never cache APIs or map tiles.
export default function pwa() {
  let root = process.cwd();
  const publicAssets = ['/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/maskable-192.png', '/icons/maskable-512.png', '/icons/apple-touch-icon.png'];
  return {
    configResolved(config) { root = config.root; },
    name: 'geoguard-shell',
    // The service worker and its precache list only exist for production builds.
    apply: 'build',
    enforce: 'post',
    buildStart() { this.emitFile({ type: 'chunk', id: path.join(root, 'src/services/offline/backgroundWorker.js'), fileName: 'background-reports.js', preserveSignature: 'strict' }); },
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter(p => /\.(js|css|html|woff2|png|svg)$/.test(p));
      const version = createHash('sha256').update(assets.map(p => p + (bundle[p].code || bundle[p].source)).join('') + publicAssets.map(asset => { const file = path.join(root, 'public', asset); return existsSync(file) ? readFileSync(file).toString('base64') : ''; }).join('')).digest('hex').slice(0, 16);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: `
import { synchronizeBackgroundReports, displayPush } from '/background-reports.js';
const CACHE = 'geoguard-shell-${version}';
const FILES = ${JSON.stringify([...new Set(['/', '/index.html', ...publicAssets, ...assets.map(p => '/' + p)])])};
self.addEventListener('install', event => event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES))));
self.addEventListener('activate', event => event.waitUntil((async () => {
  // Retain older shells until all old clients close; never interrupt another tab's journey.
  await self.clients.claim();
  const windows = await self.clients.matchAll({ type: 'window' });
  if (windows.length <= 1) for (const name of await caches.keys()) if (name.startsWith('geoguard-shell-') && name !== CACHE) await caches.delete(name);
})()));
self.addEventListener('message', event => {
  if (event.data?.type === 'ACTIVATE_WHEN_READY') event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (windows.length <= 1) await self.skipWaiting();
    else event.source?.postMessage({ type: 'UPDATE_BLOCKED_TABS' });
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io')) return;
  if (event.request.mode === 'navigate') {
    event.respondWith(fetch(event.request).catch(async () => (await caches.match('/index.html', { cacheName: CACHE })) || new Response('GeoGuard is not initialized for offline use. Reconnect and open it once.', { status: 503, headers: { 'Content-Type': 'text/plain' } })));
  } else if (FILES.includes(url.pathname) && !url.search) {
    // These exact build assets have one representation. Android module requests add Origin,
    // while precache requests do not; Vary: Origin must not defeat offline lookup.
    event.respondWith(caches.match(url.pathname, { cacheName: CACHE, ignoreVary: true }).then(hit => hit || fetch(event.request)));
  }
});
self.addEventListener('push', event => event.waitUntil((async () => {
  let data; try { data = event.data?.json(); } catch { return; }
  if (!data?.id || !Number.isFinite(Date.parse(data.expiresAt)) || Date.parse(data.expiresAt) <= Date.now()) return;
  await displayPush(data, () => self.registration.showNotification('GeoGuard safety update', {
    body: 'A reported incident affects a subscribed area. Open GeoGuard to review freshness and details.',
    icon: '/icons/icon-192.png', tag: 'incident:' + data.id, renotify: false,
    data: { url: '/' },
  }));
})()));
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window' });
    if (windows.length) { await windows[0].focus(); windows[0].postMessage({ type: 'SYNC_NOW' }); }
    else await self.clients.openWindow('/');
  })());
});
self.addEventListener('sync', event => { if (event.tag === 'geoguard-reports') event.waitUntil(synchronizeBackgroundReports()); });
` });
    },
  };
}
