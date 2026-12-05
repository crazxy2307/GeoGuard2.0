const router = require('express').Router();
const {
  getCorridorIncidents,
  evaluateRoutes,
  getSafeRoute,
} = require('../controllers/routeController');

router.get('/corridor', getCorridorIncidents);
router.post('/evaluate', evaluateRoutes);
router.post('/safe', getSafeRoute);

module.exports = router;

