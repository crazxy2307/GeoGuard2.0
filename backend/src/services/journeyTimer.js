const provider = require('./smsProvider');
async function checkJourneys(Model, sender = provider.send, now = Date.now()) {
  for (let count = 0; count < 50; count++) {
    const journey = await Model.findOneAndUpdate({ state: 'active', $expr: { $lte: [{ $add: ['$dueAt', '$graceMs'] }, new Date(now)] } }, { state: 'notifying' }, { new: true }).select('+contacts');
    if (!journey) break;
    if (now - new Date(journey.dueAt).getTime() > 3600000) { journey.state = 'missed_expired'; await journey.save(); continue; }
    try {
      const time = journey.lastLocation?.timestamp ? new Date(journey.lastLocation.timestamp).toISOString() : 'unknown';
      journey.receipts = await Promise.all(journey.contacts.map(to => sender({ to, body: `GeoGuard missed check-in for a consented journey to ${journey.destination}. Due ${new Date(journey.dueAt).toISOString()}. This is not a confirmed emergency. Last shared position time: ${time}. Please contact the traveler.` }).catch(() => ({ status: 'failed' }))));
      journey.state = journey.receipts.some(r => r.status === 'accepted') ? 'missed_dispatched' : 'missed_dispatch_unavailable';
    } catch { journey.state = 'missed_dispatch_unavailable'; }
    await journey.save();
  }
}
module.exports = { checkJourneys };
