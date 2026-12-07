import { get, put, list, transaction, keyFor } from './database.js';
import { retryDelay, validLocation } from '../../domain/safety.js';

export async function enqueueReport(owner, payload, media = []) {
  if (!owner || owner === 'guest') throw new Error('Sign in once before saving a report.');
  if (!validLocation(payload)) throw new Error('Choose the incident location.');
  const id = crypto.randomUUID();
  const row = { id, owner, payload: { ...payload, clientReportId: id, reportedAt: payload.reportedAt || new Date().toISOString() }, status: 'saved_offline', createdAt: Date.now(), attempts: 0, nextAttemptAt: 0 };
  // Report and blobs commit together; a failed write never counts as saved.
  await transaction(['pendingReports', 'pendingMedia'], 'readwrite', tx => {
    tx.objectStore('pendingReports').put({ ...row, key: keyFor(owner, id) });
    if (media.length) tx.objectStore('pendingMedia').put({ key: keyFor(owner, id), id, owner, files: media });
  });
  try { if ((await get('userPreferences', owner, 'background-preference'))?.enabled) await (await navigator.serviceWorker?.getRegistration?.())?.sync?.register('geoguard-reports'); } catch { /* The durable report remains available for foreground retry. */ }
  return row;
}
// Tells the open app what the server decided for a queued report (no-op in the service worker).
const announce = detail => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('geoguard:report-status', { detail })); };

export async function flushReports(owner, { send, upload, attach, isCurrent, now = Date.now }) {
  if (navigator.onLine === false) return;
  const work = async () => {
    const reports = await list('pendingReports', owner);
    for (const report of reports) {
      if (!isCurrent() || navigator.onLine === false) return;
      if (['submitted', 'requires_action', 'draft'].includes(report.status) || report.nextAttemptAt > now()) continue;
      // A persisted lease protects browsers without Web Locks, and crashed tabs recover after expiry.
      const claimed = await transaction(['pendingReports'], 'readwrite', tx => {
        let acquired = null;
        const store = tx.objectStore('pendingReports');
        const request = store.get(keyFor(owner, report.id));
        request.onsuccess = () => {
          const current = request.result;
          if (current && !['submitted', 'requires_action', 'draft'].includes(current.status) && !(current.nextAttemptAt > now()) && !(current.leaseUntil > now())) { acquired = current; store.put({ ...current, status: 'uploading', leaseUntil: now() + 120000 }); }
        };
        return () => acquired;
      });
      if (!claimed) continue;
      let payload = { ...claimed.payload }, serverId = claimed.serverId, serverReply = null;
      const progress = async () => {
        if (!isCurrent()) throw new Error('Account changed; synchronization stopped.');
        await transaction(['pendingReports'], 'readwrite', tx => {
          const store = tx.objectStore('pendingReports'), r = store.get(keyFor(owner, report.id));
          r.onsuccess = () => { if (r.result?.status === 'uploading') store.put({ ...r.result, leaseUntil: now() + 120000 }); };
        });
      };
      try {
        const media = (await list('pendingMedia', owner)).find(m => m.id === report.id);
        if (attach && !serverId) {
          const response = await send({ ...payload, mediaPending: !!media?.files.length });
          serverReply = response;
          serverId = response?.incident?.id || response?.incident?._id;
          if (!serverId) throw new Error('No server report acknowledgment received.');
          if (!isCurrent()) return;
          await put('pendingReports', owner, report.id, { ...claimed, payload, serverId, metadataAcknowledgedAt: now(), status: 'uploading', leaseUntil: now() + 120000 });
        }
        if (media?.files.length) {
          const uploaded = await upload(media.files, { reportId: report.id, progress, evidence: payload.evidence || [] });
          if (!isCurrent()) return;
          payload = { ...payload, mediaUrls: uploaded.urls.map(m => m.url), mediaMeta: uploaded.urls, ...(uploaded.uploadIds && { uploadIds: uploaded.uploadIds }) };
          // Preserve upload receipts across interrupted incident submissions.
          await transaction(['pendingReports', 'pendingMedia'], 'readwrite', tx => {
            tx.objectStore('pendingReports').put({ ...claimed, payload, serverId, key: keyFor(owner, report.id), status: 'uploading', leaseUntil: now() + 120000 });
            tx.objectStore('pendingMedia').delete(keyFor(owner, report.id));
          });
        }
        if (!isCurrent()) return;
        const response = attach ? payload.uploadIds?.length ? await attach(serverId, payload) : { incident: { id: serverId } } : await send(payload);
        serverReply ||= response;
        if (!response?.incident?.id && !response?.incident?._id) throw new Error('No server report acknowledgment received.');
        if (!isCurrent()) return;
        await put('pendingReports', owner, report.id, { ...claimed, payload, status: 'submitted', serverId: response.incident.id || response.incident._id, leaseUntil: 0, submittedAt: now() });
        announce({ id: report.id, title: payload.title, status: 'submitted', review: serverReply?.review || null });
      } catch (error) {
        if (!isCurrent()) return;
        const status = error.response?.status;
        const needsAction = status === 401 || status === 403 || (status >= 400 && status < 500 && ![408, 425, 429].includes(status));
        const attempts = report.attempts + 1;
        await put('pendingReports', owner, report.id, { ...claimed, payload, serverId, status: needsAction || attempts >= 8 ? 'requires_action' : 'failed', leaseUntil: 0, attempts, nextAttemptAt: now() + retryDelay(attempts), error: status === 401 ? 'Sign in again, then retry.' : attempts >= 8 ? 'Automatic retries paused. Review the report and choose Retry.' : error.response?.data?.error || 'Submission failed. Your report remains on this device.' });
        if (needsAction || attempts >= 8) announce({ id: report.id, title: payload.title, status: 'requires_action', error: error.response?.data?.error || error.message });
        if (status === 401) break;
      }
    }
  };
  if (navigator.locks) return navigator.locks.request(`geoguard-reports:${owner}`, { ifAvailable: true }, lock => lock && work());
  return work();
}
export const retryReport = (owner, report) => put('pendingReports', owner, report.id, { ...report, status: 'pending', attempts: 0, leaseUntil: 0, nextAttemptAt: 0 });
