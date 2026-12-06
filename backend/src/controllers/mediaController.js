const multer = require('multer');
const { matchesMime } = require('../domain/media');
const { uploadMedia, moderateContent, getThumbnailUrl, getLowResUrl, isConfigured } = require('../services/cloudinary.service');
const { extractExifMetadata } = require('../utils/exif');

const ALLOWED_MIME = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif',
  'video/mp4', 'video/quicktime', 'video/webm', 'audio/webm', 'audio/ogg', 'audio/mpeg', 'audio/mp4',
];

const storage = multer.memoryStorage();

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (_, file, cb) => cb(null, ALLOWED_MIME.includes(file.mimetype)),
});

const uploadFiles = async (req, res) => {
  try {
    if (!req.files?.length) return res.status(400).json({ error: 'No files uploaded' });

    if (req.files.reduce((sum, file) => sum + file.size, 0) > 25 * 1024 * 1024 || req.files.some(file => !matchesMime(file.buffer, file.mimetype))) return res.status(400).json({ error: 'Attachment contents do not match their type, or exceed 25 MB total.' });

    if (!isConfigured()) return res.status(503).json({ error: 'Media upload is not configured. Attachments remain on your device.' });

    const results = await Promise.all(
      req.files.map(async (file) => {
        const isAudio = file.mimetype.startsWith('audio/');
        const isVideo = file.mimetype.startsWith('video/');
        const exif = isVideo ? null : extractExifMetadata(file.buffer);
        const result = await uploadMedia(file.buffer, {
          resource_type: isVideo || isAudio ? 'video' : 'image',
          ...(isVideo && {
            eager: [{ format: 'jpg', transformation: [{ width: 600, crop: 'scale' }] }],
            eager_async: true,
          }),
        });

        const [moderation] = await Promise.all([moderateContent(result.secure_url)]);
        const thumbnail = getThumbnailUrl(result.secure_url, isVideo ? 'video' : 'image');
        const lowRes = getLowResUrl(result.secure_url);

        return {
          url: result.secure_url,
          thumbnail,
          lowRes,
          type: isAudio ? 'audio' : isVideo ? 'video' : 'image',
          width: result.width,
          height: result.height,
          format: result.format,
          bytes: result.bytes,
          isSensitive: moderation.safe !== true,
          moderationStatus: moderation.status,
          publicId: result.public_id,
          exif,
        };
      })
    );

    res.json({ urls: results });
  } catch (err) {
    console.error('Media upload error:', err);
    res.status(500).json({ error: 'Upload failed', detail: err.message });
  }
};

module.exports = { upload, uploadFiles };
