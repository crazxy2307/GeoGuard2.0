const router = require('express').Router();
const { authenticate, optionalAuth, requireRole } = require('../middleware/auth');
const { incidentLimiter, commentLimiter } = require('../middleware/rateLimiter');
const {
  createIncident, getNearby, getAll, getById,
  voteIncident, deleteIncident, getAnalytics, confirmIncident, createValidation,
} = require('../controllers/incidentController');
const {
  createCommentValidation,
  updateCommentValidation,
  moderateCommentValidation,
  createComment,
  listComments,
  updateComment,
  deleteComment,
  flagComment,
  moderateComment,
} = require('../controllers/commentController');

router.get('/nearby', getNearby);
router.get('/analytics', getAnalytics);
router.get('/', getAll);
router.get('/:id', getById);

router.post('/', authenticate, incidentLimiter, createValidation, createIncident);
router.post('/:id/vote', authenticate, voteIncident);
router.post('/:id/confirm', authenticate, confirmIncident);
router.delete('/:id', authenticate, deleteIncident);

router.get('/:incidentId/comments', optionalAuth, listComments);
router.post('/:incidentId/comments', authenticate, commentLimiter, createCommentValidation, createComment);
router.patch('/comments/:commentId', authenticate, updateCommentValidation, updateComment);
router.delete('/comments/:commentId', authenticate, deleteComment);
router.post('/comments/:commentId/flag', authenticate, flagComment);
router.patch('/comments/:commentId/moderate', authenticate, requireRole('moderator', 'admin'), moderateCommentValidation, moderateComment);

module.exports = router;
