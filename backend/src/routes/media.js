const router = require('express').Router();
const { upload, uploadFiles } = require('../controllers/mediaController');
const { authenticate } = require('../middleware/auth');

// Authenticated uploads: 10 MB per file, 25 MB total, up to five files.
const uploadLimiter = require('express-rate-limit')({ windowMs: 60000, limit: 5, standardHeaders: true, legacyHeaders: false });
router.post('/upload', authenticate, uploadLimiter, upload.array('files', 5), uploadFiles);

module.exports = router;
