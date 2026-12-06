const axios = require('axios');
const configured = () => process.env.VOICE_DISPATCH_ENABLED === 'true' && !!process.env.CALLING_AGENT_URL && !!process.env.CALLING_AGENT_SECRET;
async function send(payload, post = axios.post) {
  if (!configured()) return { status: 'not_configured' };
  try {
    const result = await post(`${process.env.CALLING_AGENT_URL.replace(/\/$/, '')}/api/v1/sos_call`, payload, { headers: { 'X-Service-Key': process.env.CALLING_AGENT_SECRET }, timeout: 15000 });
    return result.status === 202 && result.data?.call_id ? { status: 'accepted', providerId: result.data.call_id } : { status: 'failed' };
  } catch { return { status: 'failed' }; }
}
module.exports = { configured, send };
