const Incident = require('../models/incident');

function relevant(region, location) {
  const [lng, lat] = location?.coordinates || [];
  if (!region || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  const r = Math.PI / 180, dLat = (lat - region.lat) * r, dLng = (lng - region.lng) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(region.lat * r) * Math.cos(lat * r) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))) <= region.radius;
}

async function emitIncident(io, event, payload, location) {
  if (!io) return;
  // Preserve legacy clients, while new clients receive only compact hints for their region.
  io.except('regional-sync').emit(event, payload);
  try {
    const point = location || payload.location || (await Incident.findById(payload.id || payload._id).select('location').lean())?.location;
    for (const socket of io.of('/').sockets.values()) {
      if (relevant(socket.data.region, point)) socket.emit('regional_incidents_changed', { id: String(payload.id || payload._id) });
    }
  } catch { /* Periodic HTTP reconciliation recovers a missed hint. */ }
}

module.exports = { emitIncident, relevant };
