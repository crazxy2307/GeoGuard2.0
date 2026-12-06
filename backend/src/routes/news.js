const router = require('express').Router();
const { getNews } = require('../controllers/newsController');
const { newsLimiter } = require('../middleware/rateLimiter');

router.get('/', newsLimiter, getNews);

module.exports = router;
