import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreRouteSafety, selectFastestAndSafest, fetchMapboxDirectionsClient } from '../src/utils/safeRouting.js';
const route = (coordinates, duration = 600) => ({ geometry: { type: 'LineString', coordinates }, duration, distance: 10000 });
test('routing counts hazards between sampled vertices and prefers a reasonable bypass', () => {
  const hazards = [{ id: 'tree', lng: .037, lat: 0, severity: 5, category: 'hazard', title: 'Fallen tree', createdAt: new Date().toISOString() }];
  const fast = scoreRouteSafety(route([[0, 0], [.1, 0]]), hazards);
  const bypass = scoreRouteSafety(route([[0, 0], [.03, .02], [.07, .02], [.1, 0]], 780), hazards);
  assert.equal(fast.hazardCount, 1); assert.equal(bypass.hazardCount, 0);
  const result = selectFastestAndSafest([fast, bypass]);
  assert.equal(result.fast.duration, 600); assert.equal(result.safe.duration, 780);
  assert.equal(result.summary.avoidedHazardsCount, 1);
});
test('routing excludes excessively long detours when ranking alternatives', () => {
  const result = selectFastestAndSafest([{ duration: 600, distance: 10000, risk: 40, hazardCount: 1 }, { duration: 7200, distance: 100000, risk: 0, hazardCount: 0, isDetour: true }]);
  assert.equal(result.safe.duration, 600);
});
test('missing directions configuration rejects instead of inventing a navigable road', async () => {
  await assert.rejects(fetchMapboxDirectionsClient([[0,0],[1,1]], 'driving', ''), /configured Mapbox token/);
});
