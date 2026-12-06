import test from 'node:test';
import assert from 'node:assert/strict';
import { activePanel, panelFlags, panelPatch } from '../src/domain/panels.js';

test('changing workspace sections closes all other panels and stops hidden location picking', () => {
  let state = { ...panelPatch(), theme: 'light', token: 'retained', navigation: { route: 'retained' } };
  for (const [name, flag] of Object.entries(panelFlags)) {
    state = { ...state, ...panelPatch(flag, flag === 'selectedIncident' ? { id: 'real-selection' } : true) };
    assert.equal(activePanel(state), name);
    assert.equal(Object.values(panelFlags).filter(key => !!state[key]).length, 1);
    assert.equal(state.pickingLocation, false);
    assert.equal(state.theme, 'light'); assert.equal(state.navigation.route, 'retained'); assert.equal(state.token, 'retained');
  }
  assert.equal(activePanel({ ...state, ...panelPatch() }), 'map');
});
