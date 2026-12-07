export const EARTH_RADIUS_M = 6371000;
export function validLocation(location) {
  return !!location && Number.isFinite(location.lat) && Number.isFinite(location.lng) && Math.abs(location.lat) <= 90 && Math.abs(location.lng) <= 180;
}
export function distanceM(a, b) {
  if (!validLocation(a) || !validLocation(b)) return Infinity;
  const radians = value => value * Math.PI / 180;
  const lat = radians(b.lat - a.lat), lng = radians(b.lng - a.lng);
  const h = Math.sin(lat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(lng / 2) ** 2;
  return EARTH_RADIUS_M * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}
export function bearing(a, b) {
  const r = Math.PI / 180, d = (b.lng - a.lng) * r;
  return (Math.atan2(Math.sin(d) * Math.cos(b.lat * r), Math.cos(a.lat * r) * Math.sin(b.lat * r) - Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos(d)) / r + 360) % 360;
}
export function freshness(timestamp, now = Date.now(), maxAge = 120000) {
  const time = new Date(timestamp).getTime();
  if (!Number.isFinite(time) || time > now + 30000) return 'unknown';
  return now - time > maxAge ? 'stale' : 'fresh';
}
export function incidentActive(incident, now = Date.now()) {
  if (incident.deleted || incident.isActive === false || incident.isResolved || incident.isFake) return false;
  const expiry = incident.activeUntil || incident.expiresAt;
  // Unbounded incidents must not create indefinite local warnings.
  return !!expiry && Number.isFinite(Date.parse(expiry)) && Date.parse(expiry) > now;
}
export function geofence(incident, location, now = Date.now()) {
  if (!validLocation(location) || !incidentActive(incident, now) || freshness(location.timestamp, now) !== 'fresh') return null;
  const point = { lat: incident.lat ?? incident.location?.coordinates?.[1], lng: incident.lng ?? incident.location?.coordinates?.[0] };
  const distance = distanceM(location, point);
  const radius = incident.severity >= 4 ? 800 : incident.severity >= 3 ? 400 : 150;
  const accuracy = Number.isFinite(location.accuracy) && location.accuracy >= 0 ? location.accuracy : 1000;
  const incidentAccuracy = Math.max(0, Number(incident.locationAccuracy) || 0);
  if (distance > radius + accuracy + incidentAccuracy) return null;
  return { distance: Math.round(distance), uncertain: location.accuracy == null || accuracy > 100 || distance > radius, verified: incident.isVerified === true };
}
// True only when a fresh position is clearly beyond an incident's warning zone (or the incident
// ended). The 20% + 50 m margin stops GPS jitter at the boundary from re-triggering warnings.
export function geofenceExited(incident, location, now = Date.now()) {
  if (!incidentActive(incident, now)) return true;
  if (!validLocation(location) || freshness(location.timestamp, now) !== 'fresh') return false;
  const point = { lat: incident.lat ?? incident.location?.coordinates?.[1], lng: incident.lng ?? incident.location?.coordinates?.[0] };
  const radius = incident.severity >= 4 ? 800 : incident.severity >= 3 ? 400 : 150;
  const accuracy = Number.isFinite(location.accuracy) && location.accuracy >= 0 ? location.accuracy : 1000;
  const incidentAccuracy = Math.max(0, Number(incident.locationAccuracy) || 0);
  return distanceM(location, point) > (radius + accuracy + incidentAccuracy) * 1.2 + 50;
}
export function retryDelay(attempt, random = Math.random) { return Math.min(300000, 1000 * 2 ** Math.min(attempt, 9) * (0.8 + 0.4 * random())); }
export function classifyConnection(samples, online = true) {
  if (!online) return 'offline';
  if (!samples.length) return 'checking';
  const recent = samples.slice(-6), failures = recent.filter(s => !s.ok).length;
  if (failures === recent.length) return recent.length >= 2 ? 'unreachable' : 'weak';
  if (failures >= 2) return 'intermittent';
  if (failures || recent.some(s => s.ms > 2500)) return 'weak';
  return 'strong';
}
export function mergeChanges(records, changes) {
  const map = new Map(records.map(r => [String(r.id || r._id), r]));
  for (const record of changes) {
    const id = String(record.id || record._id);
    if (record.deleted) map.delete(id); else map.set(id, record);
  }
  return [...map.values()];
}
// Regional snapshots contain public metadata; keep hydrated descriptions/media in the open panel.
export function reconcileSelection(selected, records, authoritative = false) {
  if (!selected) return null;
  const row = records.find(record => String(record.id || record._id) === String(selected.id || selected._id));
  return row ? { ...selected, ...row } : authoritative ? null : selected;
}
