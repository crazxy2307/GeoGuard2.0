const push = require('web-push');
const Subscription = require('../models/pushSubscription');
const Incident = require('../models/incident');
const Receipt = require('../models/notificationReceipt');
const configured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);
function allowedEndpoint(endpoint) {
  try {
    const url = new URL(endpoint), host = url.hostname;
    return url.protocol === 'https:' && !url.username && !url.password && !url.port && endpoint.length < 2048 && (host === 'fcm.googleapis.com' || host === 'updates.push.services.mozilla.com' || host.endsWith('.push.apple.com') || host.endsWith('.notify.windows.com'));
  } catch { return false; }
}
async function deliverPush(send = push.sendNotification) {
  if (!configured() || process.env.PUSH_DISPATCH_ENABLED !== 'true') return;
  push.setVapidDetails(process.env.VAPID_SUBJECT, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const subscriptions = await Subscription.find({ expiresAt: { $gt: new Date() } }).limit(1000);
  for (const subscription of subscriptions) {
    const regions = subscription.regions?.length ? subscription.regions : [subscription.region];
    const incidents = await Incident.find({ isActive: true, isVerified: true, isFake: { $ne: true }, activeUntil: { $gt: new Date() }, severity: { $gte: subscription.minSeverity }, ...(subscription.categories.length && { category: { $in: subscription.categories } }), $or: regions.map(region => ({ location: { $geoWithin: { $centerSphere: [[region.lng, region.lat], subscription.radius / 6371] } } })) }).select('_id activeUntil').limit(20).lean();
    for (const incident of incidents) {
      let receipt;
      try { receipt = await Receipt.create({ channel: 'push', recipientId: String(subscription._id), incidentId: String(incident._id), status: 'dispatching', expiresAt: new Date(Date.now() + 7 * 86400000) }); }
      catch (error) { if (error.code === 11000) continue; throw error; }
      try {
        const ttl = Math.max(0, Math.min(3600, Math.floor((new Date(incident.activeUntil) - Date.now()) / 1000)));
        if (!ttl || !allowedEndpoint(subscription.endpoint)) { receipt.status = 'expired'; }
        else {
          await send({ endpoint: subscription.endpoint, keys: subscription.keys }, JSON.stringify({ id: String(incident._id), owner: String(subscription.userId), expiresAt: incident.activeUntil }), { TTL: ttl, timeout: 10000 });
          receipt.status = 'accepted';
        }
      } catch (error) {
        receipt.status = 'failed';
        if ([404, 410].includes(error.statusCode)) await Subscription.deleteOne({ _id: subscription._id });
      }
      await receipt.save();
    }
  }
}
module.exports = { configured, allowedEndpoint, deliverPush };
