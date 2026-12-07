const router = require('express').Router();
const passport = require('passport');
const { register, login, me, googleCallback, registerValidation, loginValidation, sendVerification } = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimiter');

router.post('/send-verification', authLimiter, sendVerification);
router.post('/register', authLimiter, registerValidation, register);
router.post('/login', authLimiter, loginValidation, login);
router.get('/me', authenticate, me);

router.post('/oauth/exchange', authLimiter, require('../services/oauthFlow').exchangeOAuth);
router.use('/google', (req,res,next) => { if (!process.env.GOOGLE_CLIENT_ID || !process.env.GOOGLE_CLIENT_SECRET) return res.status(503).json({error:'Google sign-in is not configured.'}); next(); });
router.get('/google', authLimiter, passport.authenticate('google', { scope: ['profile', 'email'], session: false }));
router.get('/google/callback', require('../services/oauthFlow').replayOAuthCallback, passport.authenticate('google', { session: false }), googleCallback);

module.exports = router;
