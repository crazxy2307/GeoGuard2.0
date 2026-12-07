const crypto = require('node:crypto');
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
function coordinates(lat, lng) {
  if (lat === '' || lng === '' || lat == null || lng == null) return false;
  return Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180;
}
function publicIncident(record) {
  return {
    id: String(record._id || record.id), title: record.title, category: record.category,
    severity: record.severity, lat: record.location?.coordinates?.[1] ?? record.lat,
    lng: record.location?.coordinates?.[0] ?? record.lng, isActive: record.isActive,
    isVerified: record.isVerified === true, isFake: record.isFake === true,
    needsReview: record.metadata?.needsReview === true || record.needsReview === true,
    activeUntil: record.activeUntil, expiresAt: record.expiresAt, createdAt: record.createdAt,
    updatedAt: record.updatedAt, locationAccuracy: record.locationAccuracy ?? null,
    upvotes: record.upvotes ?? 0, downvotes: record.downvotes ?? 0,
    confirmCount: record.confirmCount ?? 0, commentCount: record.commentCount ?? 0,
  };
}
// User search text as a literal, case-insensitive pattern (never as regular-expression syntax).
const literalPattern = value => new RegExp(String(value).slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const fingerprint = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
function diffSnapshot(previous, current) {
  const before = new Map(previous.map(i => [i.id, fingerprint(i)]));
  const after = new Set(current.map(i => i.id));
  return [...current.filter(i => before.get(i.id) !== fingerprint(i)), ...previous.filter(i => !after.has(i.id)).map(i => ({ id: i.id, deleted: true }))];
}
function parseSmsQuery(body, now = Date.now()) {
  const match = /^GG CHECK (-?\d{1,3}(?:\.\d{1,8})?) (-?\d{1,3}(?:\.\d{1,8})?) ACC=(\d{1,5}|UNKNOWN) TS=(\d{13})$/.exec(String(body || '').trim());
  if (!match || !coordinates(match[1], match[2])) throw new Error('Use GG CHECK latitude longitude ACC=metres TS=timestamp');
  const timestamp = Number(match[4]);
  if (timestamp > now + 60000 || timestamp < now - 3600000) throw new Error('Location timestamp must be within the last hour.');
  return { lat: Number(match[1]), lng: Number(match[2]), accuracy: match[3] === 'UNKNOWN' ? null : Number(match[3]), timestamp };
}
module.exports = { uuid, coordinates, literalPattern, publicIncident, diffSnapshot, fingerprint, parseSmsQuery };
