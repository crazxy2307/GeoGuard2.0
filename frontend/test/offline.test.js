import 'fake-indexeddb/auto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { put, get, list, clearOwner, applyPage, transaction } from '../src/services/offline/database.js';
import { enqueueReport, flushReports, retryReport } from '../src/services/offline/reportQueue.js';
import { synchronize } from '../src/services/offline/sync.js';
import { savePack, getPacks, deletePack } from '../src/services/offline/safetyPacks.js';
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { onLine: true, storage: { estimate: async () => ({ quota: 10000000, usage: 0 }) } } });
const payload = { title: 'Fallen tree', category: 'hazard', severity: 3, lat: 0, lng: 0 };
test('IndexedDB atomic pages, isolation and explicit cursor advancement', async () => {
  await applyPage('a', 'region', [{ id: 'x' }], 'old', true);
  await applyPage('a', 'region', [{ id: 'y' }], null);
  assert.equal((await get('syncMetadata', 'a', 'region')).cursor, 'old');
  await applyPage('a', 'region', [{ id: 'x', deleted: true }], 'new');
  assert.deepEqual((await get('incidents', 'a', 'region')).records, [{ id: 'y' }]);
  assert.equal(await get('incidents', 'b', 'region'), undefined);
  await assert.rejects(transaction(['incidents'], 'readwrite', tx => { tx.objectStore('incidents').put({ key: 'bad' }); throw new Error('simulated failure'); }));
});
test('reports survive failed requests, successful retries and account changes', async () => {
  const report = await enqueueReport('author', payload, [new Blob(['voice'], { type: 'audio/webm' })]);
  assert.equal((await list('pendingReports', 'author'))[0].status, 'saved_offline');
  let calls = 0;
  const options = { isCurrent: () => true, upload: async () => ({ urls: [{ url: 'https://example.invalid/upload' }] }), send: async () => { calls++; throw new Error('backend down'); } };
  await flushReports('author', options);
  const failed = await get('pendingReports', 'author', report.id);
  assert.equal(failed.status, 'failed'); assert.equal(calls, 1);
  await clearOwner('author');
  assert.equal((await list('pendingReports', 'author')).length, 1);
  assert.equal((await list('pendingReports', 'different')).length, 0);
  await retryReport('author', failed);
  await Promise.all([flushReports('author', { ...options, send: async data => { calls++; assert.equal(data.clientReportId, report.id); return { incident: { id: 'server' } }; } }), flushReports('author', options)]);
  assert.equal((await get('pendingReports', 'author', report.id)).status, 'submitted');
  assert.equal(calls, 2);
});
test('authentication pauses reports without losing data; switched account cannot flush', async () => {
  const report = await enqueueReport('auth-test', payload);
  const error = new Error('unauthorized'); error.response = { status: 401 };
  await flushReports('auth-test', { isCurrent: () => true, send: async () => { throw error; } });
  assert.equal((await get('pendingReports', 'auth-test', report.id)).status, 'requires_action');
  let called = false;
  await flushReports('auth-test', { isCurrent: () => false, send: () => { called = true; } });
  assert.equal(called, false);
});
test('sync recovers expired cursor, paginates and commits final cursor only', async () => {
  await put('syncMetadata', 'sync-test', '0.00:0.00:10', { cursor: 'expired' });
  let calls = 0;
  const result = await synchronize('sync-test', { lat: 0, lng: 0 }, 10, { isCurrent: () => true, fetchPage: async params => {
    calls++;
    if (params.cursor === 'expired') { const error = new Error(); error.response = { status: 410 }; throw error; }
    return params.pageToken ? { changes: [{ id: 'second' }], cursor: 'committed', hasMore: false } : { changes: [{ id: 'first' }], reset: true, cursor: 'committed', hasMore: true, nextPage: 'page2' };
  } });
  assert.equal(calls, 3); assert.equal(result.records.length, 2);
  assert.equal((await get('syncMetadata', 'sync-test', '0.00:0.00:10')).cursor, 'committed');
});
test('safety packs preserve timestamps/coverage, enforce quota and delete per owner', async () => {
  const pack = await savePack('pack-test', { lat: 0, lng: 0 }, [{ id: 'in', lat: 0, lng: .01 }, { id: 'out', lat: 10, lng: 10 }], { radius: 10 });
  assert.equal(pack.records.length, 1); assert.ok(pack.bytes > 0); assert.ok(pack.expiresAt > pack.createdAt);
  assert.equal((await getPacks('another')).length, 0);
  navigator.storage.estimate = async () => ({ quota: 1, usage: 1 });
  await assert.rejects(savePack('pack-test', { lat: 0, lng: 0 }, [], { radius: 10 }), /storage/);
  await deletePack('pack-test', pack.id); assert.equal((await getPacks('pack-test')).length, 0);
});
test('interrupted snapshot pages never commit partial additions; stale concurrent deltas must rebase', async () => {
  await applyPage('atomic-sync', '0.00:0.00:10', [{ id: 'original' }], 'old', true, 1);
  await assert.rejects(synchronize('atomic-sync', { lat: 0, lng: 0 }, 10, { isCurrent: () => true, fetchPage: async params => {
    if (params.pageToken) throw new Error('connection interrupted');
    return { changes: [{ id: 'partial' }], cursor: 'uncommitted', hasMore: true, nextPage: 'second', revision: 2 };
  } }));
  assert.deepEqual((await get('incidents', 'atomic-sync', '0.00:0.00:10')).records, [{ id: 'original' }]);
  await applyPage('atomic-sync', '0.00:0.00:10', [{ id: 'original', deleted: true }], 'new', false, 3, 'old');
  assert.equal(await applyPage('atomic-sync', '0.00:0.00:10', [{ id: 'original' }], 'stale', false, 2, 'old'), false);
  assert.deepEqual((await get('incidents', 'atomic-sync', '0.00:0.00:10')).records, []);
});
test('uploaded attachment receipts survive a failed incident acknowledgment', async () => {
  navigator.storage.estimate = async () => ({ quota: 10000000, usage: 0 });
  const report = await enqueueReport('attachment-retry', payload, [new Blob(['photo'], { type: 'image/jpeg' })]);
  let uploads = 0;
  await flushReports('attachment-retry', { isCurrent: () => true, upload: async () => { uploads++; return { urls: [{ url: 'https://example.invalid/uploaded.jpg' }] }; }, send: async () => { throw new Error('ack lost'); } });
  const failed = await get('pendingReports', 'attachment-retry', report.id);
  assert.equal(failed.payload.mediaUrls[0], 'https://example.invalid/uploaded.jpg');
  assert.equal((await list('pendingMedia', 'attachment-retry')).length, 0);
  await retryReport('attachment-retry', failed);
  await flushReports('attachment-retry', { isCurrent: () => true, upload: async () => { throw new Error('must reuse receipt'); }, send: async payload => { assert.equal(payload.mediaUrls.length, 1); return { incident: { id: 'ack' } }; } });
  assert.equal(uploads, 1);
});
test('route pack regions cover sampled route endpoints and refuse unbounded downloads', async () => {
  const { routeRegions, downloadRoutePack } = await import('../src/services/offline/safetyPacks.js');
  const route = { geometry: { type: 'LineString', coordinates: [[0, 0], [.05, 0], [.1, .1]] } };
  const regions = routeRegions(route, 5);
  assert.deepEqual(regions[0], { lng: 0, lat: 0 }); assert.deepEqual(regions.at(-1), { lng: .1, lat: .1 });
  const pack = await downloadRoutePack('corridor', route, 5, async region => ({ records: [{ id: JSON.stringify(region), ...region }] }));
  assert.equal(pack.regions.length, regions.length); assert.equal(pack.records.length, regions.length);
  assert.throws(() => routeRegions({ geometry: { coordinates: [[0, 0], [50, 50]] } }, 1), /regions|shorter/);
});
