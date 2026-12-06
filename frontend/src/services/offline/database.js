// Browser persistence adapter. Domain services do not depend on IndexedDB or Zustand.
export const STORES = ['incidents', 'riskZones', 'emergencyPlaces', 'savedRoutes', 'pendingReports', 'pendingMedia', 'alertHistory', 'syncMetadata', 'safetyPacks', 'userPreferences'];
let opened;
export function openDatabase() {
  if (opened) return opened;
  opened = new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) { reject(new Error('Offline storage is unavailable in this browser.')); return; }
    const request = indexedDB.open('geoguard-offline', 1);
    request.onupgradeneeded = () => {
      for (const store of STORES) if (!request.result.objectStoreNames.contains(store)) {
        request.result.createObjectStore(store, { keyPath: 'key' }).createIndex('owner', 'owner');
      }
    };
    request.onerror = () => { opened = null; reject(request.error); };
    request.onblocked = () => { opened = null; reject(new Error('Close older GeoGuard tabs to upgrade offline storage.')); };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opened = null; };
      resolve(db);
    };
  });
  return opened;
}
export async function transaction(stores, mode, perform) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result;
    try { result = perform(tx); } catch (error) { tx.abort(); reject(error); return; }
    tx.oncomplete = () => resolve(typeof result === 'function' ? result() : result);
    tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not save data. Free storage and retry; keep this form open.'));
  });
}
export const keyFor = (owner, id) => JSON.stringify([owner, id]);
export const put = (store, owner, id, value) => transaction([store], 'readwrite', tx => { tx.objectStore(store).put({ ...value, key: keyFor(owner, id), owner, id }); });
export const remove = (store, owner, id) => transaction([store], 'readwrite', tx => { tx.objectStore(store).delete(keyFor(owner, id)); });
export const get = (store, owner, id) => transaction([store], 'readonly', tx => { const r = tx.objectStore(store).get(keyFor(owner, id)); return () => r.result; });
export const list = (store, owner) => transaction([store], 'readonly', tx => { const r = tx.objectStore(store).index('owner').getAll(owner); return () => r.result; });
export async function clearOwner(owner, { keepReports = true } = {}) {
  const stores = STORES.filter(s => !keepReports || !['pendingReports', 'pendingMedia'].includes(s));
  await transaction(stores, 'readwrite', tx => {
    for (const store of stores) {
      const r = tx.objectStore(store).index('owner').openCursor(IDBKeyRange.only(owner));
      r.onsuccess = () => { const cursor = r.result; if (cursor) { if (!(keepReports && store === 'userPreferences' && cursor.value.id === 'report-draft')) cursor.delete(); cursor.continue(); } };
    }
  });
}
export async function applyPage(owner, region, changes, cursor, reset = false, revision = 0, expectedCursor) {
  return transaction(['incidents', 'syncMetadata'], 'readwrite', tx => {
    let applied = false;
    const metadata = tx.objectStore('syncMetadata'), request = metadata.get(keyFor(owner, region));
    request.onsuccess = () => {
      const previous = request.result;
      // Concurrent tabs must rebase deltas on the cursor actually committed here.
      if (expectedCursor !== undefined && (previous?.cursor || null) !== expectedCursor) return;
      if (!reset && revision && previous?.revision > revision) return;
      const store = tx.objectStore('incidents'), rowsRequest = store.get(keyFor(owner, region));
      rowsRequest.onsuccess = () => {
        const rows = new Map((reset ? [] : rowsRequest.result?.records || []).map(row => [String(row.id || row._id), row]));
        for (const change of changes) {
          const id = String(change.id || change._id);
          if (change.deleted) rows.delete(id); else rows.set(id, change);
        }
        store.put({ key: keyFor(owner, region), owner, id: region, records: [...rows.values()], updatedAt: Date.now() });
        if (cursor) metadata.put({ key: keyFor(owner, region), owner, id: region, cursor, revision, updatedAt: Date.now() });
        applied = true;
      };
    };
    return () => applied;
  });
}
export async function storageInfo() {
  const estimate = await navigator.storage?.estimate?.();
  return { usage: estimate?.usage, quota: estimate?.quota, persistent: await navigator.storage?.persisted?.() || false };
}
