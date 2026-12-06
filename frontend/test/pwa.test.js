import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import pwa from '../build/pwa.js';
function serviceWorker({ clients = 1, vary = false } = {}) {
  let source;
  pwa().generateBundle.call({ emitFile: asset => { source = asset.source; } }, {}, { 'index.html': { source: '<html>GeoGuard</html>' }, 'assets/app.js': { code: 'app' }, 'assets/app.js.map': { source: 'debug' } });
  const handlers = {}, responses = new Map(), notifications = [], state = { skipped: false, messages: [], deleted: [] };
  const context = {
    URL, Date, Response, Number,
    fetch: async () => { throw new Error('offline'); },
    caches: { open: async () => ({ addAll: async files => { files.forEach(file => responses.set(file, new Response('shell'))); } }), match: async (url, options) => vary && typeof url !== 'string' && !options?.ignoreVary ? undefined : responses.get(typeof url === 'string' ? url : new URL(url.url).pathname), keys: async () => ['geoguard-shell-old'], delete: async name => state.deleted.push(name) },
    self: { location: { origin: 'https://geoguard.test' }, addEventListener: (event, handler) => { handlers[event] = handler; }, skipWaiting: async () => { state.skipped = true; }, clients: { claim: async () => {}, matchAll: async () => Array.from({ length: clients }, () => ({})) }, registration: { showNotification: async (...args) => notifications.push(args) } },
  };
  vm.runInNewContext(source.replace(/^import .*;\n/m, ''), { ...context, synchronizeBackgroundReports: async () => {}, displayPush: async (data, show) => show() });
  const event = async (name, details = {}) => { let promise; handlers[name]({ ...details, waitUntil: value => { promise = value; } }); await promise; };
  return { source, handlers, responses, state, notifications, event };
}
test('shell precaches navigation and local assets, excluding APIs and source maps', async () => {
  const worker = serviceWorker(); await worker.event('install');
  assert.ok(worker.responses.has('/index.html')); assert.ok(worker.responses.has('/assets/app.js')); assert.ok(!worker.responses.has('/assets/app.js.map'));
  let response; worker.handlers.fetch({ request: { url: 'https://geoguard.test/?view=map', method: 'GET', mode: 'navigate' }, respondWith: value => { response = value; } });
  assert.equal(await (await response).text(), 'shell');
  let handled = false; worker.handlers.fetch({ request: { url: 'https://geoguard.test/api/users/me', method: 'GET' }, respondWith: () => { handled = true; } }); assert.equal(handled, false);
});
test('service worker updates do not interrupt another open tab', async () => {
  const worker = serviceWorker({ clients: 2 });
  await worker.event('activate'); assert.equal(worker.state.deleted.length, 0);
  await worker.event('message', { data: { type: 'ACTIVATE_WHEN_READY' }, source: { postMessage: message => worker.state.messages.push(message) } });
  assert.equal(worker.state.skipped, false); assert.equal(worker.state.messages[0].type, 'UPDATE_BLOCKED_TABS');
  const single = serviceWorker(); await single.event('message', { data: { type: 'ACTIVATE_WHEN_READY' } }); assert.equal(single.state.skipped, true);
});
test('push rejects malformed/expired timestamps and never renders supplied private locations', async () => {
  const worker = serviceWorker();
  for (const expiresAt of ['not-a-date', new Date(Date.now() - 1).toISOString()]) await worker.event('push', { data: { json: () => ({ id: 'a', expiresAt }) } });
  assert.equal(worker.notifications.length, 0);
  await worker.event('push', { data: { json: () => ({ id: 'a', expiresAt: new Date(Date.now() + 60000).toISOString(), body: 'private precise location' }) } });
  assert.equal(worker.notifications.length, 1); assert.ok(!JSON.stringify(worker.notifications).includes('private precise location'));
});

test('immutable offline assets remain available when module request headers vary from precache', async () => {
  const worker=serviceWorker({vary:true});await worker.event('install');let response;
  worker.handlers.fetch({request:{url:'https://geoguard.test/assets/app.js',method:'GET',mode:'cors',headers:new Headers({Origin:'https://geoguard.test'})},respondWith:value=>{response=value;}});
  assert.equal(await(await response).text(),'shell');
});
