const { geminiModelName } = require('./geminiModel');
const { withTimeout } = require('./aiTimeout');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { extractExifMetadata } = require('../utils/exif');

const IMAGE_VERIFICATION_THRESHOLD = Number(process.env.IMAGE_VERIFICATION_THRESHOLD || 0.50);
const EXIF_MAX_DISTANCE_KM = Number(process.env.EXIF_MAX_DISTANCE_KM || 30);

const haversineKm = (lng1, lat1, lng2, lat2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

const scoreExifDistance = (distanceKm) => {
  if (distanceKm === null || distanceKm === undefined) return null;
  if (distanceKm <= 2) return { score: 1.0, match: 'exif_verified' };
  if (distanceKm <= 10) return { score: 0.78, match: 'exif_nearby' };
  if (distanceKm <= EXIF_MAX_DISTANCE_KM) return { score: 0.45, match: 'exif_distant' };
  return { score: 0.05, match: 'exif_mismatch' };
};

const fetchImageForVision = async (url) => {
  const parsed = new URL(url), cloud = process.env.CLOUDINARY_CLOUD_NAME;
  if (!cloud || parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com' || parsed.username || parsed.password || !parsed.pathname.startsWith(`/${cloud}/`)) throw new Error('Unsupported assessment media origin');
  const response = await fetch(parsed, { redirect: 'error', signal: AbortSignal.timeout(8000) });
  const mimeType = response.headers.get('content-type')?.split(';')[0].trim();
  const limit = 5 * 1024 * 1024;
  if (!response.ok || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(mimeType) || Number(response.headers.get('content-length')) > limit) throw new Error('Unsupported assessment media');
  const reader = response.body.getReader(), chunks = []; let bytes = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    bytes += value.length;
    if (bytes > limit) { await reader.cancel(); throw new Error('Assessment media too large'); }
    chunks.push(value);
  }
  const buffer = Buffer.concat(chunks);
  return { buffer, base64Data: buffer.toString('base64'), mimeType };
};

const evaluateImageWithGemini = async ({
  category,
  title,
  description,
  location = {},
  exifDistanceKm = null,
  imagePayload,
}) => {
  if (!process.env.GEMINI_API_KEY || !imagePayload?.base64Data) return null;

  const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
  const model = genAI.getGenerativeModel({
    model: geminiModelName(),
    generationConfig: { responseMimeType: 'application/json' },
  });

  const locParts = [location.address, location.city, location.country].filter(Boolean);
  const locText = locParts.length
    ? `${locParts.join(', ')} (lat: ${location.lat ?? 'unknown'}, lng: ${location.lng ?? 'unknown'})`
    : `lat: ${location.lat ?? 'unknown'}, lng: ${location.lng ?? 'unknown'}`;

  const exifNote =
    exifDistanceKm !== null
      ? `EXIF GPS metadata was extracted and is ${exifDistanceKm.toFixed(2)} km from the reported location.`
      : 'No EXIF GPS coordinates are present in the image metadata.';

  const prompt = `
You are an expert fraud and geo-verification AI for a community safety incident mapping platform.
Reported incident:
- Category: "${category}"
- Title: "${title || ''}"
- Description: "${description || ''}"
- Reported Location: ${locText}
- ${exifNote}

Analyze the attached image carefully on BOTH visual authenticity and location consistency:
1. Visual Authenticity: Does the image depict an authentic real-world scene consistent with a "${category}" report, or is it a fake, meme, screenshot, stock photo, AI-generated image, or completely unrelated?
2. Location Consistency: Look for geographic/environmental clues (signage language/scripts, road markings, vehicle license plates, architecture, climate/weather, vegetation, terrain/coastline, urban vs rural cues). Does the scene visually contradict the reported location (${locText})? Note: if the image is a close-up without clear geographic clues, mark location_consistent=true with moderate location_confidence (e.g. 0.5). Only mark location_consistent=false when there is clear visual contradiction.

Respond strictly with JSON:
{
  "is_fake": boolean,
  "scene_matches_report": boolean,
  "visual_score": number (0.0 to 1.0),
  "location_consistent": boolean,
  "location_confidence": number (0.0 to 1.0),
  "observed_location_clues": [string, up to 4 short clues],
  "tags": [string, up to 5 descriptive tags of what is in the image],
  "reason": "brief explanation"
}
  `;

  const result = await withTimeout(model.generateContent([
    prompt,
    {
      inlineData: {
        data: imagePayload.base64Data,
        mimeType: imagePayload.mimeType || 'image/jpeg',
      },
    },
  ]));

  const text = result.response.text();
  return JSON.parse(text);
};

/**
 * Location-aware Gemini image verification.
 * Combines EXIF GPS distance (when available from mediaMeta or raw buffer)
 * with Gemini Vision visual authenticity + environmental location consistency.
 */
const verifyIncidentImage = async ({
  category,
  title = '',
  description = '',
  mediaUrls = [],
  mediaMeta = [],
  location = {},
  imageFetcher = fetchImageForVision,
  visionEvaluator = evaluateImageWithGemini,
}) => {
  if (!mediaUrls.length && !mediaMeta.length) {
    return null;
  }

  const firstMeta = Array.isArray(mediaMeta) ? mediaMeta[0] : null;
  const targetUrl = mediaUrls[0] || firstMeta?.url;

  // Skip external vision check for placeholder demo URLs unless EXIF was supplied
  const isPlaceholder = typeof targetUrl === 'string' && targetUrl.includes('placehold.co');

  let imagePayload = null;
  if (targetUrl && !isPlaceholder) {
    try {
      imagePayload = await imageFetcher(targetUrl);
    } catch (err) {
      console.error('Image fetch for verification failed:', err.message);
    }
  }

  // EXIF counts as evidence only when the server extracted it from the uploaded bytes; client-supplied
  // metadata is ignored. Otherwise fall back to EXIF read from the fetched image.
  const metaExif = firstMeta?.exifSource === 'server' ? firstMeta.exif : null;
  const bufferExif = imagePayload?.buffer ? extractExifMetadata(imagePayload.buffer) : null;
  const exif =
    metaExif && (metaExif.lat != null || metaExif.timestamp)
      ? metaExif
      : bufferExif || { hasExif: false, lat: null, lng: null, timestamp: null };

  let exifDistanceKm = null;
  if (
    exif?.lat != null &&
    exif?.lng != null &&
    Number.isFinite(Number(location?.lat)) &&
    Number.isFinite(Number(location?.lng))
  ) {
    exifDistanceKm =
      Math.round(
        haversineKm(exif.lng, exif.lat, Number(location.lng), Number(location.lat)) * 100
      ) / 100;
  }

  const exifEval = scoreExifDistance(exifDistanceKm);

  let geminiRes = null;
  if (imagePayload && !isPlaceholder) {
    try {
      geminiRes = await visionEvaluator({
        category,
        title,
        description,
        location,
        exifDistanceKm,
        imagePayload,
      });
    } catch (err) {
      console.error('Gemini Vision verification error:', err.message);
    }
  }

  // Compute visual score
  let visualScore = 0.65; // neutral fallback when Gemini isn't reachable
  let tags = [];
  let visualClues = [];
  let reason = '';
  let geminiFake = false;
  let geminiLocMismatch = false;
  let geminiLocationScore = null;

  if (geminiRes) {
    geminiFake = geminiRes.is_fake === true || geminiRes.scene_matches_report === false;
    visualScore = clamp01(
      typeof geminiRes.visual_score === 'number'
        ? geminiRes.visual_score
        : geminiFake
          ? 0.15
          : 0.85
    );
    if (geminiFake) visualScore = Math.min(visualScore, 0.25);

    const locConf = clamp01(
      typeof geminiRes.location_confidence === 'number' ? geminiRes.location_confidence : 0.5
    );
    if (geminiRes.location_consistent === false) {
      geminiLocationScore = clamp01(1 - locConf * 0.85);
      if (locConf >= 0.75) geminiLocMismatch = true;
    } else {
      geminiLocationScore = clamp01(0.5 + 0.5 * locConf);
    }

    tags = Array.isArray(geminiRes.tags) ? geminiRes.tags.slice(0, 6) : [];
    visualClues = Array.isArray(geminiRes.observed_location_clues)
      ? geminiRes.observed_location_clues.slice(0, 4)
      : [];
    reason = geminiRes.reason || '';
  }

  // Compute combined location score (EXIF GPS + Gemini visual-location consistency)
  let locationScore = 0.6;
  let locationMatch = 'unverified';

  if (exifEval && geminiLocationScore !== null) {
    locationScore = clamp01(0.65 * exifEval.score + 0.35 * geminiLocationScore);
    locationMatch =
      exifEval.match === 'exif_mismatch' || geminiLocMismatch
        ? exifEval.match === 'exif_mismatch'
          ? 'exif_mismatch'
          : 'visual_mismatch'
        : exifEval.match;
  } else if (exifEval) {
    locationScore = exifEval.score;
    locationMatch = exifEval.match;
  } else if (geminiLocationScore !== null) {
    locationScore = geminiLocationScore;
    locationMatch = geminiRes.location_consistent === false ? 'visual_mismatch' : 'visual_consistent';
  }

  locationScore = Math.round(locationScore * 100) / 100;
  visualScore = Math.round(visualScore * 100) / 100;

  const combinedImageScore = Math.round((0.6 * visualScore + 0.4 * locationScore) * 100) / 100;
  const exifMismatch = exifDistanceKm !== null && exifDistanceKm > EXIF_MAX_DISTANCE_KM;

  // Without a vision result the image content was never examined: it is neither passed nor
  // rejected, but sent to review. The neutral fallback scores alone must not approve it.
  const assessed = Boolean(geminiRes);
  const isFake = Boolean(
    geminiFake || exifMismatch || geminiLocMismatch || (assessed && combinedImageScore < IMAGE_VERIFICATION_THRESHOLD)
  );
  const needsReview = isFake || !assessed;

  if (!reason) {
    if (!assessed && !exifMismatch) {
      reason = 'Image content could not be assessed automatically; queued for review.';
    } else if (exifMismatch) {
      reason = `Image EXIF GPS is ${exifDistanceKm} km away from reported location.`;
    } else if (geminiLocMismatch) {
      reason = 'Image visual surroundings contradict the reported location.';
    } else if (isFake) {
      reason = 'Image failed visual authenticity verification.';
    } else if (exifEval?.match === 'exif_verified') {
      reason = `Image verified visually and EXIF GPS matches within ${exifDistanceKm} km.`;
    } else {
      reason = 'Image appears consistent with the report and location.';
    }
  }

  return {
    is_fake: isFake,
    needs_review: needsReview,
    assessed,
    combined_image_score: combinedImageScore,
    threshold: IMAGE_VERIFICATION_THRESHOLD,
    visual_score: visualScore,
    location_score: locationScore,
    location_match: locationMatch,
    exif_distance_km: exifDistanceKm,
    exif_timestamp: exif?.timestamp || null,
    observed_location_clues: visualClues,
    tags,
    reason,
    source:
      geminiRes && exifEval
        ? 'gemini_vision+exif_location'
        : geminiRes
          ? 'gemini_vision+location_clues'
          : exifEval
            ? 'exif_location'
            : 'fallback',
  };
};

module.exports = {
  IMAGE_VERIFICATION_THRESHOLD,
  EXIF_MAX_DISTANCE_KM,
  haversineKm,
  verifyIncidentImage,
};
