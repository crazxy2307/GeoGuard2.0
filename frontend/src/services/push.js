import api from './api';
export async function enablePush(location, { radius = 10, minSeverity = 4, categories = [], regions = [] } = {}) {
  if (!('PushManager' in window) || !('Notification' in window)) throw new Error('Web Push is unsupported. On iOS use a supported Home Screen installation.');
  if (!location) throw new Error('Choose the region to subscribe to first.');
  const { publicKey } = await api.get('/alerts/push/config');
  if (!publicKey) throw new Error('Push is not configured on this server.');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notification permission was not granted.');
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration?.active) throw new Error('Wait for the offline shell to initialize on the production build.');
  const data = atob(publicKey.replace(/-/g, '+').replace(/_/g, '/'));
  const key = Uint8Array.from(data, c => c.charCodeAt(0));
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  try { await api.post('/alerts/push', { subscription: subscription.toJSON(), region: { lat: location.lat, lng: location.lng }, radius, minSeverity, categories, regions }); }
  catch (error) { await subscription.unsubscribe(); throw error; }
}
export async function disablePush() {
  const registration = await navigator.serviceWorker?.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (subscription) { await api.delete('/alerts/push', { data: { endpoint: subscription.endpoint } }); await subscription.unsubscribe(); }
}
