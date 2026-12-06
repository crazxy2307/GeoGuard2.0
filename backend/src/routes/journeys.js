const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { authenticate } = require('../middleware/auth');
const { coordinates, uuid } = require('../domain/safety');
const Journey = require('../models/journey');
router.use(authenticate);
router.use(rateLimit({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false }));
router.get('/', async (req, res) => {
  try { res.json({ journeys: await Journey.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(10) }); }
  catch { res.status(500).json({ error: 'Unable to load check-ins.' }); }
});
router.post('/', async (req, res) => {
  const { clientJourneyId, destination, dueAt, contacts, consent, location } = req.body;
  const due = Date.parse(dueAt);
  if (!uuid(clientJourneyId) || typeof destination !== 'string' || !destination.trim() || destination.length > 200 || !Number.isFinite(due) || due < Date.now() + 60000 || due > Date.now() + 86400000 || consent !== true || !Array.isArray(contacts) || !contacts.length || contacts.length > 5 || contacts.some(phone => !/^\+[1-9]\d{7,14}$/.test(phone)) || location && (!coordinates(location.lat, location.lng) || !Number.isFinite(location.timestamp) || location.timestamp > Date.now() + 30000 || location.accuracy != null && (!Number.isFinite(location.accuracy) || location.accuracy < 0))) return res.status(400).json({ error: 'Choose a destination, arrival 1 minute–24 hours ahead, valid contacts and explicit consent.' });
  try {
    const previous = await Journey.findOne({ userId: req.user._id, clientJourneyId });
    if (previous) return res.json({ journey: previous, duplicate: true });
    if (await Journey.countDocuments({ userId: req.user._id, state: 'active' }) >= 3) return res.status(422).json({ error: 'End an existing check-in before starting another.' });
    const journey = await Journey.create({ userId: req.user._id, clientJourneyId, destination, dueAt: new Date(due), contacts: [...new Set(contacts)], lastLocation: location ? { ...location, timestamp: new Date(location.timestamp) } : undefined });
    const result = journey.toObject(); delete result.contacts;
    res.status(201).json({ journey: result });
  } catch (error) {
    if (error.code === 11000) return res.json({ journey: await Journey.findOne({ userId: req.user._id, clientJourneyId }), duplicate: true });
    res.status(500).json({ error: 'Check-in timer was not acknowledged.' });
  }
});
router.patch('/:id', async (req, res) => {
  const { action, dueAt } = req.body;
  if (!['checkin', 'end', 'cancel'].includes(action) || action === 'checkin' && (!Number.isFinite(Date.parse(dueAt)) || Date.parse(dueAt) < Date.now() + 60000 || Date.parse(dueAt) > Date.now() + 86400000)) return res.status(400).json({ error: 'Invalid action or arrival time.' });
  try {
    const update = action === 'checkin' ? { dueAt: new Date(dueAt) } : { state: action === 'end' ? 'ended' : 'cancelled' };
    const journey = await Journey.findOneAndUpdate({ _id: req.params.id, userId: req.user._id, state: 'active' }, update, { new: true });
    if (!journey) return res.status(409).json({ error: 'Check-in is no longer active. Any accepted notification cannot be recalled.' });
    res.json({ journey });
  } catch { res.status(400).json({ error: 'Unable to update check-in.' }); }
});
module.exports = router;
