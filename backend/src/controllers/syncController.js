const crypto = require('node:crypto');
const Incident = require('../models/incident');
const Snapshot = require('../models/syncSnapshot');
const RegionRevision = require('../models/regionRevision');
const { uuid, coordinates, publicIncident, diffSnapshot } = require('../domain/safety');
const PAGE_SIZE = 100;
async function syncIncidents(req, res) {
  try {
    const { lat, lng, cursor, pageToken } = req.query;
    const radius = Number(req.query.radius ?? 10);
    if (!coordinates(lat, lng) || !Number.isFinite(radius) || radius < 1 || radius > 50) return res.status(400).json({ error: 'Valid coordinates and radius 1–50 km required.' });
    const region = `${Number(lat).toFixed(2)}:${Number(lng).toFixed(2)}:${radius}`;
    let snapshot, offset = 0;
    if (pageToken) {
      const parts = String(pageToken).split('.');
      if (parts.length !== 2 || !uuid(parts[0]) || !/^\d{1,5}$/.test(parts[1])) return res.status(400).json({ error: 'Invalid page token.' });
      snapshot = await Snapshot.findById(parts[0]).lean();
      offset = Number(parts[1]);
      if (!snapshot || snapshot.region !== region || new Date(snapshot.expiresAt) <= new Date()) return res.status(410).json({ error: 'Snapshot expired. Refresh this region.' });
    } else {
      let previous;
      if (cursor) {
        if (!uuid(cursor)) return res.status(400).json({ error: 'Invalid cursor.' });
        previous = await Snapshot.findById(cursor).lean();
        if (!previous || previous.region !== region || new Date(previous.expiresAt) <= new Date()) return res.status(410).json({ error: 'Cursor expired or region changed. Request a fresh snapshot.' });
      }
      const increment = () => RegionRevision.findOneAndUpdate({ _id: region }, { $inc: { revision: 1 }, $set: { expiresAt: new Date(Date.now() + 86400000) } }, { upsert: true, returnDocument: 'after' });
      let sequence;
      try { sequence = await increment(); } catch (error) { if (error.code !== 11000) throw error; sequence = await increment(); }
      // A materialized revision catches legacy TTL deletes and all existing moderation paths.
      const rows = await Incident.find({
        isActive: true, isFake: { $ne: true }, activeUntil: { $gt: new Date() },
        location: { $geoWithin: { $centerSphere: [[Number(lng), Number(lat)], radius / 6371] } },
      }).select('_id title category severity location isActive isVerified isFake metadata.needsReview activeUntil expiresAt createdAt updatedAt locationAccuracy upvotes downvotes confirmCount commentCount').sort({ _id: 1 }).limit(2001).lean();
      if (rows.length > 2000) return res.status(422).json({ error: 'Region contains too many reports. Choose a smaller radius.' });
      const records = rows.map(publicIncident);
      snapshot = await Snapshot.create({ _id: crypto.randomUUID(), region, records,
        changes: diffSnapshot(previous?.records || [], records), reset: !previous, revision: sequence.revision,
        expiresAt: new Date(Date.now() + 30 * 60000),
      });
    }
    if (offset > snapshot.changes.length) return res.status(400).json({ error: 'Invalid page offset.' });
    const end = offset + PAGE_SIZE, hasMore = end < snapshot.changes.length;
    res.set('Cache-Control', 'no-store');
    return res.json({ changes: snapshot.changes.slice(offset, end), cursor: snapshot._id,
      hasMore, nextPage: hasMore ? `${snapshot._id}.${end}` : null,
      revision: snapshot.revision, reset: snapshot.reset && offset === 0, generatedAt: snapshot.createdAt,
    });
  } catch { return res.status(500).json({ error: 'Regional synchronization failed.' }); }
}
module.exports = { syncIncidents };
