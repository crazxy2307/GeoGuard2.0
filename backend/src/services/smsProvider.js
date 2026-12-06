// Provider boundary: accepted is not delivered. No automatic provider retries for emergencies.
function configured() { return process.env.SOS_DISPATCH_ENABLED === 'true' && !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_PHONE_NUMBER); }
async function send({ to, body, statusCallback }) {
  if (!configured()) return { status: 'not_configured' };
  const client = require('twilio')(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN, { timeout: 10000, autoRetry: false });
  const result = await client.messages.create({ to, from: process.env.TWILIO_PHONE_NUMBER, body, ...(statusCallback && { statusCallback }) });
  return { providerId: result.sid, status: result.status === 'delivered' ? 'delivered' : 'accepted' };
}
module.exports = { configured, send };
