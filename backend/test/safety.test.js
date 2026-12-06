const test = require('node:test');
const assert = require('node:assert/strict');
const { diffSnapshot, publicIncident, parseSmsQuery, coordinates } = require('../src/domain/safety');
const { dispatchState, dispatchPendingSos } = require('../src/services/emergencyDispatch');
const { checkJourneys } = require('../src/services/journeyTimer');
const { allowedEndpoint } = require('../src/services/pushDelivery');

test('delta snapshot catches updates, hard deletes and expiry without resurrecting records', () => {
  assert.deepEqual(diffSnapshot([{ id: 'a', severity: 1 }, { id: 'deleted' }], [{ id: 'a', severity: 4 }, { id: 'b' }]), [{ id: 'a', severity: 4 }, { id: 'b' }, { id: 'deleted', deleted: true }]);
});
test('public sync projection excludes account identifiers, media, comments and location history', () => {
  const row = publicIncident({ _id: 'a', userId: 'private', email: 'private', mediaUrls: ['private'], location: { coordinates: [0, 0] } });
  assert.equal(row.lng, 0); assert.equal(row.lat, 0); assert.equal(row.userId, undefined); assert.equal(row.mediaUrls, undefined);
  assert.ok(coordinates(0, 0)); assert.equal(coordinates(null, ''), false);
});
test('SMS format validates zero coordinates, timestamp and accuracy without account access', () => {
  const now = Date.now(); assert.equal(parseSmsQuery(`GG CHECK 0 0 ACC=80 TS=${now}`, now).accuracy, 80);
  assert.equal(parseSmsQuery(`GG CHECK 0 0 ACC=UNKNOWN TS=${now}`, now).accuracy, null);
  assert.throws(() => parseSmsQuery(`GG CHECK 100 0 ACC=80 TS=${now}`, now));
  assert.throws(() => parseSmsQuery(`GG CHECK 0 0 ACC=80 TS=${now - 4000000}`, now));
  assert.throws(() => parseSmsQuery('GG ACCOUNT private'));
});
test('provider acceptance never means recipient delivery; partial failures stay visible', () => {
  assert.equal(dispatchState([{ status: 'accepted' }]), 'dispatched');
  assert.equal(dispatchState([{ status: 'delivered' }]), 'delivery_confirmed');
  assert.equal(dispatchState([{ status: 'accepted' }, { status: 'failed' }]), 'partially_failed');
  assert.equal(dispatchState([{ status: 'not_configured' }]), 'not_configured');
});
test('pending emergency expires without provider invocation and cannot silently replay', async () => {
  const expired = { expiresAt: new Date(Date.now() - 1), save: async () => {} };
  let pending = expired, called = false;
  const Model = { findOneAndUpdate: () => ({ select: async () => { const row = pending; pending = null; return row; } }) };
  await dispatchPendingSos(Model, async () => { called = true; });
  assert.equal(called, false); assert.equal(expired.dispatchState, 'expired');
});
test('missed check-in sends explicitly tentative message once after server-side claim', async () => {
  let claimed = false;
  const journey = { dueAt: new Date(Date.now() - 360000), destination: 'Library', lastLocation: { timestamp: new Date() }, contacts: ['+15555550100'], save: async () => {} };
  const Model = { findOneAndUpdate: filter => ({ select: async () => { assert.equal(filter.state, 'active'); if (claimed) return null; claimed = true; return journey; } }) };
  let messages = 0;
  await checkJourneys(Model, async ({ body }) => { messages++; assert.match(body, /not a confirmed emergency/); return { status: 'accepted', providerId: 'mock' }; });
  assert.equal(messages, 1); assert.equal(journey.state, 'missed_dispatched');
});
test('push endpoint allowlist rejects internal hosts and deceptive suffixes', () => {
  assert.equal(allowedEndpoint('https://fcm.googleapis.com/fcm/send/opaque'), true);
  for (const endpoint of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.attacker.test/x', 'https://user@fcm.googleapis.com/x']) assert.equal(allowedEndpoint(endpoint), false);
});
test('voice adapter distinguishes provider acknowledgment and never sends while disabled', async () => {
  const provider = require('../src/services/voiceProvider');
  const saved = { enabled: process.env.VOICE_DISPATCH_ENABLED, url: process.env.CALLING_AGENT_URL, secret: process.env.CALLING_AGENT_SECRET };
  try {
    process.env.VOICE_DISPATCH_ENABLED = 'false';
    assert.equal((await provider.send({}, () => { throw new Error('must not call'); })).status, 'not_configured');
    process.env.VOICE_DISPATCH_ENABLED = 'true'; process.env.CALLING_AGENT_URL = 'http://voice.test'; process.env.CALLING_AGENT_SECRET = 'test-only';
    const result = await provider.send({ username: 'Test' }, async (_, __, options) => { assert.equal(options.headers['X-Service-Key'], 'test-only'); return { status: 202, data: { call_id: 'mock-call' } }; });
    assert.equal(result.status, 'accepted');
  } finally {
    for (const [key, value] of Object.entries({ VOICE_DISPATCH_ENABLED: saved.enabled, CALLING_AGENT_URL: saved.url, CALLING_AGENT_SECRET: saved.secret })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
test('media validation rejects spoofed content types and unknown formats', () => {
  const { matchesMime } = require('../src/domain/media');
  assert.equal(matchesMime(Buffer.from('<script>bad</script>'), 'image/jpeg'), false);
  assert.equal(matchesMime(Buffer.concat([Buffer.from([255, 216, 255]), Buffer.alloc(20)]), 'image/jpeg'), true);
  assert.equal(matchesMime(Buffer.from('RIFF0000WEBP0000'), 'image/webp'), true);
  assert.equal(matchesMime(Buffer.alloc(16), 'application/octet-stream'), false);
});
