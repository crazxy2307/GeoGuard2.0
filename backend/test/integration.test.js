const { before, after, test } = require('node:test');
const assert = require('node:assert/strict');
const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const request = require('supertest');
const crypto = require('node:crypto');
process.env.NODE_ENV = 'test'; process.env.JWT_SECRET = 'isolated-geoguard-test-only-secret';
process.env.SMTP_USER = ''; process.env.SMTP_PASS = ''; process.env.SOS_DISPATCH_ENABLED = 'false'; process.env.GEMINI_API_KEY = ''; process.env.GOOGLE_CLIENT_ID = '';
// These tests cover sync, idempotency and attachments; on-site evidence is tested in audit.test.js.
process.env.LIVE_EVIDENCE_CATEGORIES = '';
process.env.VAPID_PUBLIC_KEY = ''; process.env.PUBLIC_BASE_URL = 'https://geoguard.test'; process.env.TWILIO_AUTH_TOKEN = 'mock-signature-secret';
const { createApp } = require('../src/app');
const User = require('../src/models/user');
const Incident = require('../src/models/incident');
const SosAlert = require('../src/models/sosAlert');
const { generateToken } = require('../src/middleware/auth');
let mongo, app, user, other, token, otherToken;
before(async () => {
  mongo = await MongoMemoryServer.create({ binary: { version: '8.2.3' } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([User.init(), Incident.init(), SosAlert.init(), require('../src/models/syncSnapshot').init(), require('../src/models/journey').init()]);
  user = await User.create({ name: 'Test author', email: 'author@example.invalid' });
  other = await User.create({ name: 'Other account', email: 'other@example.invalid', lastLocation: { type: 'Point', coordinates: [20, 30] } });
  token = generateToken(user._id); otherToken = generateToken(other._id); app = createApp();
}, { timeout: 300000 });
after(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
const auth = tokenValue => ({ Authorization: `Bearer ${tokenValue}` });
const report = id => ({ category: 'hazard', title: 'Fallen tree blocking road', description: 'A large fallen tree is blocking the road.', severity: 4, lat: 0, lng: 0, clientReportId: id, reportedAt: new Date().toISOString() });
test('authenticated report submission is idempotent under concurrent retries and detects conflicts', async () => {
  const body = report(crypto.randomUUID());
  const responses = await Promise.all([request(app).post('/api/incidents').set(auth(token)).send(body), request(app).post('/api/incidents').set(auth(token)).send(body)]);
  responses.forEach(response => assert.ok([200, 201].includes(response.status), JSON.stringify(response.body)));
  assert.equal(await Incident.countDocuments({ clientReportId: body.clientReportId }), 1);
  assert.equal(responses[0].body.incident._id, responses[1].body.incident._id);
  await request(app).post('/api/incidents').set(auth(token)).send({ ...body, severity: 1 }).expect(409);
  await request(app).post('/api/incidents').send(report(crypto.randomUUID())).expect(401);
});
test('regional delta recovers deletion, changed verification and rejects mismatched regions', async () => {
  const row = await Incident.create({ userId: user._id, title: 'Regional report', category: 'weather', severity: 4, location: { type: 'Point', coordinates: [1, 1] } });
  const first = await request(app).get('/api/incidents/sync').query({ lat: 1, lng: 1, radius: 10 }).expect(200);
  assert.equal(first.body.reset, true); assert.ok(first.body.changes.some(i => i.id === String(row._id)));
  await Incident.deleteOne({ _id: row._id });
  const delta = await request(app).get('/api/incidents/sync').query({ lat: 1, lng: 1, radius: 10, cursor: first.body.cursor }).expect(200);
  assert.deepEqual(delta.body.changes, [{ id: String(row._id), deleted: true }]);
  await request(app).get('/api/incidents/sync').query({ lat: 2, lng: 2, radius: 10, cursor: first.body.cursor }).expect(410);
  await request(app).get('/api/incidents/sync').query({ lat: 100, lng: 0 }).expect(400);
});
test('regional deltas reconcile actual votes and confirmations without exposing voters', async () => {
  const row = await Incident.create({ userId: user._id, title: 'Community update', category: 'hazard', severity: 3, location: { type: 'Point', coordinates: [6, 6] } });
  const query = { lat: 6, lng: 6, radius: 10 };
  const first = await request(app).get('/api/incidents/sync').query(query).expect(200);
  await request(app).post(`/api/incidents/${row._id}/vote`).set(auth(token)).send({ voteType: 'up' }).expect(200);
  await request(app).post(`/api/incidents/${row._id}/confirm`).set(auth(otherToken)).send({}).expect(200);
  const delta = await request(app).get('/api/incidents/sync').query({ ...query, cursor: first.body.cursor }).expect(200);
  const change = delta.body.changes.find(item => item.id === String(row._id));
  assert.equal(change.upvotes, 1); assert.equal(change.downvotes, 0); assert.equal(change.confirmCount, 1);
  assert.equal(change.voters, undefined); assert.equal(change.confirmedBy, undefined);
  await request(app).post(`/api/incidents/${row._id}/vote`).set(auth(token)).send({ voteType: 'up' }).expect(200);
  const undone = await request(app).get('/api/incidents/sync').query({ ...query, cursor: delta.body.cursor }).expect(200);
  assert.equal(undone.body.changes.find(item => item.id === String(row._id)).upvotes, 0);
});
test('SOS stays private, idempotent and honest with provider disabled; stale request rejected', async () => {
  const body = { lat: 0, lng: 0, clientRequestId: crypto.randomUUID(), requestedAt: new Date().toISOString(), emergency_contacts: ['+15555550100'], consent: true };
  const result = await request(app).post('/api/users/sos').set(auth(token)).send(body).expect(201);
  assert.equal(result.body.alert.dispatchState, 'pending'); assert.equal(result.body.alert.contacts, undefined);
  await new Promise(resolve => setTimeout(resolve, 50));
  const state = await request(app).get(`/api/users/sos/${result.body.alert._id}`).set(auth(token)).expect(200);
  assert.equal(state.body.alert.dispatchState, 'not_configured');
  await request(app).get(`/api/users/sos/${result.body.alert._id}`).set(auth(otherToken)).expect(404);
  await request(app).post('/api/users/sos').set(auth(token)).send(body).expect(200);
  assert.equal(await SosAlert.countDocuments({ clientRequestId: body.clientRequestId }), 1);
  await request(app).post('/api/users/sos').set(auth(token)).send({ ...body, clientRequestId: crypto.randomUUID(), requestedAt: new Date(Date.now() - 180000).toISOString() }).expect(422);
});
test('public profile excludes email/location and forged SMS hooks are rejected', async () => {
  const result = await request(app).get(`/api/users/${other._id}`).expect(200);
  assert.equal(result.body.user.email, undefined); assert.equal(result.body.user.lastLocation, undefined);
  await request(app).post('/api/alerts/sms/status').send({ MessageSid: 'mock', MessageStatus: 'delivered' }).expect(403);
  await request(app).post('/api/alerts/sms/inbound').send({ Body: 'GG CHECK 0 0 ACC=1 TS=1800000000000' }).expect(403);
});
test('journey timer ownership, consent and cancellation are enforced', async () => {
  const body = { clientJourneyId: crypto.randomUUID(), destination: 'Station', dueAt: new Date(Date.now() + 600000).toISOString(), contacts: ['+15555550100'], consent: true };
  const result = await request(app).post('/api/journeys').set(auth(token)).send(body).expect(201);
  await request(app).patch(`/api/journeys/${result.body.journey._id}`).set(auth(otherToken)).send({ action: 'cancel' }).expect(409);
  const cancelled = await request(app).patch(`/api/journeys/${result.body.journey._id}`).set(auth(token)).send({ action: 'cancel' }).expect(200);
  assert.equal(cancelled.body.journey.state, 'cancelled');
  await request(app).post('/api/journeys').set(auth(token)).send({ ...body, clientJourneyId: crypto.randomUUID(), consent: false }).expect(400);
});
test('signed provider callbacks confirm actual receipt and cannot regress delivered state', async () => {
  const alert = await SosAlert.create({ userId: user._id, location: { type: 'Point', coordinates: [0, 0] }, dispatchState: 'dispatched', receipts: [{ providerId: 'SM-test', status: 'accepted' }] });
  const twilio = require('twilio');
  for (const status of ['delivered', 'queued']) {
    const body = { MessageSid: 'SM-test', MessageStatus: status };
    const signature = twilio.getExpectedTwilioSignature(process.env.TWILIO_AUTH_TOKEN, 'https://geoguard.test/api/alerts/sms/status', body);
    await request(app).post('/api/alerts/sms/status').set('X-Twilio-Signature', signature).type('form').send(body).expect(204);
  }
  assert.equal((await SosAlert.findById(alert._id)).dispatchState, 'delivery_confirmed');
});
test('push subscription ownership, mock dispatch deduplication and invalid cleanup', async () => {
  const webpush = require('web-push'), keys = webpush.generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey; process.env.VAPID_PRIVATE_KEY = keys.privateKey; process.env.VAPID_SUBJECT = 'mailto:test@example.invalid'; process.env.PUSH_DISPATCH_ENABLED = 'true';
  const Subscription = require('../src/models/pushSubscription'); await Subscription.init(); await require('../src/models/notificationReceipt').init();
  const body = { subscription: { endpoint: 'https://fcm.googleapis.com/fcm/send/test-only', keys: { p256dh: 'a'.repeat(87), auth: 'a'.repeat(22) } }, region: { lat: 3, lng: 3 }, radius: 10, minSeverity: 4, categories: [] };
  await request(app).post('/api/alerts/push').set(auth(token)).send(body).expect(201);
  await request(app).delete('/api/alerts/push').set(auth(otherToken)).send({ endpoint: body.subscription.endpoint }).expect(200);
  assert.equal(await Subscription.countDocuments(), 1);
  const incident = await Incident.create({ category: 'hazard', title: 'Verified test hazard', severity: 4, isVerified: true, location: { type: 'Point', coordinates: [3, 3] } });
  let sent = 0;
  const mockedSend = async () => { sent++; return { statusCode: 201 }; };
  await require('../src/services/pushDelivery').deliverPush(mockedSend);
  await require('../src/services/pushDelivery').deliverPush(mockedSend);
  assert.equal(sent, 1);
  await request(app).delete('/api/alerts/push').set(auth(token)).send({ endpoint: body.subscription.endpoint }).expect(200);
  assert.equal(await Subscription.countDocuments(), 0);
  await Incident.deleteOne({ _id: incident._id }); process.env.VAPID_PUBLIC_KEY = ''; process.env.PUSH_DISPATCH_ENABLED = 'false';
});
test('snapshot pages are stable and expire to a full reset requirement', async () => {
  await Incident.insertMany(Array.from({ length: 101 }, (_, index) => ({ title: `Page test ${index}`, category: 'hazard', severity: 3, location: { type: 'Point', coordinates: [5, 5] } })));
  const first = await request(app).get('/api/incidents/sync').query({ lat: 5, lng: 5, radius: 10 }).expect(200);
  assert.equal(first.body.changes.length, 100); assert.equal(first.body.hasMore, true);
  const second = await request(app).get('/api/incidents/sync').query({ lat: 5, lng: 5, radius: 10, pageToken: first.body.nextPage }).expect(200);
  assert.equal(second.body.changes.length, 1); assert.equal(second.body.cursor, first.body.cursor);
  const Snapshot = require('../src/models/syncSnapshot'); await Snapshot.findByIdAndUpdate(first.body.cursor, { expiresAt: new Date(Date.now() - 1) });
  await request(app).get('/api/incidents/sync').query({ lat: 5, lng: 5, radius: 10, cursor: first.body.cursor }).expect(410);
});
test('password authentication works with isolated credentials and no email delivery', async () => {
  await User.createUser({ name: 'Password test', email: 'password@example.invalid', password: 'isolated-test-password' });
  await request(app).post('/api/auth/login').send({ email: 'password@example.invalid', password: 'incorrect' }).expect(401);
  const result = await request(app).post('/api/auth/login').send({ email: 'password@example.invalid', password: 'isolated-test-password' }).expect(200);
  assert.ok(result.body.token);
  const profile = await request(app).get('/api/auth/me').set(auth(result.body.token)).expect(200);
  assert.equal(profile.body.user.email, 'password@example.invalid'); assert.equal(profile.body.user.passwordHash, undefined);
});
test('chunked attachments resume, validate ownership and attach to acknowledged report exactly once', async () => {
  const { Upload, Chunk, Quota } = require('../src/models/mediaUpload');
  await Promise.all([Upload.init(), Chunk.init(), Quota.init()]);
  const resources = new Map(); let calls = 0;
  const provider = { isConfigured: () => true, findMedia: async id => resources.get(id) || null, uploadMedia: async (buffer, options) => { calls++; const result = { public_id: options.public_id, secure_url: `https://res.cloudinary.com/test/image/upload/${options.public_id}.png`, bytes: buffer.length }; resources.set(options.public_id, result); return result; } };
  const mediaApp = createApp({ uploadProvider: provider });
  const reportId = crypto.randomUUID(), body = { ...report(reportId), mediaPending: true };
  const created = await request(mediaApp).post('/api/incidents').set(auth(token)).send(body).expect(201);
  assert.equal(created.body.incident.mediaPending, true);
  const { PART_SIZE } = require('../src/routes/uploads');
  const bytes = Buffer.alloc(PART_SIZE + 20); Buffer.from([137,80,78,71,13,10,26,10]).copy(bytes);
  // A real IHDR header (100×100) so the server's dimension check sees a readable image.
  bytes.writeUInt32BE(13, 8); bytes.write('IHDR', 12, 'ascii'); bytes.writeUInt32BE(100, 16); bytes.writeUInt32BE(100, 20);
  const metadata = { reportId, fileId: crypto.randomUUID(), name: 'private-test.png', mime: 'image/png', bytes: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  const first = await request(mediaApp).post('/api/uploads').set(auth(token)).send(metadata).expect(201);
  const same = await request(mediaApp).post('/api/uploads').set(auth(token)).send(metadata).expect(200);
  assert.equal(first.body.id, same.body.id);
  const path = `/api/uploads/${first.body.id}`;
  await request(mediaApp).put(`${path}/parts/0`).set(auth(token)).type('application/octet-stream').send(bytes.subarray(0,PART_SIZE)).expect(200);
  await request(mediaApp).put(`${path}/parts/0`).set(auth(token)).type('application/octet-stream').send(bytes.subarray(0,PART_SIZE)).expect(200);
  await request(mediaApp).get(path).set(auth(otherToken)).expect(404);
  const resumed = await request(mediaApp).get(path).set(auth(token)).expect(200); assert.deepEqual(resumed.body.received,[0]);
  await request(mediaApp).post(`${path}/complete`).set(auth(token)).send({}).expect(409);
  await request(mediaApp).put(`${path}/parts/1`).set(auth(token)).type('application/octet-stream').send(bytes.subarray(PART_SIZE)).expect(200);
  const completed = await request(mediaApp).post(`${path}/complete`).set(auth(token)).send({}).expect(200);
  await request(mediaApp).post(`${path}/complete`).set(auth(token)).send({}).expect(200); assert.equal(calls,1);
  assert.equal(await Chunk.countDocuments({uploadId:first.body.id}),0);
  const attachment = { clientReportId: reportId, uploadIds:[first.body.id] };
  await request(mediaApp).patch(`/api/incidents/${created.body.incident._id}/media`).set(auth(otherToken)).send(attachment).expect(403);
  const attached = await request(mediaApp).patch(`/api/incidents/${created.body.incident._id}/media`).set(auth(token)).send(attachment).expect(200);
  assert.equal(attached.body.incident.mediaPending,false); assert.deepEqual(attached.body.incident.mediaUrls,[completed.body.receipt.url]);
  await request(mediaApp).post('/api/incidents').set(auth(token)).send(body).expect(200);
  assert.equal(await Incident.countDocuments({clientReportId:reportId}),1);
});
test('background grants are consented, expiring, revocable and cannot authorize private APIs or SOS', async () => {
  const Grant = require('../src/models/reportSyncGrant'); await Grant.init();
  await request(app).post('/api/report-sync/grant').set(auth(token)).send({consent:false}).expect(400);
  const granted = await request(app).post('/api/report-sync/grant').set(auth(token)).send({consent:true}).expect(200);
  const scoped = { Authorization:`ReportSync ${granted.body.token}` };
  await request(app).get('/api/users/me').set(scoped).expect(401);
  await request(app).get('/api/auth/me').set(scoped).expect(401);
  await request(app).post('/api/users/sos').set(scoped).send({}).expect(401);
  await request(app).post('/api/incidents').set(scoped).send(report(crypto.randomUUID())).expect(201);
  await Grant.findByIdAndUpdate(granted.body.id,{expiresAt:new Date(Date.now()-1)});
  await request(app).post('/api/incidents').set(scoped).send(report(crypto.randomUUID())).expect(401);
  const another = await request(app).post('/api/report-sync/grant').set(auth(token)).send({consent:true}).expect(200);
  await request(app).delete('/api/report-sync/grant').set(auth(token)).expect(200);
  await request(app).post('/api/incidents').set({Authorization:`ReportSync ${another.body.token}`}).send(report(crypto.randomUUID())).expect(401);
});
test('orphan cleanup removes only old tracked resources and preserves referenced attachments', async () => {
  const { Upload } = require('../src/models/mediaUpload'), deleted=[];
  const rows=[];
  for (const referenced of [false,true]) {
    const id=`geoguard/resumable/${crypto.randomBytes(32).toString('hex')}`, url=`https://res.cloudinary.com/test/image/upload/${id}.png`;
    const row=await Upload.create({userId:user._id,reportId:crypto.randomUUID(),fileId:crypto.randomUUID(),mime:'image/png',publicId:id,status:'uploaded',receipt:{url},expiresAt:new Date(Date.now()+86400000)});
    await Upload.collection.updateOne({_id:row._id},{$set:{updatedAt:new Date(Date.now()-8*86400000)}});
    if(referenced) await Incident.create({userId:user._id,title:'Referenced attachment',category:'hazard',severity:3,location:{type:'Point',coordinates:[10,10]},mediaUrls:[url]});
    rows.push(row);
  }
  process.env.MEDIA_CLEANUP_ENABLED='true';
  await require('../src/services/mediaCleanup').cleanupMedia({isConfigured:()=>true,deleteMedia:async id=>deleted.push(id)});
  process.env.MEDIA_CLEANUP_ENABLED='false';
  assert.deepEqual(deleted,[rows[0].publicId]); assert.ok(await Upload.findById(rows[1]._id));
});

test('CORS uses the explicit app return-origin allowlist and does not grant browser access to arbitrary sites', async () => {
  const allowed = require('../src/services/oauthFlow').allowedOrigins()[0];
  const response = await request(app).options('/api/auth/oauth/exchange').set('Origin', allowed).set('Access-Control-Request-Method', 'POST').expect(204);
  assert.equal(response.headers['access-control-allow-origin'], allowed);
  const denied = await request(app).get('/health').set('Origin', 'https://attacker.invalid').expect(200);
  assert.equal(denied.headers['access-control-allow-origin'], undefined);
});

test('merged corridor routes use isolated regional records and reject missing coordinate values', async () => {
  const row = await Incident.create({ userId: user._id, title: 'Corridor tree', category: 'hazard', severity: 5, location: { type: 'Point', coordinates: [.037, 0] } });
  const corridor = await request(app).get('/api/routes/corridor').query({ originLng: 0, originLat: 0, destLng: .1, destLat: 0 }).expect(200);
  assert.ok(corridor.body.incidents.some(item => item.id === String(row._id)));
  assert.equal(corridor.body.incidents[0].userId, undefined);
  await request(app).post('/api/routes/evaluate').send({ origin: [null, 0], destination: [.1, 0] }).expect(400);
  const result = await request(app).post('/api/routes/evaluate').send({ origin: [0, 0], destination: [.1, 0], candidateRoutes: [{ geometry: { type: 'LineString', coordinates: [[0,0],[.1,0]] }, duration: 600, distance: 10000 }] }).expect(200);
  assert.ok(result.body.fast.hazardCount >= 1);
});
