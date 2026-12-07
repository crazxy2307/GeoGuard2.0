import { useEffect, useRef, useState } from 'react';
import { Camera, RotateCcw, X, MapPin } from 'lucide-react';
import { browserLocation } from '../../services/location/browserLocation';
import { useTranslation } from '../../services/translations';

const cameraError = error => ({
  NotAllowedError: 'Camera permission was denied. Allow camera access for this site to report this category.',
  SecurityError: 'Camera access is blocked on this connection. Open GeoGuard over HTTPS or as the installed app.',
  NotFoundError: 'No camera was found on this device.',
  NotReadableError: 'The camera is in use by another app. Close it and try again.',
  AbortError: 'The camera stopped unexpectedly. Try again.',
}[error?.name] || 'The camera could not be started.');

/**
 * Live, in-app photo capture with a fresh GPS fix. Produces a JPEG from the camera stream (no
 * gallery access) plus capture details the server checks against the report location and time.
 */
export default function CameraCapture({ policy, capture, onCapture, onClear }) {
  const t = useTranslation();
  const video = useRef(null), stream = useRef(null);
  const [state, setState] = useState('idle'); // idle | starting | live
  const [error, setError] = useState('');
  const [fix, setFix] = useState(null), [locationError, setLocationError] = useState('');
  const [preview, setPreview] = useState(null);

  const stop = () => { stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; };
  useEffect(() => () => stop(), []);
  useEffect(() => {
    if (!capture?.file) { setPreview(null); return undefined; }
    const url = URL.createObjectURL(capture.file); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [capture?.file]);
  // Keep a high-accuracy location watch running while the camera is open.
  useEffect(() => {
    if (state !== 'live') return undefined;
    setLocationError('');
    return browserLocation.watch(position => { setFix(position); setLocationError(''); },
      err => setLocationError(err?.code === 1 ? 'Location permission was denied. Allow location access to attach an on-site photo.' : 'Location is unavailable. Move to open sky and try again.'),
      { highAccuracy: true });
  }, [state]);

  const open = async () => {
    setError(''); setState('starting');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: window.isSecureContext ? 'NotFoundError' : 'SecurityError' });
      let media;
      try { media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false }); }
      catch (first) { if (first.name !== 'OverconstrainedError') throw first; media = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
      stream.current = media;
      // Permission revoked or camera taken by another app while open.
      media.getVideoTracks().forEach(track => track.addEventListener('ended', () => { stop(); setState('idle'); setError('The camera was stopped. Open it again to take the photo.'); }));
      setState('live');
      requestAnimationFrame(() => { if (video.current) { video.current.srcObject = media; video.current.play().catch(() => {}); } });
    } catch (err) { stop(); setState('idle'); setError(cameraError(err)); }
  };
  const cancel = () => { stop(); setState('idle'); };

  const fixAge = fix ? Date.now() - fix.timestamp : Infinity;
  const fixReady = fix && Number.isFinite(fix.accuracy) && fix.accuracy <= policy.maxAccuracyM && fixAge <= policy.maxFixAgeMs;
  const shoot = () => {
    const element = video.current;
    if (!element?.videoWidth || !fixReady) return;
    const scale = Math.min(1, 1600 / Math.max(element.videoWidth, element.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(element.videoWidth * scale); canvas.height = Math.round(element.videoHeight * scale);
    canvas.getContext('2d').drawImage(element, 0, 0, canvas.width, canvas.height);
    const capturedAt = new Date();
    canvas.toBlob(blob => {
      if (!blob) { setError('The photo could not be captured. Try again.'); return; }
      const file = new File([blob], `camera-${capturedAt.getTime()}.jpg`, { type: 'image/jpeg', lastModified: capturedAt.getTime() });
      stop(); setState('idle');
      onCapture({ file, capture: { source: 'camera', capturedAt: capturedAt.toISOString(), fixAt: new Date(fix.timestamp).toISOString(), lat: fix.lat, lng: fix.lng, accuracy: fix.accuracy } });
    }, 'image/jpeg', 0.85);
  };

  return <div className="camera-capture space-y-3">
    <p className="text-foreground/70 text-xs leading-relaxed">{t('This category needs a photo taken now, at the incident, with the in-app camera. Your current location is attached to the photo and becomes the report location.')}</p>
    {capture && preview && state === 'idle' && <div className="space-y-2">
      <img src={preview} alt={t('Captured incident photo')} className="w-full max-h-56 object-cover rounded-xl border border-border/15" />
      <p className="flex items-center gap-1.5 text-xs text-foreground/70"><MapPin className="w-3.5 h-3.5 text-primary" />{t('Taken at')} {capture.capture.lat.toFixed(5)}, {capture.capture.lng.toFixed(5)} · ±{Math.round(capture.capture.accuracy)} m · {new Date(capture.capture.capturedAt).toLocaleTimeString()}</p>
      <button type="button" onClick={() => { onClear(); open(); }} className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-xl bg-foreground/8 text-foreground text-sm"><RotateCcw className="w-4 h-4" />{t('Retake photo')}</button>
    </div>}
    {!capture && state !== 'live' && <button type="button" onClick={open} disabled={state === 'starting'} className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-primary text-on-accent text-sm font-semibold disabled:opacity-60">
      <Camera className="w-4 h-4" />{t(state === 'starting' ? 'Opening camera…' : 'Open camera')}
    </button>}
    {state === 'live' && <div className="space-y-2">
      <div className="relative overflow-hidden rounded-xl bg-black">
        <video ref={video} playsInline muted className="w-full max-h-72 object-cover" aria-label={t('Camera preview')} />
        <button type="button" onClick={cancel} aria-label={t('Close camera')} className="absolute top-2 right-2 grid place-items-center w-11 h-11 rounded-full bg-black/60 text-white"><X className="w-5 h-5" /></button>
      </div>
      <p role="status" className={`text-xs ${fixReady ? 'text-emerald-400' : 'text-amber-400'}`}>
        {locationError ? t(locationError)
          : !fix ? t('Getting your location…')
            : fixReady ? `${t('Location ready')} · ±${Math.round(fix.accuracy)} m`
              : `${t('Waiting for a more accurate location')} · ±${Math.round(fix.accuracy)} m (${t('need')} ±${policy.maxAccuracyM} m)`}
      </p>
      <button type="button" onClick={shoot} disabled={!fixReady} className="w-full inline-flex items-center justify-center gap-2 min-h-[48px] rounded-xl bg-primary text-on-accent text-sm font-semibold disabled:opacity-50">
        <Camera className="w-4 h-4" />{t('Take photo')}
      </button>
    </div>}
    {error && <p role="alert" className="text-red-400 text-xs">{t(error)}</p>}
  </div>;
}
