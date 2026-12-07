const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  reportId: { type: String, required: true }, fileId: { type: String, required: true },
  name: String, mime: String, bytes: Number, sha256: String, parts: Number,
  publicId: String, status: { type: String, default: 'pending' }, receipt: mongoose.Schema.Types.Mixed,
  leaseUntil: Date, attachedAt: Date, expiresAt: Date,
  capture: mongoose.Schema.Types.Mixed, // in-app camera capture metadata (device-reported)
}, { timestamps: true });
schema.index({ userId: 1, reportId: 1, fileId: 1 }, { unique: true });
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
schema.index({ sha256: 1 }); // finds the same photo reused across reports
const chunk = new mongoose.Schema({ uploadId: { type: mongoose.Schema.Types.ObjectId, required: true }, index: Number, data: Buffer, sha256: String, expiresAt: Date });
chunk.index({ uploadId: 1, index: 1 }, { unique: true }); chunk.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const quota = new mongoose.Schema({ _id: String, used: { type: Number, default: 0 }, files: { type: Number, default: 0 }, expiresAt: Date });
quota.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
module.exports = { Upload: mongoose.model('MediaUpload', schema), Chunk: mongoose.model('MediaChunk', chunk), Quota: mongoose.model('MediaUploadQuota', quota) };
