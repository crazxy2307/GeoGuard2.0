const router = require('express').Router();
const { authenticate, requireRole } = require('../middleware/auth');
const {
  getProfile, updateProfile, updateLocation, getLeaderboard, getAllUsers, sosAlert, getSos,
  createShareSession, getShareSession, updateSharePosition, stopShareSession,
} = require('../controllers/userController');

router.get('/leaderboard', getLeaderboard);
router.get('/me', authenticate, getProfile);
router.put('/me', authenticate, updateProfile);
router.post('/me/location', authenticate, updateLocation);
const rateLimit = require('express-rate-limit');
const emergencyLimiter = rateLimit({ windowMs: 60000, limit: 5, standardHeaders: true, legacyHeaders: false, keyGenerator: req => String(req.user._id), message: { error: 'Too many emergency requests. Call a trusted contact directly.' } });
router.post('/sos', authenticate, emergencyLimiter, sosAlert);
router.get('/sos/:id', authenticate, getSos);
router.post('/share-location', authenticate, createShareSession);
router.get('/share-location/:token', getShareSession);
router.put('/share-location/:token', authenticate, updateSharePosition);
router.delete('/share-location/:token', authenticate, stopShareSession);
router.get('/', authenticate, requireRole('admin'), getAllUsers);
router.get('/:id', getProfile);

module.exports = router;
