const crypto = require('crypto');
const User = require('../models/user');
const Incident = require('../models/incident');
const SosAlert = require('../models/sosAlert');
const { cacheGet, cacheSet, cacheDel } = require('../config/redis');
const { coordinates, uuid, fingerprint } = require('../domain/safety');
const { dispatchPendingSos } = require('../services/emergencyDispatch');

const SHARE_TTL = 1800; // 30 minutes

const getProfile = async (req, res) => {
  try {
    const targetId = req.params.id || req.user._id;
    const user = await User.findById(targetId).where({ isActive: true });
    if (!user) return res.status(404).json({ error: 'User not found' });

    const incidentCount = await Incident.countDocuments({ userId: user._id, isActive: true });
    const ownProfile = req.user && String(req.user._id) === String(user._id);
    const profile = ownProfile ? user.toJSON() : { id: String(user._id), name: user.name, avatarUrl: user.avatarUrl, trustScore: user.trustScore, points: user.points, badges: user.badges };
    res.json({ user: { ...profile, incidentCount } });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get profile' });
  }
};

const updateProfile = async (req, res) => {
  try {
    const { name, avatarUrl } = req.body;
    const updates = {};
    if (name) updates.name = name;
    if (avatarUrl) updates.avatarUrl = avatarUrl;

    const user = await User.findByIdAndUpdate(req.user._id, updates, { new: true });
    res.json({ user });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update profile' });
  }
};

const updateLocation = async (req, res) => {
  try {
    const { lng, lat } = req.body;
    if (!coordinates(lat, lng)) return res.status(400).json({ error: 'Valid lng and lat required' });

    await User.findByIdAndUpdate(req.user._id, {
      lastLocation: { type: 'Point', coordinates: [parseFloat(lng), parseFloat(lat)] },
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update location' });
  }
};

const getLeaderboard = async (req, res) => {
  try {
    const leaders = await User.getLeaderboard(20);
    res.json({ leaders });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get leaderboard' });
  }
};

const getAllUsers = async (req, res) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page) - 1) * parseInt(limit);
    const [users, total] = await Promise.all([
      User.find().sort({ createdAt: -1 }).skip(skip).limit(parseInt(limit))
        .select('email name role trustScore points isActive createdAt'),
      User.countDocuments(),
    ]);
    res.json({ users, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get users' });
  }
};

const sosAlert = async (req, res) => {
  const { message, emergency_contacts = [] } = req.body;
  const lng = req.body.lng ?? req.body.longitude, lat = req.body.lat ?? req.body.latitude;
  const clientRequestId = req.body.clientRequestId || crypto.randomUUID();
  const requestFingerprint = fingerprint({ lng, lat, emergency_contacts, voiceConsent: req.body.voiceConsent === true });
  try {
    if (!uuid(clientRequestId) || !coordinates(lat, lng)) return res.status(400).json({ error: 'Valid request ID and location required.' });
    const existing = await SosAlert.findOne({ userId: req.user._id, clientRequestId });
    if (existing) {
      if (existing.requestFingerprint !== requestFingerprint) return res.status(409).json({ error: 'Request ID already used for different emergency details.' });
      return res.json({ alert: existing, duplicate: true, message: 'Request already recorded. Check its dispatch status; delivery is not implied.' });
    }
    const requestedAt = req.body.requestedAt ? Date.parse(req.body.requestedAt) : Date.now();
    if (!Number.isFinite(requestedAt) || requestedAt < Date.now() - 120000 || requestedAt > Date.now() + 30000) return res.status(422).json({ error: 'Emergency request expired. Reconfirm now; old requests are never silently dispatched.' });
    if (!Array.isArray(emergency_contacts) || emergency_contacts.length > 5 || emergency_contacts.some(phone => !/^\+[1-9]\d{7,14}$/.test(phone))) return res.status(400).json({ error: 'Use up to five trusted contacts in international +country-code format.' });
    const timestamp = Number(req.body.locationTimestamp || Date.now());
    if (!Number.isFinite(timestamp) || timestamp > Date.now() + 30000) return res.status(400).json({ error: 'Invalid location timestamp.' });
    if (req.body.locationAccuracy != null && (!Number.isFinite(Number(req.body.locationAccuracy)) || Number(req.body.locationAccuracy) < 0)) return res.status(400).json({ error: 'Invalid location accuracy.' });
    const contacts = req.body.consent === true ? [...new Set(emergency_contacts)] : [];
    const alert = await SosAlert.create({
      userId: req.user._id, clientRequestId, requestFingerprint, requesterName: req.user.name,
      location: { type: 'Point', coordinates: [Number(lng), Number(lat)] }, message: String(message || '').slice(0, 1000),
      contacts, voiceConsent: req.body.voiceConsent === true, locationTimestamp: new Date(timestamp), locationAccuracy: req.body.locationAccuracy,
      expiresAt: new Date(requestedAt + 120000), dispatchState: contacts.length ? 'pending' : 'not_configured',
    });
    const response = alert.toObject(); delete response.contacts; delete response.requestFingerprint;
    res.status(201).json({ alert: response, message: 'Server acknowledged the request. Notification delivery is not confirmed.' });
    dispatchPendingSos(SosAlert).catch(() => {});
  } catch (error) {
    if (error.code === 11000) {
      const existing = await SosAlert.findOne({ userId: req.user._id, clientRequestId });
      if (existing && existing.requestFingerprint === requestFingerprint) return res.json({ alert: existing, duplicate: true });
      return res.status(409).json({ error: 'Conflicting emergency request ID.' });
    }
    res.status(500).json({ error: 'No emergency acknowledgment available. Call a trusted contact directly.' });
  }
};
const getSos = async (req, res) => {
  try {
    const alert = await SosAlert.findOne({ _id: req.params.id, userId: req.user._id });
    if (!alert) return res.status(404).json({ error: 'Emergency request not found.' });
    res.set('Cache-Control', 'no-store').json({ alert });
  } catch { res.status(400).json({ error: 'Invalid emergency request.' }); }
};

const createShareSession = async (req, res) => {
  try {
    const { lat, lng, message } = req.body;
    if (!coordinates(lat, lng)) return res.status(400).json({ error: 'Valid lat and lng required' });

    const token = crypto.randomUUID();
    const expiresAt = new Date(Date.now() + SHARE_TTL * 1000).toISOString();
    const session = {
      userId: req.user._id.toString(),
      name: req.user.name,
      lat: parseFloat(lat),
      lng: parseFloat(lng),
      message: message || null,
      createdAt: new Date().toISOString(),
      expiresAt,
      updatedAt: new Date().toISOString(),
    };

    await cacheSet(`share:${token}`, session, SHARE_TTL);
    const base = process.env.FRONTEND_URL || 'http://localhost:5173';
    res.status(201).json({ token, expiresAt, shareUrl: `${base}?shareToken=${token}` });
  } catch (err) {
    res.status(500).json({ error: 'Failed to create share session' });
  }
};

const getShareSession = async (req, res) => {
  try {
    const session = await cacheGet(`share:${req.params.token}`);
    if (!session) return res.status(404).json({ error: 'Share session not found or expired' });
    res.json({ session });
  } catch (err) {
    res.status(500).json({ error: 'Failed to get share session' });
  }
};

const updateSharePosition = async (req, res) => {
  try {
    const { lat, lng } = req.body;
    if (!coordinates(lat, lng)) return res.status(400).json({ error: 'Valid lat and lng required' });

    const session = await cacheGet(`share:${req.params.token}`);
    if (!session) return res.status(404).json({ error: 'Share session not found or expired' });
    if (session.userId !== req.user._id.toString()) return res.status(403).json({ error: 'Forbidden' });

    const remaining = Math.ceil((new Date(session.expiresAt) - Date.now()) / 1000);
    if (remaining <= 0) return res.status(410).json({ error: 'Share session expired' });

    const updated = { ...session, lat: parseFloat(lat), lng: parseFloat(lng), updatedAt: new Date().toISOString() };
    await cacheSet(`share:${req.params.token}`, updated, remaining);

    req.io?.to(`share:${req.params.token}`).emit('share_update', {
      token: req.params.token,
      lat: updated.lat,
      lng: updated.lng,
      name: updated.name,
      updatedAt: updated.updatedAt,
    });

    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to update position' });
  }
};

const stopShareSession = async (req, res) => {
  try {
    const session = await cacheGet(`share:${req.params.token}`);
    if (!session) return res.status(404).json({ error: 'Share session not found' });
    if (session.userId !== req.user._id.toString()) return res.status(403).json({ error: 'Forbidden' });

    await cacheDel(`share:${req.params.token}`);
    req.io?.to(`share:${req.params.token}`).emit('share_ended', { token: req.params.token });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Failed to stop share session' });
  }
};

module.exports = {
  getProfile, updateProfile, updateLocation, getLeaderboard, getAllUsers, sosAlert, getSos,
  createShareSession, getShareSession, updateSharePosition, stopShareSession,
};
