import { createPortal } from 'react-dom';
import { useTranslation } from '../../services/translations';
import useDialogFocus from '../../hooks/useDialogFocus';
import { useEffect, useRef, useState } from 'react';
import useAppStore from '../../store/useAppStore';
import { usersApi } from '../../services/api';
import { Siren, X, MapPin, Phone } from 'lucide-react';

export default function EmergencyDialog({ open, onClose }) {
  const t = useTranslation();
  const { userLocation, emergencyContacts, isAuthenticated } = useAppStore();
  const [status, setStatus] = useState('confirming');
  const [voiceConsent, setVoiceConsent] = useState(false);
  const [voiceState, setVoiceState] = useState('');
  const [detail, setDetail] = useState('');
  const requestId = useRef(null);
  const [alertId, setAlertId] = useState(null);
  const busy = useRef(false);
  useDialogFocus(open, 'emergency-dialog');
  useEffect(() => { if (open) { setStatus('confirming'); setDetail(''); setAlertId(null); setVoiceState(''); setVoiceConsent(false); requestId.current = crypto.randomUUID(); } }, [open]);
  useEffect(() => {
    if (!open || !alertId || ['delivery_confirmed', 'failed', 'expired', 'not_configured'].includes(status)) return;
    const timer = setInterval(() => usersApi.getSOS(alertId).then(result => { setStatus(result.alert.dispatchState); setVoiceState(result.alert.voiceState || ''); }).catch(() => setDetail('Dispatch status unavailable. Delivery remains unconfirmed.')), 5000);
    return () => clearInterval(timer);
  }, [open, alertId, status]);
  if (!open) return null;
  const send = async () => {
    if (busy.current) return;
    if (!isAuthenticated) { setDetail('Sign in to request dispatch. You can call a trusted contact directly below.'); return; }
    if (!userLocation) { setDetail('No location available. Choose a manual location in Offline & safety before requesting dispatch, or call a trusted contact.'); return; }
    busy.current = true;
    setStatus('sending');
    try {
      const result = await usersApi.sendSOS({
        ...userLocation, clientRequestId: requestId.current, requestedAt: new Date().toISOString(),
        locationTimestamp: userLocation.timestamp, locationAccuracy: userLocation.accuracy,
        emergency_contacts: emergencyContacts.map(c => typeof c === 'string' ? c : c.phone).filter(Boolean),
        consent: true, voiceConsent,
      });
      setAlertId(result.alert?._id || result.alert?.id);
      setStatus(result.alert?.dispatchState || 'acknowledged');
      setDetail(result.message || 'The server recorded the request. Delivery is not confirmed.');
    } catch (error) {
      setStatus('failed');
      setDetail(error.response?.data?.error || 'No server acknowledgment. Delivery is unknown. Retry with the same request ID or call a trusted contact.');
    } finally { busy.current = false; }
  };
  return createPortal(<div className="safety-dialog-backdrop" onKeyDown={e => { if (e.key === 'Escape' && !busy.current) onClose(); }}>
    <section id="emergency-dialog" className="safety-dialog sos-dialog" role="dialog" aria-modal="true" aria-labelledby="emergency-title">
      <div className="safety-dialog-header">
        <div className="sos-title"><span className="sos-icon mobile-only" aria-hidden="true"><Siren size={20} /></span><h2 id="emergency-title">{t('Emergency SOS')}</h2></div>
        <button autoFocus onClick={onClose} disabled={status === 'sending'} aria-label={t("Close emergency panel")}><span className="desktop-only">{t("Close")}</span><X className="mobile-only" size={20} aria-hidden="true" /></button>
      </div>
      <p className="sos-intro">{t('Confirm to request messages to your trusted contacts. GeoGuard does not contact emergency services.')}</p>
      <div className="sos-summary">
        <p className="sos-location"><MapPin className="mobile-only" size={18} aria-hidden="true" />{userLocation ? <span className="sos-location-text">
          <span className="sos-location-source">{`${t(userLocation.source === 'manual' ? 'Manually chosen' : 'Browser')} ${t('location')}`}</span>
          <span className="sos-sep"> · </span><span>{userLocation.accuracy == null ? t('Accuracy unknown') : `±${Math.round(userLocation.accuracy)} m`}</span>
          <span className="sos-sep"> · </span><span>{new Date(userLocation.timestamp).toLocaleString()}</span>
        </span> : t('No location available.')}</p>
        {userLocation && Date.now() - userLocation.timestamp > 120000 && <p role="alert" className="sos-warning">{t('Last known location is stale. Confirm only if this is still useful to your contacts.')}</p>}
        <p role="status" className="sos-status" data-state={status}>{status === 'confirming' ? t('Awaiting your confirmation') : `${t('Request status:')} ${t(status.replaceAll('_', ' '))}`}</p>
      </div>
      {detail && <p role="alert" className="sos-warning">{t(detail)}</p>}
      {status === 'not_configured' && <p role="alert" className="sos-warning">{t("No notification channel is configured or no consented contacts were provided. Call a trusted contact directly.")}</p>}
      {status === 'dispatched' && <p>{t("Provider accepted the messages. Recipient delivery has not been confirmed.")}</p>}
      {status === 'dispatching' && <p>{t("Dispatch is in progress. Delivery has not been confirmed; call directly if help is urgent.")}</p>}
      {status === 'confirming' && <label className="sos-voice"><input type="checkbox" checked={voiceConsent} onChange={event => setVoiceConsent(event.target.checked)} />{t("Also request a voice call to my first trusted contact, if configured.")}</label>}
      {voiceState && <p>{t("Voice request:")} {t(voiceState.replaceAll('_', ' '))}{t(". Provider acceptance does not confirm that the contact answered.")}</p>}
      {['confirming', 'failed'].includes(status) && <button className="emergency-confirm" onClick={send}>{t('Confirm emergency request')}</button>}
      <div className="sos-contacts">
        <h3>{t('Trusted contacts')}</h3>
        {!emergencyContacts.length && <p className="sos-empty">{t("No trusted contacts saved. Add contacts in your profile. Use your phone dialer to call local emergency services if needed.")}</p>}
        {emergencyContacts.map((contact, index) => {
          const phone = typeof contact === 'string' ? contact : contact.phone;
          return /^\+?[\d ()-]{5,25}$/.test(phone || '') ? <a key={index} href={`tel:${phone.replace(/[^+\d]/g, '')}`}><Phone className="mobile-only" size={18} aria-hidden="true" />{t("Call")} {contact.name || phone}</a> : null;
        })}
      </div>
      <p className="sos-footnote">{t('Requests are never silently queued for later. Closing this panel does not cancel messages already accepted by the provider.')}</p>
    </section>
  </div>, document.body);
}
