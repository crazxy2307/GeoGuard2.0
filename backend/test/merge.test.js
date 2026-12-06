const test = require('node:test');
const assert = require('node:assert/strict');
const { verifyIncidentText } = require('../src/services/textVerification.service');
const { verifyIncidentImage } = require('../src/services/imageVerification.service');
const { verifyIncident } = require('../src/services/aiVerification.service');
const { scoreRouteSafety, selectFastestAndSafest } = require('../src/services/safeRouting.service');

test('merged server routing scores intermediate hazards and selects the lower-risk bypass', () => {
  const hazards = [{ _id: 'tree', location: { coordinates: [.037, 0] }, severity: 5, category: 'hazard', title: 'Fallen tree', createdAt: new Date() }];
  const route = (coordinates, duration) => ({ geometry: { type: 'LineString', coordinates }, duration, distance: 10000 });
  const direct = scoreRouteSafety(route([[0, 0], [.1, 0]], 600), hazards);
  const bypass = scoreRouteSafety(route([[0, 0], [.03, .02], [.07, .02], [.1, 0]], 780), hazards);
  assert.equal(direct.hazardCount, 1); assert.equal(bypass.hazardCount, 0);
  assert.equal(selectFastestAndSafest([direct, bypass]).safe.duration, 780);
});

test('text classifier keeps incoming scoring while preserving unassessed local-language reports', async () => {
  const aiEvaluator = async () => null;
  const report = await verifyIncidentText({ category: 'hazard', title: 'Fallen tree blocking road', description: 'A tree is blocking the road near the school.', aiEvaluator });
  assert.equal(report.is_spam, false);
  const hindi = await verifyIncidentText({ category: 'hazard', title: 'सड़क पर पेड़ गिर गया है', aiEvaluator });
  assert.equal(hindi.is_spam, false); assert.equal(hindi.source, 'locale_unassessed');
});

test('media assessment rejects private-host fetches and never establishes truth on failure', async () => {
  const originalFetch = global.fetch; let fetched = false;
  global.fetch = async () => { fetched = true; throw new Error('must not fetch'); };
  try {
    const image = await verifyIncidentImage({ mediaUrls: ['http://127.0.0.1/private'], visionEvaluator: async () => { throw new Error('must not evaluate'); } });
    assert.equal(fetched, false); assert.equal(image.source, 'fallback');
    const report = await verifyIncident({ category: 'hazard', description: 'Tree blocking road', severity: 4, mediaUrls: ['http://127.0.0.1/private'] });
    assert.equal(report.confidence_score, null); assert.equal(report.is_fake, false); assert.equal(report.verified_at, null);
    assert.equal(report.image_verification.assessmentOnly, true);
    assert.equal(fetched, false);
  } finally { global.fetch = originalFetch; }
});
