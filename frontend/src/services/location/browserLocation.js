import { validLocation } from '../../domain/safety.js';
export function browserPosition(position) {
  return { lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy, timestamp: position.timestamp, source: 'browser' };
}
// Native providers implement get/watch with this same value shape; never infer GPS vs cell.
export const browserLocation = {
  get({ highAccuracy = true, timeout = 8000 } = {}) {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) { reject(new Error('Location is unavailable. Choose a position manually.')); return; }
      navigator.geolocation.getCurrentPosition(p => resolve(browserPosition(p)), reject, { enableHighAccuracy: highAccuracy, timeout, maximumAge: highAccuracy ? 30000 : 120000 });
    });
  },
  watch(onPosition, onError, { highAccuracy = false } = {}) {
    if (!navigator.geolocation) { onError(new Error('Location is unsupported.')); return () => {}; }
    const id = navigator.geolocation.watchPosition(p => onPosition(browserPosition(p)), onError, { enableHighAccuracy: highAccuracy, timeout: 10000, maximumAge: highAccuracy ? 10000 : 60000 });
    return () => navigator.geolocation.clearWatch(id);
  },
  manual(lat, lng) {
    const position = { lat: Number(lat), lng: Number(lng), accuracy: null, timestamp: Date.now(), source: 'manual' };
    if (!validLocation(position)) throw new Error('Enter valid latitude and longitude.');
    return position;
  },
};
