import { get, list } from './database.js';
import { flushReports } from './reportQueue.js';
import { reportTransport } from './reportTransport.js';
import { claimAlert, releaseAlert } from './alertReceipts.js';
export async function displayPush(data, show) {
  const active = await get('userPreferences', 'system', 'active-owner');
  if (!data.owner || active?.value !== data.owner) return;
  const receipt = await claimAlert(data.owner, data.id, 'push');
  if (!receipt) return;
  try { await show(); } catch (error) { await releaseAlert(receipt); throw error; }
}
export async function synchronizeBackgroundReports() {
  const active = await get('userPreferences', 'system', 'background-owner');
  if (!active?.value) return;
  const owner = active.value, grant = await get('userPreferences', owner, 'background-grant');
  if (!grant || grant.expiresAt <= Date.now()) return; // Never use a full account JWT in the worker.
  const current = await get('userPreferences', 'system', 'background-owner');
  if (current?.value !== owner) return;
  let enabled = true;
  const check = async () => { const row = await get('userPreferences', 'system', 'background-owner'); enabled = row?.value === owner && grant.expiresAt > Date.now(); };
  const transport = reportTransport({ base: `${grant.base}/api`, authorization: `ReportSync ${grant.token}`, isCurrent: () => enabled && grant.expiresAt > Date.now(), fetcher: async (...args) => { await check(); if (!enabled) throw new Error('Background reporting stopped.'); return fetch(...args); } });
  const send = async payload => { await check(); return transport.send(payload); };
  const attach = async (...args) => { await check(); return transport.attach(...args); };
  const upload = (files, options) => transport.upload(files, { ...options, progress: async () => { await check(); if (!enabled) throw new Error('Background reporting stopped.'); await options.progress(); } });
  await flushReports(owner, { ...transport, send, attach, upload, isCurrent: () => enabled && grant.expiresAt > Date.now() });
  const pending = await list('pendingReports', owner);
  if (enabled && pending.some(row => !['submitted', 'requires_action'].includes(row.status))) throw new Error('Reports remain pending; retry when the browser schedules another sync.');
}
