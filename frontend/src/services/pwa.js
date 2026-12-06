let registration;
export async function registerPwa(onState) {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) { onState({ supported: false }); return; }
  try {
    registration = await navigator.serviceWorker.register('/sw.js', { type: 'module' });
    const emit = () => onState({ supported: true, ready: !!registration.active, update: !!registration.waiting });
    emit();
    registration.addEventListener('updatefound', () => registration.installing?.addEventListener('statechange', emit));
    navigator.serviceWorker.addEventListener('message', event => {
      if (event.data?.type === 'UPDATE_BLOCKED_TABS') onState({ update: true, blocked: 'Close other GeoGuard tabs before updating.' });
    });
    navigator.serviceWorker.ready.then(emit);
  } catch { onState({ supported: true, error: 'Offline shell download failed. Reconnect and retry.' }); }
}
export function activateUpdate() { registration?.waiting?.postMessage({ type: 'ACTIVATE_WHEN_READY' }); }
