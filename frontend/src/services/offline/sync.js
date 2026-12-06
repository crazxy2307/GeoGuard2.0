import { get, applyPage } from './database.js';
export const regionKey = ({ lat, lng }, radius) => `${Number(lat).toFixed(2)}:${Number(lng).toFixed(2)}:${radius}`;
export async function synchronize(owner, location, radius, { fetchPage, isCurrent }) {
  const region = regionKey(location, radius);
  for (let attempt = 0; attempt < 3; attempt++) {
    const metadata = await get('syncMetadata', owner, region);
    const baseCursor = metadata?.cursor || null;
    let cursor = metadata?.cursor, pageToken, reset = false, changes = [], final;
    for (let page = 0; page < 100; page++) {
      if (!isCurrent()) return;
      let result;
      try { result = await fetchPage({ lat: location.lat.toFixed(2), lng: location.lng.toFixed(2), radius, cursor, pageToken }); }
      catch (error) {
        if ([400, 410].includes(error.response?.status) && cursor && !pageToken) { cursor = undefined; continue; }
        throw error;
      }
      if (!Array.isArray(result.changes) || !result.cursor || result.hasMore && !result.nextPage) throw new Error('Invalid synchronization response.');
      if (pageToken && result.cursor !== final?.cursor) throw new Error('Snapshot changed during pagination.');
      reset ||= !!result.reset;
      changes.push(...result.changes);
      if (changes.length > 5000) throw new Error('Regional update is too large. Choose a smaller radius.');
      final = result;
      if (!result.hasMore) break;
      pageToken = result.nextPage;
    }
    if (!final || final.hasMore) throw new Error('Too many synchronization pages; retry.');
    if (!isCurrent()) return;
    // Commit the entire bounded snapshot delta and cursor in one transaction.
    // A dropped page or competing tab cannot leave partially applied records behind.
    const applied = await applyPage(owner, region, changes, final.cursor, reset, final.revision || 0, baseCursor);
    if (applied) return get('incidents', owner, region);
  }
  throw new Error('Another tab is updating this region. Retry shortly.');
}
