const { Upload, Chunk } = require('../models/mediaUpload');
const Incident = require('../models/incident');
const cloud = require('./cloudinary.service');
async function cleanupMedia(provider = cloud) {
  if (process.env.MEDIA_CLEANUP_ENABLED !== 'true' || !provider.isConfigured()) return;
  const cutoff = new Date(Date.now() - 7 * 86400000);
  const rows = await Upload.find({ attachedAt: null, status: { $in: ['uploaded', 'uploading'] }, updatedAt: { $lt: cutoff } }).limit(50);
  for (const row of rows) {
    if (!/^geoguard\/resumable\/[a-f0-9]{64}$/.test(row.publicId)) continue;
    const resource = row.receipt || await provider.findMedia(row.publicId, row.mime);
    if (resource && await Incident.exists({ mediaUrls: resource.url || resource.secure_url })) { row.attachedAt = new Date(); await row.save(); continue; }
    if (resource) await provider.deleteMedia(row.publicId, row.mime);
    await Chunk.deleteMany({ uploadId: row._id }); await Upload.deleteOne({ _id: row._id });
  }
}
module.exports = { cleanupMedia };
