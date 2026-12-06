import { clearOwner, get, put } from './database.js';
import { stopBackgroundReports } from './backgroundReports.js';
export async function retireSession(owner, token) {
  if (!owner || owner === 'guest') return;
  const active = await get('userPreferences', 'system', 'active-owner');
  if (active?.value === owner) await put('userPreferences', 'system', 'active-owner', { value: 'guest' });
  await stopBackgroundReports(owner);
  await clearOwner(owner, { keepReports: true });
  const base = (import.meta.env?.VITE_API_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, '');
  if (token && navigator.onLine !== false) await fetch(`${base}/api/report-sync/grant`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000), keepalive: true }).catch(() => {});
}
