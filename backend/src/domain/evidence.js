// On-site photo evidence for categories where a live photo is both feasible and useful.
// Fire and crime are deliberately excluded by default: asking someone to photograph a fire or an
// offender can put them at risk, and those reports must never be blocked on a photo.
// GPS fixes and capture metadata come from the device; they raise the bar against recycled
// photos but cannot prove physical presence (mock locations and modified clients remain possible).
const list = value => String(value || '').split(',').map(item => item.trim()).filter(Boolean);
const number = (value, fallback) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;

function evidencePolicy(env = process.env) {
  return {
    categories: env.LIVE_EVIDENCE_CATEGORIES === undefined ? ['accident', 'hazard', 'infrastructure'] : list(env.LIVE_EVIDENCE_CATEGORIES),
    radiusM: number(env.EVIDENCE_RADIUS_M, 250),            // photo position ↔ reported position
    maxAccuracyM: number(env.EVIDENCE_MAX_ACCURACY_M, 100),  // GPS uncertainty allowed at capture
    maxFixAgeMs: number(env.EVIDENCE_MAX_FIX_AGE_MS, 120000), // GPS fix age at the moment of capture
    captureWindowMs: number(env.EVIDENCE_CAPTURE_WINDOW_MS, 15 * 60000), // capture ↔ report time
  };
}
const requiresEvidence = (category, policy = evidencePolicy()) => policy.categories.includes(category);

const distanceM = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
};

// Shape check for capture metadata sent with an upload; returns a normalised object or null.
function parseCapture(value) {
  if (!value || typeof value !== 'object') return null;
  const capturedAt = Date.parse(value.capturedAt), fixAt = Date.parse(value.fixAt);
  const lat = Number(value.lat), lng = Number(value.lng), accuracy = Number(value.accuracy);
  if (!Number.isFinite(capturedAt) || !Number.isFinite(fixAt) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180 || !Number.isFinite(accuracy) || accuracy < 0) return null;
  if (value.source !== 'camera') return null;
  return { source: 'camera', capturedAt: new Date(capturedAt), fixAt: new Date(fixAt), lat, lng, accuracy };
}

// Returns null when the capture is acceptable evidence for the incident, otherwise the reason.
function captureProblem(capture, incident, { uploadedAt = new Date(), now = Date.now(), policy = evidencePolicy() } = {}) {
  if (!capture) return 'Photo was not taken with the in-app camera.';
  const reportedAt = new Date(incident.reportedAt || incident.createdAt).getTime();
  const capturedAt = new Date(capture.capturedAt).getTime();
  if (capturedAt > now + 60000 || capturedAt > new Date(uploadedAt).getTime() + 60000) return 'Capture time is in the future.';
  if (Math.abs(capturedAt - reportedAt) > policy.captureWindowMs) return 'Photo was not taken around the time of the report.';
  if (capture.accuracy > policy.maxAccuracyM) return `Location accuracy at capture (±${Math.round(capture.accuracy)} m) is worse than ±${policy.maxAccuracyM} m.`;
  if (Math.abs(capturedAt - new Date(capture.fixAt).getTime()) > policy.maxFixAgeMs) return 'Location fix was stale when the photo was taken.';
  const [lng, lat] = incident.location?.coordinates || [];
  const distance = distanceM({ lat: capture.lat, lng: capture.lng }, { lat, lng });
  if (distance > policy.radiusM) return `Photo was taken ${Math.round(distance)} m from the reported location (limit ${policy.radiusM} m).`;
  return null;
}

module.exports = { evidencePolicy, requiresEvidence, parseCapture, captureProblem, distanceM };
