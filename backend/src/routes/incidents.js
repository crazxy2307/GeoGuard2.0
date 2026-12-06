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

router.get('/sync', require('../controllers/syncController').syncIncidents);
router.get('/nearby', getNearby);
router.get('/analytics', getAnalytics);
router.get('/', getAll);
router.get('/:id', getById);

router.post('/', require('../middleware/reportSync').authenticateReport, incidentLimiter, createValidation, createIncident);
router.patch('/:id/media', require('../middleware/reportSync').authenticateReport, async (req, res, next) => {
  try {
    const { clientReportId, uploadIds } = req.body;
    if (!require('../domain/safety').uuid(clientReportId) || !Array.isArray(uploadIds) || uploadIds.length > 5 || new Set(uploadIds).size !== uploadIds.length || uploadIds.some(id => !/^[a-f0-9]{24}$/i.test(id))) return res.status(400).json({ error: 'Invalid attachment receipts.' });
    const Incident = require('../models/incident'), { Upload } = require('../models/mediaUpload');
    const uploads = await Upload.find({ _id: { $in: uploadIds }, userId: req.user._id, reportId: clientReportId, status: 'uploaded' }).lean();
    if (uploads.length !== uploadIds.length) return res.status(403).json({ error: 'Attachments must belong to this report and account.' });
    const receipts = uploadIds.map(id => uploads.find(row => String(row._id) === id).receipt);
    const incident = await Incident.findOneAndUpdate({ _id: req.params.id, userId: req.user._id, clientReportId, isActive: true }, { mediaUrls: receipts.map(row => row.url), mediaMeta: receipts, mediaPending: false }, { returnDocument: 'after' });
    if (!incident) return res.status(404).json({ error: 'Report not available for attachment updates.' });
    await Upload.updateMany({ _id: { $in: uploadIds } }, { attachedAt: new Date() });
    await require('../sockets/incidentEvents').emitIncident(req.io, 'update_incident', { id: incident._id }, incident.location);
    res.json({ incident });
  } catch (error) { next(error); }
});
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
