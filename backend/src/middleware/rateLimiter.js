const rateLimit = require('express-rate-limit');

const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many auth attempts, please try again later.' },
});

const incidentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  // Reports are authenticated, so limit each account rather than each IP: many people share one
  // carrier-NAT address, and an account cannot escape its limit by changing networks.
  keyGenerator: req => (req.user?._id ? `user:${req.user._id}` : `ip:${req.ip}`),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many incident reports. Slow down.' },
});

const commentLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many comments. Slow down.' },
});

const newsLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many news requests. Please try again later.' },
});

module.exports = { generalLimiter, authLimiter, incidentLimiter, commentLimiter, newsLimiter };
