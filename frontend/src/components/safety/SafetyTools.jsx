import AppDrawer from '../ui/AppDrawer';
import { useTranslation } from '../../services/translations';
import { useCallback, useEffect, useState } from 'react';
import useAppStore from '../../store/useAppStore';
import useSafetyStore from '../../store/useSafetyStore';
import { get, put, list, remove, storageInfo } from '../../services/offline/database';
import { authorizeBackgroundReports, stopBackgroundReports } from '../../services/offline/backgroundReports';
import { ownerOf } from '../../services/offline/identity';
import { synchronize } from '../../services/offline/sync';
import { savePack, getPacks, deletePack, downloadRoutePack } from '../../services/offline/safetyPacks';
import { incidentsApi } from '../../services/api';
import { browserLocation } from '../../services/location/browserLocation';
import { retryReport } from '../../services/offline/reportQueue';
import { activateUpdate } from '../../services/pwa';
import { distanceM, bearing } from '../../domain/safety';
import { enablePush, disablePush } from '../../services/push';
import JourneyCheckIn from './JourneyCheckIn';

export default function SafetyTools() {
  const t = useTranslation();
  const open = useAppStore(s => s.safetyToolsOpen), setOpen = useAppStore(s => s.setSafetyToolsOpen);
  const [tab, setTab] = useState('packs');
  const [packs, setPacks] = useState([]), [reports, setReports] = useState([]), [storage, setStorage] = useState({});
  const [pushArea, setPushArea] = useState('current'), [minSeverity, setMinSeverity] = useState(4), [categories, setCategories] = useState([]);
  const [message, setMessage] = useState(''), [working, setWorking] = useState(false), [install, setInstall] = useState(null);
  const [background, setBackground] = useState(false);
  const [latitude, setLatitude] = useState(''), [longitude, setLongitude] = useState(''), [radius, setRadius] = useState(10), [name, setName] = useState('');
  const owner = ownerOf(useAppStore(s => s.user)), location = useAppStore(s => s.userLocation);
  const theme = useAppStore(s => s.theme), setTheme = useAppStore(s => s.setTheme);
  const navigation = useAppStore(s => s.navigation);
  const { lowData, daylight, locale, pwa, set } = useSafetyStore();
  useEffect(() => { let active = true; get('userPreferences', owner, 'background-preference').then(row => { if (active) setBackground(row?.enabled === true); }); return () => { active = false; }; }, [owner]);
  const refresh = useCallback(async () => { setPacks(await getPacks(owner)); setReports(await list('pendingReports', owner)); setStorage(await storageInfo()); }, [owner]);
  useEffect(() => { const handler = e => { e.preventDefault(); setInstall(e); }; window.addEventListener('beforeinstallprompt', handler); return () => window.removeEventListener('beforeinstallprompt', handler); }, []);
  useEffect(() => {
    if (!open) return;
    let active = true;
    const run = () => { if (active) refresh().catch(error => setMessage(error.message)); };
    run(); const timer = setInterval(run, 4000);
    return () => { active = false; clearInterval(timer); };
  }, [open, refresh]);
  const action = async task => { if (working) return; setWorking(true); setMessage(''); try { await task(); await refresh(); } catch (error) { setMessage(error.response?.data?.error || error.message); } finally { setWorking(false); } };
  const download = async () => {
    let position = latitude !== '' && longitude !== '' ? browserLocation.manual(latitude, longitude) : location;
    if (!position) throw new Error('Choose a location first.');
    if (!navigator.onLine) throw new Error('Reconnect to download current regional data.');
    position = { ...position, lat: Number(position.lat.toFixed(2)), lng: Number(position.lng.toFixed(2)) };
    const capturedOwner = owner;
    const stored = await synchronize(owner, position, Number(radius), { fetchPage: incidentsApi.sync, isCurrent: () => ownerOf(useAppStore.getState().user) === capturedOwner });
    if (!stored) throw new Error('Account changed; download cancelled.');
    await savePack(owner, position, stored.records, { radius: Number(radius), name, route: navigation?.route });
    setMessage('Safety pack downloaded. It is a timestamped snapshot, not live conditions.');
  };
  const query = location ? `GG CHECK ${location.lat.toFixed(5)} ${location.lng.toFixed(5)} ACC=${location.accuracy == null ? 'UNKNOWN' : Math.ceil(location.accuracy)} TS=${location.timestamp}` : '';
  const smsNumber = import.meta.env.VITE_SMS_QUERY_NUMBER;
  const updateSafe = !navigation && !useAppStore.getState().reportPanelOpen;
  return <div className="safety-tools">
    <button className="safety-launcher" onClick={() => setOpen(true)}>{locale === 'hi' ? 'ऑफ़लाइन और सुरक्षा' : 'Offline & safety'}</button>
    <AppDrawer open={open} onClose={() => setOpen(false)} label="safety"><section id="safety-dialog" className="safety-dialog">
      <div className="safety-dialog-header"><h2 id="safety-tools-title">{t("Offline & safety")}</h2></div>
      <nav aria-label={t("Safety settings")}>{[['packs', 'Safety packs'], ['reports', 'Reports'], ['journey', 'Check-ins'], ['settings', 'Settings']].map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{t(label)}</button>)}</nav>
      {message && <p role="status">{t(message)}</p>}
      {tab === 'packs' && <>
        <p>{t("Download public incident metadata for a region. Base maps and new alerts need internet. Packs expire after six hours; each incident retains its own expiry.")}</p>
        <div className="safety-card">
        <label>{t("Pack name / saved location")}<input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder={t("Home or travel area")} /></label>
        <div className="safety-field-row">
          <label>{t("Latitude")}<input type="number" step="any" inputMode="decimal" value={latitude} onChange={e => setLatitude(e.target.value)} placeholder={location?.lat.toString() || t('Choose latitude')} /></label>
          <label>{t("Longitude")}<input type="number" step="any" inputMode="decimal" value={longitude} onChange={e => setLongitude(e.target.value)} placeholder={location?.lng.toString() || t('Choose longitude')} /></label>
        </div>
        <label>{t("Radius (km)")}<input type="number" min="1" max="50" value={radius} onChange={e => setRadius(e.target.value)} /></label>
        <button className="safety-primary" disabled={working} onClick={() => action(download)}>{t(working ? 'Downloading…' : 'Download region')}</button>
        </div>
        {navigation && <><p>{t("The selected route geometry and instructions can be saved with a union of regional downloads. Centers are rounded to 0.01°; coverage circles are shown in pack details. No offline rerouting.")}</p><button disabled={working} onClick={() => action(async () => {
          if (!navigator.onLine) throw new Error('Reconnect to download the route corridor.');
          await downloadRoutePack(owner, navigation.route, Number(radius), (position, radius) => synchronize(owner, position, radius, { fetchPage: incidentsApi.sync, isCurrent: () => ownerOf(useAppStore.getState().user) === owner }), name);
          setMessage('Route corridor downloaded as timestamped regional snapshots.');
        })}>{t("Download route corridor")}</button></>}
        <p className="safety-caption">{storage.quota ? `${Math.round((storage.quota - storage.usage) / 1048576)} MB available` : 'Storage estimate unavailable'} · {storage.persistent ? 'Persistent storage granted' : 'Browser may evict data'}</p>
        <button onClick={() => action(async () => { const granted = await navigator.storage?.persist?.(); setMessage(granted ? 'Persistent storage granted.' : 'Persistent storage not granted. Export important notes separately.'); })}>{t("Request persistent storage")}</button>
        {packs.map(pack => <article key={pack.id} data-state={Date.now() > pack.expiresAt ? 'expired' : 'active'}>
          <h3>{pack.name}</h3><p>{pack.radius} {t("km around")} {pack.region.lat.toFixed(3)}, {pack.region.lng.toFixed(3)} · {Math.ceil(pack.bytes / 1024)}{t("KB")}<br />{t("Updated")} {new Date(pack.createdAt).toLocaleString()} · <span className="pack-status">{Date.now() > pack.expiresAt ? t('Expired') : `${t('Expires')} ${new Date(pack.expiresAt).toLocaleString()}`}</span></p>
          <button onClick={() => { setLatitude(String(pack.region.lat)); setLongitude(String(pack.region.lng)); setRadius(pack.radius); setName(pack.name); setMessage('Region selected. Download to refresh it, then delete the older pack.'); }}>{t("Select for refresh")}</button>
          <button onClick={() => action(() => deletePack(owner, pack.id))}>{t("Delete pack")}</button>
          <details><summary>{t("Coverage, saved reports and route")}</summary><p>{(pack.regions || [pack.region]).map(region => `${region.lat.toFixed(2)}, ${region.lng.toFixed(2)}`).join("; ")} · {pack.radius}{t("km around each center")}</p><p>{pack.guidelines}</p>{pack.route && <p>{t("Saved route:")} {(pack.route.distance / 1000).toFixed(1)}{t("km. Offline rerouting unavailable.")}</p>}{pack.route?.steps?.map((step, index) => <p key={index}>{step.maneuver?.instruction}</p>)}{pack.records.map(incident => <p key={incident.id}>{incident.title} · {t(incident.isVerified ? 'Verified' : 'Unverified')} · {location ? `${Math.round(distanceM(location, incident))} m, bearing ${Math.round(bearing(location, incident))}°` : `${incident.lat}, ${incident.lng}`} {t("· active until")} {new Date(incident.activeUntil).toLocaleString()}</p>)}</details>
        </article>)}
        {!packs.length && <p className="safety-empty">{t("No safety packs saved for this account.")}</p>}
      </>}
      {tab === 'reports' && <>
        <p>{t("Reports are submitted only after server acknowledgment. Unsubmitted reports stay on this device for the same account after logout. Do not clear site storage while reports are pending.")}</p>
        <p>{t("When report metadata is acknowledged before its attachments, the text report is already on the server. Attachment status remains separate until completion.")}</p>
        {reports.map(report => <article key={report.id}><h3>{report.payload.title}</h3><p><span className="report-status" data-status={report.status}>{t(report.status.replaceAll('_', ' '))}</span> · {new Date(report.createdAt).toLocaleString()}{report.error && ` · ${report.error}`}</p>{report.serverId && <p>{t('Server acknowledged the text report. Pending attachments may still need upload.')}</p>}{['failed', 'requires_action', 'saved_offline', 'pending'].includes(report.status) && <button onClick={() => action(async () => { await retryReport(owner, report); window.dispatchEvent(new Event('geoguard:sync')); })}>{t("Retry")}</button>}{report.status !== 'uploading' && <button onClick={() => { if (window.confirm(t(report.serverId || report.status === 'submitted' ? 'Remove this local record and pending attachments? The server report remains published.' : 'Delete this unsubmitted report and its attachments permanently?'))) action(async () => { await remove('pendingReports', owner, report.id); await remove('pendingMedia', owner, report.id); }); }}>{t('Delete local')} {t(report.status === 'submitted' ? 'receipt' : 'report')}</button>}</article>)}
        {!reports.length && <p className="safety-empty">{t("No queued reports for this account.")}</p>}
      </>}
      {tab === 'journey' && <JourneyCheckIn />}
      {tab === 'settings' && <>
        <label>{t("Appearance")}<select aria-label={t("Appearance")} value={theme} onChange={event => setTheme(event.target.value)}><option value="dark">{t("Dark")}</option><option value="light">{t("Light")}</option></select></label>
        <p>{t("Applies to the app and street map. Satellite imagery keeps its original colors.")}</p>
        <label><input type="checkbox" checked={background} onChange={event => { const enabled = event.target.checked; action(async () => { await put('userPreferences', owner, 'background-preference', { enabled }); setBackground(enabled); if (enabled) { const base = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, ''); const supported = await authorizeBackgroundReports(owner, useAppStore.getState().token, base); setMessage(supported ? 'Background reports enabled for up to one hour after authorization. Browser scheduling is not guaranteed.' : 'Background Sync is unavailable here. Reports still retry while GeoGuard is open.'); } else { await stopBackgroundReports(owner); const base = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, ''); await fetch(`${base}/api/report-sync/grant`, { method: 'DELETE', headers: { Authorization: `Bearer ${useAppStore.getState().token}` } }).catch(() => {}); } }); }} />{t("Background report synchronization")}</label>
        <p>{t("Optional: store a short-lived report-only authorization on this device. It cannot send SOS, read private account data or change your profile. Open GeoGuard again after authorization expires. SMS and voice are never queued.")}</p>
        <label>{t("Data use")}<select value={lowData} onChange={e => set({ lowData: e.target.value })}><option value="auto">{t("Automatic")}</option><option value="on">{t("Low data")}</option><option value="off">{t("Normal")}</option></select></label>
        <label><input type="checkbox" checked={daylight} onChange={e => set({ daylight: e.target.checked })} />{t("Daylight contrast")}</label>
        <label>{t("Essential workflow language")}<select value={locale} onChange={e => { set({ locale: e.target.value }); document.documentElement.lang = e.target.value; }}><option value="en">{t("English")}</option><option value="hi">हिन्दी</option></select></label>
        <h3>{t("Location fallback")}</h3><p>{t("Browser location may use GPS, Wi-Fi or cellular assistance; its source is not exposed. Manual positions have unknown accuracy.")}</p>
        <div className="safety-field-row"><label>{t("Manual latitude")}<input type="number" step="any" inputMode="decimal" value={latitude} onChange={e => setLatitude(e.target.value)} /></label><label>{t("Manual longitude")}<input type="number" step="any" inputMode="decimal" value={longitude} onChange={e => setLongitude(e.target.value)} /></label></div>
        <button onClick={() => action(async () => { if (!latitude || !longitude) throw new Error('Enter both coordinates.'); const position = browserLocation.manual(latitude, longitude); useAppStore.getState().setUserLocation(position); useAppStore.getState().setMapFocus({ ...position, zoom: 13 }); setMessage('Manual position selected, accuracy unknown.'); })}>{t("Use manual position")}</button>
        <h3>{t("Installation and offline startup")}</h3><p>{t(pwa.ready ? 'Offline shell ready on this device.' : pwa.error || 'Offline shell not ready. Reconnect and wait for download. Development server does not install a service worker.')}</p>
        {install ? <button className="safety-primary" onClick={async () => { await install.prompt(); setInstall(null); }}>{t("Install GeoGuard")}</button> : <p>{t("On iPhone/iPad: open in Safari, tap Share, then Add to Home Screen. Other browsers: use their Install or Add to Home Screen menu when available.")}</p>}
        {pwa.update && <button disabled={!updateSafe} onClick={() => { if (updateSafe) { navigator.serviceWorker.addEventListener('controllerchange', () => window.location.reload(), { once: true }); activateUpdate(); } }}>{t("Apply update (close other tabs, end journey and save report first)")}</button>}{pwa.blocked && <p>{pwa.blocked}</p>}
        <h3>{t("Alerts")}</h3><p>{t("Push needs internet, explicit permission and supported browser installation. No SMS fallback is inferred from a disconnected socket.")}</p>
        <label>{t("Subscribed area")}<select value={pushArea} onChange={event => setPushArea(event.target.value)}><option value="current">{t("Recently known position (fixed area)")}</option>{packs.map(pack => <option key={pack.id} value={pack.id}>{pack.name}{pack.regions?.length > 1 ? ' — route corridor' : ''}</option>)}</select></label>
        <label>{t("Minimum incident severity")}<select value={minSeverity} onChange={event => setMinSeverity(Number(event.target.value))}>{[1,2,3,4,5].map(severity => <option key={severity} value={severity}>{severity} / 5</option>)}</select></label>
        <label>{t("Incident categories (none selected means all)")}<select multiple value={categories} onChange={event => setCategories([...event.target.selectedOptions].map(option => option.value))}>{['accident','crime','hazard','weather','fire','medical','infrastructure','traffic','noise','other'].map(category => <option key={category} value={category}>{t(category[0].toUpperCase()+category.slice(1))}</option>)}</select></label>
        <p>{t("Preferences cover the selected fixed area for up to 30 days. They do not continuously follow your position. Only verified active incidents are sent.")}</p>
        <button onClick={() => action(async () => { const selected = packs.find(pack => pack.id === pushArea); await enablePush(selected?.region || location, { radius: selected?.radius || Number(radius), minSeverity, categories, regions: selected?.regions || [] }); setMessage('Push subscription registered. Delivery is not guaranteed.'); })}>{t("Enable regional push alerts")}</button><button onClick={() => action(disablePush)}>{t("Disable push alerts")}</button>
        <h3>{t("Request safety updates via SMS")}</h3><p>{t("Your messaging app opens for review. GeoGuard cannot silently send or read SMS. The configured gateway must support inbound replies in your region.")}</p>
        {query && <p style={{ overflowWrap: 'anywhere' }}>{query}</p>}
        {query && /^\+[1-9]\d{7,14}$/.test(smsNumber || '') && <a href={`sms:${smsNumber}?body=${encodeURIComponent(query)}`}>{t("Review SMS query")}</a>}
        {query && <button onClick={() => action(async () => { await navigator.clipboard.writeText(query); setMessage('Query copied. Review the location time before sending to your configured gateway.'); })}>{t("Copy query")}</button>}
        {!smsNumber && <p>{t("Reply-capable SMS gateway is not configured.")}</p>}
      </>}
    </section></AppDrawer>
  </div>;
}
