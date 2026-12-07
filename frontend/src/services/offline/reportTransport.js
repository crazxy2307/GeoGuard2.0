const hex = buffer => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, '0')).join('');
const digest = async buffer => hex(await crypto.subtle.digest('SHA-256', buffer));
async function fileId(reportId, index) {
  const value = await digest(new TextEncoder().encode(`${reportId}:${index}`));
  return `${value.slice(0,8)}-${value.slice(8,12)}-4${value.slice(13,16)}-a${value.slice(17,20)}-${value.slice(20,32)}`;
}
export function reportTransport({ base = '/api', authorization, isCurrent = () => true, fetcher = fetch }) {
  const request = async (path, { method = 'GET', data, bytes, reportId } = {}) => {
    if (!isCurrent()) throw new Error('Account changed; report synchronization stopped.');
    const response = await fetcher(`${base}${path}`, { method, headers: { Authorization: authorization, ...(reportId && { 'X-Report-Id': reportId }), ...(data !== undefined && { 'Content-Type': 'application/json' }), ...(bytes && { 'Content-Type': 'application/octet-stream' }) }, body: bytes || (data === undefined ? undefined : JSON.stringify(data)), signal: AbortSignal.timeout(20000), cache: 'no-store' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) { const error = new Error(result.error || 'Report request failed.'); error.response = { status: response.status, data: result }; throw error; }
    return result;
  };
  return {
    send: payload => request('/incidents', { method: 'POST', data: payload }),
    attach: (serverId, payload) => request(`/incidents/${serverId}/media`, { method: 'PATCH', data: { clientReportId: payload.clientReportId, uploadIds: payload.uploadIds } }),
    upload: async (files, { reportId, progress = () => {}, evidence = [] }) => {
      const urls = [], uploadIds = [];
      for (let index = 0; index < files.length; index++) {
        const file = files[index], bytes = await file.arrayBuffer();
        const { index: _index, ...capture } = evidence.find(item => item.index === index) || {}; // eslint-disable-line no-unused-vars
        const session = await request('/uploads', { method: 'POST', data: { reportId, fileId: await fileId(reportId, index), name: file.name || 'attachment', mime: file.type, bytes: file.size, sha256: await digest(bytes), ...(capture.source && { capture }) } });
        uploadIds.push(session.id);
        let receipt = session.receipt;
        if (!receipt) {
          const state = await request(`/uploads/${session.id}`, { reportId });
          const received = new Set(state.received);
          for (let part = 0; part < session.parts; part++) {
            await progress();
            if (!received.has(part)) await request(`/uploads/${session.id}/parts/${part}`, { method: 'PUT', bytes: bytes.slice(part * session.partSize, (part + 1) * session.partSize), reportId });
          }
          receipt = (await request(`/uploads/${session.id}/complete`, { method: 'POST', data: { reportId } })).receipt;
        }
        if (!receipt?.url) throw new Error('No attachment receipt received.');
        urls.push(receipt); await progress();
      }
      return { urls, uploadIds };
    },
  };
}
