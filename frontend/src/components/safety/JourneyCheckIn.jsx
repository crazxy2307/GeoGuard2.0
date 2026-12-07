import { useTranslation } from '../../services/translations';
import { useEffect, useState } from 'react';
import api from '../../services/api';
import useAppStore from '../../store/useAppStore';
export default function JourneyCheckIn() {
  const t = useTranslation();
  const { navigation, emergencyContacts, userLocation, isAuthenticated } = useAppStore();
  const [journeys, setJourneys] = useState([]), [destination, setDestination] = useState(''), [minutes, setMinutes] = useState(30), [consent, setConsent] = useState(false), [message, setMessage] = useState(''), [busy, setBusy] = useState(false);
  const refresh = () => api.get('/journeys').then(result => setJourneys(result.journeys));
  useEffect(() => { if (isAuthenticated) refresh().catch(() => setMessage('Check-in status unavailable. Server timers may still be active.')); }, [isAuthenticated]);
  const act = async task => { if (busy) return; setBusy(true); try { await task(); await refresh(); setMessage('Server acknowledged the check-in change.'); } catch (error) { setMessage(error.response?.data?.error || 'No server acknowledgment. Check status before retrying.'); } finally { setBusy(false); } };
  return <>
    <p>{t("A server timer can request a trusted-contact message after a missed check-in and five-minute grace period. This indicates a missed check-in, not a confirmed emergency. The browser cannot continuously track you when closed.")}</p>
    <label>{t("Destination")}<input value={destination} onChange={event => setDestination(event.target.value)} maxLength={200} /></label>
    <label>{t("Expected arrival (minutes)")}<input type="number" min="2" max="1440" value={minutes} onChange={event => setMinutes(Number(event.target.value))} /></label>
    <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />{t("I consent to messages to my saved trusted contacts after a missed check-in.")}</label>
    <button className="safety-primary" disabled={busy || !navigation || !isAuthenticated || !consent} onClick={() => act(() => api.post('/journeys', { clientJourneyId: crypto.randomUUID(), destination, dueAt: new Date(Date.now() + minutes * 60000).toISOString(), contacts: emergencyContacts.map(c => typeof c === 'string' ? c : c.phone), consent, location: userLocation }))}>{t("Start journey check-in timer")}</button>
    {!navigation && <p>{t("Choose and start a route first. Trusted contacts are managed in Profile.")}</p>}
    {message && <p role="status">{t(message)}</p>}
    {journeys.map(journey => <article key={journey._id}><h3>{journey.destination}</h3><p><span className="report-status" data-status={journey.state}>{t(journey.state.replaceAll('_', ' '))}</span> {t("· due")} {new Date(journey.dueAt).toLocaleString()}{t("· five-minute grace")}</p>{journey.state === 'active' && <><button disabled={busy} onClick={() => act(() => api.patch(`/journeys/${journey._id}`, { action: 'checkin', dueAt: new Date(Date.now() + minutes * 60000).toISOString() }))}>{t("Check in / extend arrival")}</button><button disabled={busy} onClick={() => act(() => api.patch(`/journeys/${journey._id}`, { action: 'end' }))}>{t("Arrived / end")}</button><button disabled={busy} onClick={() => act(() => api.patch(`/journeys/${journey._id}`, { action: 'cancel' }))}>{t("Cancel timer")}</button></>}</article>)}
  </>;
}
