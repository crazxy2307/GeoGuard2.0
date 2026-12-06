const sendSms = require('../send_sms/sms');
const terminal = ['delivered', 'failed', 'undelivered'];
function dispatchState(receipts) {
  if (!receipts.length || receipts.every(r => r.status === 'not_configured')) return 'not_configured';
  if (receipts.every(r => r.status === 'delivered')) return 'delivery_confirmed';
  const failures = receipts.filter(r => ['failed', 'undelivered', 'not_configured'].includes(r.status)).length;
  if (failures === receipts.length) return 'failed';
  if (failures) return 'partially_failed';
  return 'dispatched';
}
async function dispatchPendingSos(Model, sender = sendSms, voice = require('./voiceProvider').send) {
  // Claim only pending work. A crash in dispatching is intentionally not silently retried.
  for (let count = 0; count < 20; count++) {
    const alert = await Model.findOneAndUpdate({ dispatchState: 'pending' }, { dispatchState: 'dispatching' }, { new: true }).select('+contacts');
    if (!alert) break;
    if (Date.now() > new Date(alert.expiresAt).getTime()) {
      alert.dispatchState = 'expired'; await alert.save(); continue;
    }
    try {
      alert.receipts = await sender({ username: alert.requesterName, latitude: alert.location.coordinates[1], longitude: alert.location.coordinates[0], emergency_contacts: alert.contacts, timestamp: alert.locationTimestamp?.toISOString() || alert.createdAt.toISOString(), alertId: alert._id });
      alert.dispatchState = dispatchState(alert.receipts);
      if (alert.voiceConsent && Date.now() < new Date(alert.expiresAt).getTime()) {
        const result = await voice({ username: alert.requesterName, latitude: alert.location.coordinates[1], longitude: alert.location.coordinates[0], emergency_contacts: alert.contacts });
        alert.voiceState = result.status; alert.voiceProviderId = result.providerId;
        if (result.status === 'accepted' && ['failed', 'not_configured'].includes(alert.dispatchState)) alert.dispatchState = 'partially_failed';
      }
    } catch { alert.dispatchState = 'failed'; }
    await alert.save();
  }
}
module.exports = { dispatchState, dispatchPendingSos, terminal };
