const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const twilio = require('twilio');
const { authenticate } = require('../middleware/auth');
const Subscription = require('../models/pushSubscription');
const SosAlert = require('../models/sosAlert');
const Incident = require('../models/incident');
const { configured, allowedEndpoint } = require('../services/pushDelivery');
const { coordinates, parseSmsQuery } = require('../domain/safety');
const { dispatchState } = require('../services/emergencyDispatch');
const webhookLimiter = rateLimit({ windowMs: 60000, limit: 30, standardHeaders: true, legacyHeaders: false });
function signedWebhook(req, res, next) {
  const base = process.env.PUBLIC_BASE_URL, secret = process.env.TWILIO_AUTH_TOKEN;
  if (!base || !secret || !twilio.validateRequest(secret, req.get('X-Twilio-Signature') || '', `${base}${req.originalUrl}`, req.body)) return res.status(403).json({ error: 'Invalid webhook signature.' });
  next();
}
router.get('/push/config', (_, res) => res.json({ publicKey: configured() ? process.env.VAPID_PUBLIC_KEY : null }));
router.post('/push', authenticate, async (req, res) => {
  const { subscription, region, regions = [], radius = 10, minSeverity = 4, categories = [] } = req.body;
  if (!configured()) return res.status(503).json({ error: 'Web Push is not configured.' });
  if (!allowedEndpoint(subscription?.endpoint) || !/^[\w-]{80,100}$/.test(subscription?.keys?.p256dh || '') || !/^[\w-]{20,30}$/.test(subscription?.keys?.auth || '') || !coordinates(region?.lat, region?.lng) || !Array.isArray(regions) || regions.length > 40 || regions.some(point => !coordinates(point?.lat, point?.lng)) || !Number.isFinite(radius) || radius < 1 || radius > 50 || !Number.isInteger(minSeverity) || minSeverity < 1 || minSeverity > 5 || !Array.isArray(categories) || categories.length > 10 || categories.some(c => !['accident', 'crime', 'hazard', 'weather', 'fire', 'medical', 'infrastructure', 'traffic', 'noise', 'other'].includes(c))) return res.status(400).json({ error: 'Invalid push subscription or preferences.' });
  try {
    const count = await Subscription.countDocuments({ userId: req.user._id });
    if (count >= 10 && !await Subscription.exists({ userId: req.user._id, endpoint: subscription.endpoint })) return res.status(422).json({ error: 'Subscription limit reached. Remove an old device first.' });
    await Subscription.findOneAndUpdate({ userId: req.user._id, endpoint: subscription.endpoint }, { keys: subscription.keys, region, regions, radius, minSeverity, categories, expiresAt: new Date(Date.now() + 30 * 86400000) }, { upsert: true, runValidators: true });
    res.status(201).json({ registered: true });
  } catch (error) { res.status(error.code === 11000 ? 409 : 500).json({ error: 'Unable to register push subscription.' }); }
});
router.delete('/push', authenticate, async (req, res) => {
  await Subscription.deleteOne({ userId: req.user._id, endpoint: req.body.endpoint });
  res.json({ removed: true });
});
router.post('/sms/status', webhookLimiter, signedWebhook, async (req, res) => {
  try {
    const statuses = ['accepted', 'queued', 'sending', 'sent', 'delivered', 'undelivered', 'failed'];
    const status = req.body.MessageStatus;
    if (!statuses.includes(status)) return res.sendStatus(400);
    const alert = await SosAlert.findOne({ 'receipts.providerId': req.body.MessageSid });
    if (alert) {
      const receipt = alert.receipts.find(r => r.providerId === req.body.MessageSid);
      const ranks = { accepted: 0, queued: 1, sending: 2, sent: 3, failed: 4, undelivered: 4, delivered: 5 };
      if ((ranks[status] ?? 0) > (ranks[receipt.status] ?? -1)) receipt.status = status;
      alert.dispatchState = dispatchState(alert.receipts); await alert.save();
    }
    res.sendStatus(204);
  } catch { res.sendStatus(500); }
});
router.post('/sms/inbound', webhookLimiter, signedWebhook, async (req, res) => {
  if (process.env.SMS_INBOUND_ENABLED !== 'true') return res.status(503).send('Inbound SMS is not enabled for this gateway.');
  const response = new twilio.twiml.MessagingResponse();
  try {
    const location = parseSmsQuery(req.body.Body);
    const rows = await Incident.find({ isActive: true, isFake: { $ne: true }, activeUntil: { $gt: new Date() }, location: { $geoWithin: { $centerSphere: [[location.lng, location.lat], Math.min(10, 2 + (location.accuracy ?? 1000) / 1000) / 6371] } } }).sort({ severity: -1 }).limit(3).select('title severity updatedAt').lean();
    response.message(rows.length ? `GeoGuard reported hazards: ${rows.map(i => `${i.title.slice(0, 50)} (severity ${i.severity}/5, updated ${new Date(i.updatedAt).toISOString()})`).join('; ')}. Location may be approximate. Reports may be incomplete.` : 'GeoGuard: No recent reports found in the queried area. This does not establish safety. Location may be approximate.');
  } catch { response.message('GeoGuard could not check this query. Use GG CHECK latitude longitude ACC=metres TS=13-digit timestamp from within the last hour.'); }
  res.type('text/xml').send(response.toString());
});
module.exports = { router, signedWebhook };
