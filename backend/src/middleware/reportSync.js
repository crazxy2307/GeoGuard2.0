const crypto = require('node:crypto');
const { authenticate } = require('./auth');
const Grant = require('../models/reportSyncGrant');
const User = require('../models/user');
const { uuid } = require('../domain/safety');
const digest = value => crypto.createHash('sha256').update(value).digest('hex');
async function authenticateReport(req, res, next) {
  const header = req.get('Authorization') || '';
  if (!header.startsWith('ReportSync ')) return authenticate(req, res, next);
  const token = header.slice(11), reportId = req.body?.clientReportId || req.body?.reportId || req.get('X-Report-Id');
  if (!/^[a-f0-9]{64}$/.test(token) || !uuid(reportId)) return res.status(401).json({ error: 'Invalid background report authorization.' });
  try {
    const grant = await Grant.findOne({ tokenHash: digest(token), expiresAt: { $gt: new Date() } }).lean();
    const user = grant && await User.findOne({ _id: grant.userId, isActive: true }).select('_id name role');
    if (!user) return res.status(401).json({ error: 'Background authorization expired. Open GeoGuard and sign in to retry.' });
    req.user = user; req.reportSync = true; req.reportId = reportId;
    next();
  } catch (error) { next(error); }
}
module.exports = { authenticateReport, digest };
