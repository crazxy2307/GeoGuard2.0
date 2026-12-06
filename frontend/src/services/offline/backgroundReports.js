import { get, put, remove } from './database.js';
export async function stopBackgroundReports(owner) {
  const active = await get('userPreferences', 'system', 'background-owner');
  if (active?.value === owner) await remove('userPreferences', 'system', 'background-owner');
  await remove('userPreferences', owner, 'background-grant');
}
export async function authorizeBackgroundReports(owner, token, base = '') {
  if (!navigator.serviceWorker || !token || owner === 'guest') return false;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.sync) return false;
  const preference = await get('userPreferences', owner, 'background-preference');
  if (!preference?.enabled) return false;
  let grant = await get('userPreferences', owner, 'background-grant');
  if (!grant || grant.expiresAt < Date.now() + 300000) {
    const response = await fetch(`${base}/api/report-sync/grant`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ consent: true }), signal: AbortSignal.timeout(10000), cache: 'no-store' });
    if (!response.ok) throw new Error('Background reporting authorization unavailable. Foreground retries remain active.');
    grant = await response.json();
    if (grant.owner !== owner) throw new Error('Background authorization account mismatch.');
    await put('userPreferences', owner, 'background-grant', { ...grant, base });
  }
  await put('userPreferences', 'system', 'background-owner', { value: owner });
  await registration.sync.register('geoguard-reports');
  return true;
}
