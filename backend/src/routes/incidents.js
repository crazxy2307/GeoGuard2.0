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
router.get('/evidence-policy', (req, res) => res.json(require('../domain/evidence').evidencePolicy()));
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
    // Active reports, or reports still waiting for (or retrying) their on-site photo. Reports a
    // moderator hid are never reactivated here.
    const owned = { _id: req.params.id, userId: req.user._id, clientReportId, $or: [{ isActive: true }, { 'metadata.evidence.status': { $in: ['awaiting_capture', 'evidence_rejected'] } }] };
    const current = await Incident.findOne(owned).lean();
    if (!current) return res.status(404).json({ error: 'Report not available for attachment updates.' });
    const evidence = {};
    if (current.metadata?.evidence?.required) {
      const { captureProblem } = require('../domain/evidence');
      const images = uploads.filter(row => row.mime?.startsWith('image/'));
      const problems = images.map(row => captureProblem(row.capture, current, { uploadedAt: row.createdAt }));
      const valid = images.find((row, index) => !problems[index]);
      if (!valid) {
        const reason = problems.find(Boolean) || 'An on-site photo taken with the in-app camera is required.';
        await Incident.updateOne({ _id: current._id }, { $set: { 'metadata.evidence.status': 'evidence_rejected', 'metadata.evidence.reason': reason } });
        return res.status(422).json({ error: reason, evidenceRequired: true });
      }
      Object.assign(evidence, { isActive: true, 'metadata.evidence.status': 'captured', 'metadata.evidence.reason': null,
        'metadata.evidence.capturedAt': valid.capture.capturedAt, 'metadata.evidence.accuracy': valid.capture.accuracy });
    }
    const incident = await Incident.findOneAndUpdate(owned, { mediaUrls: receipts.map(row => row.url), mediaMeta: receipts, mediaPending: false, ...evidence }, { returnDocument: 'after' });
    if (!incident) return res.status(404).json({ error: 'Report not available for attachment updates.' });
    await Upload.updateMany({ _id: { $in: uploadIds } }, { attachedAt: new Date() });
    // A report published by its evidence is new to everyone else; others get an update.
    if (current.isActive) await require('../sockets/incidentEvents').emitIncident(req.io, 'update_incident', { id: incident._id }, incident.location);
    else await require('../sockets/incidentEvents').emitIncident(req.io, 'new_incident', incident.toJSON());
    res.json({ incident });
    // Identical bytes already attached to a different report suggest a recycled photo.
    // This runs after the response, so failures are logged rather than passed to Express.
    Upload.exists({ sha256: { $in: uploads.map(u => u.sha256) }, reportId: { $ne: clientReportId }, status: 'uploaded' })
      .then(reused => require('../controllers/incidentController').assessIncident(req.io, incident, { mediaUrls: receipts.map(r => r.url), mediaMeta: receipts, extraReasons: reused ? ['reused_image'] : [] }))
      .catch(error => console.error('Attachment assessment unavailable:', error.name));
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
