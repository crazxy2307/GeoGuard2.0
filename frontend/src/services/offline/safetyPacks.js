import { put, list, remove, storageInfo } from './database.js';
import { distanceM, incidentActive, validLocation } from '../../domain/safety.js';
export async function savePack(owner, region, records, { radius, name, route, regions = [region] } = {}) {
  if (!validLocation(region) || !Number.isFinite(radius) || radius < 1 || radius > 50) throw new Error('Choose a region and radius from 1–50 km.');
  const createdAt = Date.now();
  const pack = {
    name: name || 'Saved region', region, regions, radius, route: route || null,
    records: records.filter(i => regions.some(region => distanceM(region, i) <= radius * 1000)),
    createdAt, expiresAt: createdAt + 6 * 3600000,
    guidelines: 'Cached reports may be outdated. Avoid known hazards; contact local emergency services when needed. No reports does not establish safety.',
  };
  pack.bytes = new Blob([JSON.stringify(pack)]).size;
  const info = await storageInfo();
  if (info.quota && info.quota - info.usage < pack.bytes * 1.2) throw new Error('Not enough offline storage. Delete an older pack.');
  const id = crypto.randomUUID();
  await put('safetyPacks', owner, id, pack);
  return { ...pack, id };
}
export const getPacks = owner => list('safetyPacks', owner);
export const deletePack = (owner, id) => remove('safetyPacks', owner, id);
export const activePackRecords = (packs, location, now = Date.now()) => {
  const records = new Map();
  for (const pack of packs) if (pack.expiresAt > now && (pack.regions || [pack.region]).some(region => distanceM(region, location) <= pack.radius * 1000)) for (const i of pack.records) if (incidentActive(i, now)) records.set(String(i.id || i._id), i);
  return [...records.values()];
};

// A bounded union of regions along existing route geometry; never downloads map tiles.
export function routeRegions(route, radiusKm) {
  const coordinates = route?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) throw new Error('Choose a route before downloading its corridor.');
  const spacing = Math.max(200, radiusKm * 1000 - 1600), regions = [];
  const add = point => {
    const region = { lng: Number(point.lng.toFixed(2)), lat: Number(point.lat.toFixed(2)) };
    if (!regions.some(p => p.lat === region.lat && p.lng === region.lng)) regions.push(region);
    if (regions.length > 40) throw new Error('This route needs more than 40 regions. Save shorter route segments or choose a larger radius.');
  };
  let previous = { lng: coordinates[0][0], lat: coordinates[0][1] };
  if (!validLocation(previous)) throw new Error('Invalid route coordinates.');
  add(previous);
  let sinceLast = 0;
  for (const [lng, lat] of coordinates.slice(1)) {
    const point = { lat, lng };
    if (!validLocation(point)) throw new Error('Invalid route coordinates.');
    const length = distanceM(previous, point), segments = Math.ceil(length / spacing);
    if (segments > 10000) throw new Error('Choose a shorter regional route.');
    for (let step = 1; step <= segments; step++) {
      sinceLast += length / segments;
      if (sinceLast >= spacing) { const fraction = step / segments; add({ lat: previous.lat + (lat - previous.lat) * fraction, lng: previous.lng + (lng - previous.lng) * fraction }); sinceLast = 0; }
    }
    previous = point;
  }
  add(previous);
  return regions;
}
export async function downloadRoutePack(owner, route, radius, fetchRegion, name) {
  const regions = routeRegions(route, radius), records = new Map();
  for (const region of regions) {
    const result = await fetchRegion(region, radius);
    if (!result) throw new Error('Account changed; download cancelled.');
    for (const incident of result.records) records.set(String(incident.id || incident._id), incident);
  }
  return savePack(owner, regions[0], [...records.values()], { radius, route, name: name || 'Route corridor', regions });
}
