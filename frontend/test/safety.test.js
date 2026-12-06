import test from 'node:test';
import assert from 'node:assert/strict';
import { distanceM, bearing, freshness, geofence, incidentActive, classifyConnection, retryDelay, mergeChanges, reconcileSelection } from '../src/domain/safety.js';
const now = 1800000000000;
const location = { lat: 0, lng: 0, accuracy: 20, timestamp: now };
const incident = { id: 'a', lat: 0, lng: .008, severity: 4, activeUntil: new Date(now + 60000).toISOString(), isVerified: false };
test('Haversine accepts zero coordinates, symmetry, antipodes and invalid fixes', () => {
  assert.equal(distanceM(location, location), 0);
  assert.ok(Math.abs(distanceM(location, { lat: 0, lng: 1 }) - 111195) < 2);
  assert.equal(distanceM(location, { lat: 1, lng: 0 }), distanceM({ lat: 1, lng: 0 }, location));
  assert.ok(Number.isFinite(distanceM(location, { lat: 0, lng: 180 })));
  assert.equal(distanceM(location, { lat: 200, lng: 0 }), Infinity);
  assert.equal(Math.round(bearing(location, { lat: 0, lng: 1 })), 90);
});
test('freshness rejects stale, invalid and future fixes', () => {
  assert.equal(freshness(now, now), 'fresh'); assert.equal(freshness(now - 120001, now), 'stale');
  assert.equal(freshness('bad', now), 'unknown'); assert.equal(freshness(now + 60000, now), 'unknown');
});
test('geofence uses uncertainty, inclusive boundary and active expiry', () => {
  assert.equal(geofence(incident, location, now), null);
  assert.equal(geofence(incident, { ...location, accuracy: 100 }, now)?.uncertain, true);
  const onBoundary = { ...incident, lng: 800 / 6371000 * 180 / Math.PI };
  assert.ok(geofence(onBoundary, { ...location, accuracy: .01 }, now));
  assert.equal(geofence(incident, { ...location, accuracy: 1000, timestamp: now - 120001 }, now), null);
  assert.equal(geofence({ ...incident, isActive: false }, { ...location, accuracy: 1000 }, now), null);
  assert.equal(incidentActive({ ...incident, activeUntil: new Date(now).toISOString() }, now), false);
  assert.equal(incidentActive({ ...incident, activeUntil: undefined }, now), false);
});
test('connection detects outage vs offline and intermittent/slow requests', () => {
  assert.equal(classifyConnection([], false), 'offline');
  assert.equal(classifyConnection([{ ok: false }, { ok: false }]), 'unreachable');
  assert.equal(classifyConnection([{ ok: false }, { ok: true, ms: 20 }, { ok: false }]), 'intermittent');
  assert.equal(classifyConnection([{ ok: true, ms: 3000 }]), 'weak');
  assert.equal(classifyConnection([{ ok: true, ms: 30 }]), 'strong');
});
test('retry stays bounded and delta tombstones remove stale data', () => {
  assert.equal(retryDelay(0, () => .5), 1000); assert.ok(retryDelay(100, () => 1) <= 360000);
  assert.deepEqual(mergeChanges([{ id: 'a' }], [{ id: 'a', deleted: true }, { id: 'b', severity: 4 }]), [{ id: 'b', severity: 4 }]);
});
test('reconciliation updates selected metadata without dropping full details and closes deleted reports', () => {
  const selected = { _id: 'a', description: 'Full details', mediaMeta: [{ url: 'local-test' }], upvotes: 1 };
  const updated = reconcileSelection(selected, [{ id: 'a', upvotes: 3, confirmCount: 2 }], true);
  assert.equal(updated.upvotes, 3); assert.equal(updated.confirmCount, 2);
  assert.equal(updated.description, selected.description); assert.deepEqual(updated.mediaMeta, selected.mediaMeta);
  assert.equal(reconcileSelection(selected, [], false), selected);
  assert.equal(reconcileSelection(selected, [], true), null);
});
