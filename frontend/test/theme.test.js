import test from 'node:test';
import assert from 'node:assert/strict';
import { mapStyleFor, savedRouteStyle, restoreRouteStyle } from '../src/domain/mapStyle.js';
test('street map follows appearance while satellite retains imagery and offline background follows theme', () => {
  assert.match(mapStyleFor({ theme: 'light', token: 'public-token' }), /light-v11$/);
  assert.match(mapStyleFor({ theme: 'dark', token: 'public-token' }), /dark-v11$/);
  assert.equal(mapStyleFor({ theme: 'light', satellite: true, token: 'public-token' }), mapStyleFor({ theme: 'dark', satellite: true, token: 'public-token' }));
  assert.equal(mapStyleFor({ theme: 'light' }).layers[0].paint['background-color'], '#F0F4F8');
  assert.equal(mapStyleFor({ theme: 'dark', token: 'pk.demo' }).layers[0].paint['background-color'], '#0B0F1A');
});
test('base style replacement restores actual route data and layers without copying provider layers or duplicates', () => {
  const route = { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [[1, 2], [2, 3]] } } };
  const saved = savedRouteStyle({ sources: { 'route-safe-src': route, composite: { type: 'vector' }, 'heatmap-data': { type: 'geojson' } }, layers: [{ id: 'road', source: 'composite' }, { id: 'route-safe', source: 'route-safe-src' }] });
  assert.deepEqual(Object.keys(saved.sources), ['route-safe-src']);
  const sources = {}, layers = {};
  const map = { getSource: id => sources[id], addSource: (id, value) => { assert.ok(!sources[id]); sources[id] = value; }, getLayer: id => layers[id], addLayer: value => { assert.ok(!layers[value.id]); layers[value.id] = value; } };
  restoreRouteStyle(map, saved); restoreRouteStyle(map, saved);
  assert.deepEqual(sources['route-safe-src'].data, route.data);
  assert.deepEqual(Object.keys(layers), ['route-safe']);
});
