const provider = require('../services/smsProvider');
async function sendSosSms({ username, latitude, longitude, emergency_contacts, timestamp, alertId }) {
  const body = `GeoGuard SOS: ${String(username || 'Contact').slice(0, 60)} requested help. Last shared position ${latitude}, ${longitude} at ${timestamp}. Position may be approximate. Please contact them. This is not an emergency-service dispatch.`;
  return Promise.all(emergency_contacts.map(async to => {
    try { return await provider.send({ to, body, statusCallback: process.env.PUBLIC_BASE_URL && `${process.env.PUBLIC_BASE_URL}/api/alerts/sms/status` }); }
    catch { return { status: 'failed' }; }
  }));
}
module.exports = sendSosSms;
