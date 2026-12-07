const express = require('express');
const crypto = require('node:crypto');
const rateLimit = require('express-rate-limit');
const { authenticateReport } = require('../middleware/reportSync');
const { Upload, Chunk, Quota } = require('../models/mediaUpload');
const { uuid } = require('../domain/safety');
const { matchesMime, imageDimensions, acceptableImage } = require('../domain/media');
const { extractExifMetadata } = require('../utils/exif');
const { parseCapture } = require('../domain/evidence');
// EXIF dates have no time zone, so only a gap well beyond any zone offset marks an older photo.
const EXIF_EARLIER_LIMIT_MS = 15 * 3600000;
const cloud = require('../services/cloudinary.service');
const PART_SIZE = 256 * 1024, MAX_BYTES = 10 * 1024 * 1024;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');
const supported = /^(image\/(jpeg|png|webp)|video\/(mp4|webm|quicktime)|audio\/(webm|ogg|mpeg|mp4))$/;
const publicState = row => ({ id: String(row._id), partSize: PART_SIZE, parts: row.parts, status: row.status, receipt: row.receipt || null });

function createUploadRouter(provider = cloud) {
  const router = express.Router();
  router.use(authenticateReport, rateLimit({ windowMs: 60000, limit: 180, standardHeaders: true, legacyHeaders: false }));
  router.post('/', async (req, res, next) => {
    try {
      const { reportId, fileId, name, mime, bytes, sha256 } = req.body;
      const capture = req.body.capture === undefined ? null : parseCapture(req.body.capture);
      if (req.body.capture !== undefined && (!capture || !mime?.startsWith('image/'))) return res.status(400).json({ error: 'Invalid camera capture details.' });
      if (!uuid(reportId) || !uuid(fileId) || typeof name !== 'string' || name.length > 160 || !supported.test(mime) || !Number.isInteger(bytes) || bytes < 1 || bytes > MAX_BYTES || !/^[a-f0-9]{64}$/.test(sha256 || '')) return res.status(400).json({ error: 'Invalid attachment metadata.' });
      let row = await Upload.findOne({ userId: req.user._id, reportId, fileId });
      if (row) {
        if (row.sha256 !== sha256 || row.bytes !== bytes || row.mime !== mime) return res.status(409).json({ error: 'Attachment ID already has different content.' });
        if (row.expiresAt <= new Date()) return res.status(410).json({ error: 'Upload expired. Review and retry the report.' });
        return res.json(publicState(row));
      }
      if (await Upload.countDocuments({ userId: req.user._id, reportId }) >= 5) return res.status(422).json({ error: 'Maximum five attachments per report.' });
      // A fixed daily reservation bounds storage even across concurrent requests and process restarts.
      const quotaId = `${req.user._id}:${new Date().toISOString().slice(0, 10)}`;
      try { await Quota.updateOne({ _id: quotaId }, { $setOnInsert: { used: 0, expiresAt: new Date(Date.now() + 2 * 86400000) } }, { upsert: true }); } catch (error) { if (error.code !== 11000) throw error; }
      const reserved = await Quota.findOneAndUpdate({ _id: quotaId, used: { $lte: 50 * 1024 * 1024 - bytes } }, { $inc: { used: bytes } });
      if (!reserved) return res.status(429).json({ error: 'Daily attachment allowance reached. Your local files are retained.' });
      const reportQuota = `report:${req.user._id}:${reportId}`;
      try { await Quota.updateOne({ _id: reportQuota }, { $setOnInsert: { used: 0, files: 0, expiresAt: new Date(Date.now() + 2 * 86400000) } }, { upsert: true }); } catch (error) { if (error.code !== 11000) throw error; }
      const reportReserved = await Quota.findOneAndUpdate({ _id: reportQuota, used: { $lte: 25 * 1024 * 1024 - bytes }, files: { $lt: 5 } }, { $inc: { used: bytes, files: 1 } });
      if (!reportReserved) { await Quota.updateOne({ _id: quotaId }, { $inc: { used: -bytes } }); return res.status(422).json({ error: 'Report attachment allowance reached.' }); }
      try {
        row = await Upload.create({ userId: req.user._id, reportId, fileId, name, mime, bytes, sha256, ...(capture && { capture }), parts: Math.ceil(bytes / PART_SIZE), publicId: `geoguard/resumable/${hash(`${req.user._id}:${reportId}:${fileId}`)}`, expiresAt: new Date(Date.now() + 86400000) });
      } catch (error) {
        await Quota.updateOne({ _id: quotaId }, { $inc: { used: -bytes } });
        await Quota.updateOne({ _id: reportQuota }, { $inc: { used: -bytes, files: -1 } });
        if (error.code !== 11000) throw error;
        row = await Upload.findOne({ userId: req.user._id, reportId, fileId });
        if (!row || row.sha256 !== sha256) return res.status(409).json({ error: 'Conflicting attachment metadata.' });
      }
      return res.status(201).json(publicState(row));
    } catch (error) { next(error); }
  });
  router.use('/:id', async (req, res, next) => {
    if (!/^[a-f0-9]{24}$/i.test(req.params.id)) return res.sendStatus(404);
    try {
      req.upload = await Upload.findOne({ _id: req.params.id, userId: req.user._id });
      if (!req.upload) return res.sendStatus(404);
      if (req.reportSync && req.upload.reportId !== req.reportId) return res.sendStatus(403);
      if (req.upload.expiresAt <= new Date()) return res.status(410).json({ error: 'Upload expired. Local attachment remains available.' });
      next();
    } catch (error) { next(error); }
  });
  router.get('/:id', async (req, res, next) => {
    try { res.json({ ...publicState(req.upload), received: (await Chunk.find({ uploadId: req.upload._id }).select('index').lean()).map(part => part.index) }); } catch (error) { next(error); }
  });
  router.put('/:id/parts/:index', express.raw({ type: 'application/octet-stream', limit: PART_SIZE }), async (req, res, next) => {
    try {
      const row = req.upload, index = Number(req.params.index), expected = index === row.parts - 1 ? row.bytes - index * PART_SIZE : PART_SIZE;
      if (!Number.isInteger(index) || index < 0 || index >= row.parts || !Buffer.isBuffer(req.body) || req.body.length !== expected) return res.status(400).json({ error: 'Invalid attachment chunk.' });
      if (row.status !== 'pending') return res.status(409).json({ error: 'Upload is already finalizing or complete.' });
      const digest = hash(req.body);
      let part = await Chunk.findOne({ uploadId: row._id, index });
      if (!part) {
        try { part = await Chunk.create({ uploadId: row._id, index, data: req.body, sha256: digest, expiresAt: row.expiresAt }); }
        catch (error) { if (error.code !== 11000) throw error; part = await Chunk.findOne({ uploadId: row._id, index }); }
      }
      if (part.sha256 !== digest) return res.status(409).json({ error: 'Chunk has conflicting content.' });
      return res.json({ received: index });
    } catch (error) { next(error); }
  });
  router.post('/:id/complete', async (req, res, next) => {
    const row = req.upload;
    try {
      if (row.status === 'uploaded') return res.json({ receipt: row.receipt });
      if (!provider.isConfigured()) return res.status(503).json({ error: 'Media provider is unavailable. Uploaded chunks and local files are retained.' });
      const claimed = await Upload.findOneAndUpdate({ _id: row._id, $or: [{ status: 'pending' }, { status: 'uploading', leaseUntil: { $lte: new Date() } }] }, { status: 'uploading', leaseUntil: new Date(Date.now() + 120000), expiresAt: new Date(Date.now() + 30 * 86400000) }, { returnDocument: 'before' });
      if (!claimed) return res.status(425).json({ error: 'Attachment is being finalized. Retry shortly.' });
      let result, serverExif = null;
      try {
        // A deterministic provider ID allows recovery after a lost completion response or process crash.
        if (claimed.status === 'uploading') result = await provider.findMedia(row.publicId, row.mime);
        if (!result) {
          const parts = await Chunk.find({ uploadId: row._id }).sort({ index: 1 }).lean();
          if (parts.length !== row.parts) { await Upload.updateOne({ _id: row._id }, { status: 'pending', leaseUntil: null }); return res.status(409).json({ error: 'Attachment chunks are incomplete.' }); }
          const buffer = Buffer.concat(parts.map(part => Buffer.isBuffer(part.data) ? part.data : Buffer.from(part.data.buffer)));
          if (buffer.length !== row.bytes || hash(buffer) !== row.sha256 || !matchesMime(buffer, row.mime)) { await Upload.updateOne({ _id: row._id }, { status: 'pending', leaseUntil: null }); return res.status(422).json({ error: 'Attachment content failed validation.' }); }
          // Corrupt, tiny or absurdly large images are rejected before they reach storage.
          if (row.mime.startsWith('image/') && !acceptableImage(imageDimensions(buffer, row.mime))) { await Upload.updateOne({ _id: row._id }, { status: 'pending', leaseUntil: null }); return res.status(422).json({ error: 'Image is unreadable or its dimensions are outside 64–16384 pixels.' }); }
          if (row.mime.startsWith('image/')) serverExif = extractExifMetadata(buffer);
          // A "camera capture" whose own EXIF says it was taken much earlier is a recycled photo.
          const exifTime = serverExif?.timestamp ? Date.parse(serverExif.timestamp) : NaN;
          if (row.capture && Number.isFinite(exifTime) && exifTime < new Date(row.capture.capturedAt).getTime() - EXIF_EARLIER_LIMIT_MS) { await Upload.updateOne({ _id: row._id }, { status: 'pending', leaseUntil: null }); return res.status(422).json({ error: 'This photo was taken earlier. Take a new photo with the in-app camera.' }); }
          try { result = await provider.uploadMedia(buffer, { folder: '', public_id: row.publicId, overwrite: false, resource_type: /^(video|audio)\//.test(row.mime) ? 'video' : 'image', timeout: 15000 }); }
          catch (error) { result = await provider.findMedia(row.publicId, row.mime).catch(() => null); if (!result) throw error; }
        }
        const receipt = { url: result.secure_url, publicId: result.public_id, bytes: result.bytes, type: row.mime.startsWith('audio/') ? 'audio' : row.mime.startsWith('video/') ? 'video' : 'image', isSensitive: true, moderationStatus: 'unreviewed',
          // EXIF read here from the original bytes is the only EXIF image verification trusts.
          ...(serverExif?.hasExif && { exif: { lat: serverExif.lat ?? null, lng: serverExif.lng ?? null, timestamp: serverExif.timestamp ?? null }, exifSource: 'server' }) };
        await Upload.updateOne({ _id: row._id }, { status: 'uploaded', receipt, leaseUntil: null });
        await Chunk.deleteMany({ uploadId: row._id });
        return res.json({ receipt });
      } catch {
        // Keep the lease/state for ambiguous provider results; a later attempt resolves the provider ID first.
        return res.status(503).json({ error: 'Attachment completion was not confirmed. Retry will recover its provider receipt.' });
      }
    } catch (error) { next(error); }
  });
  return router;
}
module.exports = { createUploadRouter, PART_SIZE };
