const router = require('express').Router();
const crypto = require('node:crypto');
const { authenticate } = require('../middleware/auth');
const { digest } = require('../middleware/reportSync');
const Grant = require('../models/reportSyncGrant');
router.use(authenticate, require('express-rate-limit')({ windowMs: 60000, limit: 20, standardHeaders: true, legacyHeaders: false }));
router.post('/grant', async (req, res, next) => {
  if (req.body.consent !== true) return res.status(400).json({ error: 'Background reporting requires explicit consent.' });
  try {
    const token = crypto.randomBytes(32).toString('hex'), expiresAt = new Date(Date.now() + 3600000);
    const grant = await Grant.create({ userId: req.user._id, tokenHash: digest(token), expiresAt });
    res.json({ token, id: String(grant._id), owner: String(req.user._id), expiresAt: expiresAt.getTime() });
  } catch (error) { next(error); }
});
router.delete('/grant', async (req, res, next) => {
  try { await Grant.deleteMany({ userId: req.user._id }); res.json({ revoked: true }); } catch (error) { next(error); }
});
module.exports = router;
