import { transaction, keyFor } from './database.js';
export async function claimAlert(owner, id, channel, now = Date.now()) {
  return transaction(['alertHistory'], 'readwrite', tx => {
    let receipt = null;
    const store = tx.objectStore('alertHistory'), request = store.get(keyFor(owner, id));
    request.onsuccess = () => {
      if (request.result?.lastAt > now - 300000) return;
      receipt = { key: keyFor(owner, id), owner, id, channel, lastAt: now, claimId: crypto.randomUUID() };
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
