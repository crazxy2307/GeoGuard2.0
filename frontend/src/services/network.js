import { classifyConnection } from '../domain/safety.js';
const listeners = new Set();
let samples = [], quality = globalThis.navigator?.onLine === false ? 'offline' : 'checking', candidate, votes = 0;
export function recordRequest(ok, ms) {
  samples = [...samples.slice(-5), { ok, ms }];
  const next = classifyConnection(samples, navigator.onLine);
  if (next === candidate) votes++; else { candidate = next; votes = 1; }
  if (next === 'offline' || votes >= 2 || quality === 'checking') { quality = next; listeners.forEach(fn => fn(quality)); }
}
export function getConnection() { return quality; }
export function subscribeConnection(fn) { listeners.add(fn); fn(quality); return () => listeners.delete(fn); }
export function offlineEvent() { quality = 'offline'; listeners.forEach(fn => fn(quality)); }
