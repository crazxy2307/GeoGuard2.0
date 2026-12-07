import { transaction, keyFor } from './database.js';
const COOLDOWN_MS = 300000;
// One record per account and incident, shared by push and in-app warnings. For danger zones it
// also remembers whether the person is inside: entering warns once, staying inside stays quiet,
// and only a clear exit (see geofenceExited) re-arms the warning, after the cooldown.
export async function claimAlert(owner, id, channel, now = Date.now(), { zone = false } = {}) {
  return transaction(['alertHistory'], 'readwrite', tx => {
    let receipt = null;
    const store = tx.objectStore('alertHistory'), request = store.get(keyFor(owner, id));
    request.onsuccess = () => {
      if (request.result?.lastAt > now - COOLDOWN_MS) return;
      if (zone && request.result?.inside) return;
      receipt = { key: keyFor(owner, id), owner, id, channel, lastAt: now, claimId: crypto.randomUUID(), ...(zone && { inside: true }) };
      store.put(receipt);
    };
    return () => receipt;
  });
}
export async function releaseAlert(receipt) {
  if (!receipt) return;
  await transaction(['alertHistory'], 'readwrite', tx => {
    const store = tx.objectStore('alertHistory'), request = store.get(receipt.key);
    request.onsuccess = () => { if (request.result?.claimId === receipt.claimId) store.delete(receipt.key); };
  });
}

// Records that the person has clearly left an incident's zone, so a later re-entry warns again.
export async function markZoneExited(owner, id) {
  await transaction(['alertHistory'], 'readwrite', tx => {
    const store = tx.objectStore('alertHistory'), request = store.get(keyFor(owner, id));
    request.onsuccess = () => { if (request.result?.inside) store.put({ ...request.result, inside: false }); };
  });
}
