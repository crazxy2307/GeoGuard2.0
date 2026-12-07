import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import useAppStore from '../../store/useAppStore';
import useSafetyStore from '../../store/useSafetyStore';
import { incidentsApi } from '../../services/api';
import { reportTransport } from '../../services/offline/reportTransport';
import { authorizeBackgroundReports, stopBackgroundReports } from '../../services/offline/backgroundReports';
import { subscribeConnection, offlineEvent } from '../../services/network';
import { registerPwa } from '../../services/pwa';
import { synchronize, regionKey } from '../../services/offline/sync';
import { flushReports } from '../../services/offline/reportQueue';
import { get, put, list, clearOwner } from '../../services/offline/database';
import { claimAlert, releaseAlert, markZoneExited } from '../../services/offline/alertReceipts';
import { ownerOf } from '../../services/offline/identity';
import { getPacks, activePackRecords } from '../../services/offline/safetyPacks';
import { geofence, geofenceExited, incidentActive, reconcileSelection } from '../../domain/safety';
import { browserLocation } from '../../services/location/browserLocation';
import { translate } from '../../services/translations';
import { disconnectSocket } from '../../services/socket';

export default function SafetyRuntime() {
  const user = useAppStore(s => s.user), location = useAppStore(s => s.userLocation), radius = useAppStore(s => s.filters.radius);
  const journeyActive = useAppStore(s => s.journeyActive);
  const owner = ownerOf(user), region = location && regionKey(location, radius);
  const lowData = useSafetyStore(s => s.lowData), quality = useSafetyStore(s => s.quality), daylight = useSafetyStore(s => s.daylight);
  const queryClient = useQueryClient(), previousOwner = useRef(owner);
  useEffect(() => { put('userPreferences', 'system', 'active-owner', { value: owner }).catch(() => {}); }, [owner]);
  const low = lowData === 'on' || lowData === 'auto' && ['weak', 'intermittent', 'offline', 'unreachable'].includes(quality);
  useEffect(() => {
    document.documentElement.classList.toggle('low-data', low);
    document.documentElement.classList.toggle('daylight', daylight);
  }, [low, daylight]);
  useEffect(() => {
    if (previousOwner.current !== owner) {
      const prior = previousOwner.current;
      stopBackgroundReports(prior).catch(() => {});
      previousOwner.current = owner;
      disconnectSocket(); queryClient.clear();
      useAppStore.setState({ liveIncidents: [], recentlyCreated: [], notifications: [], selectedIncident: null, reportLocation: null, reportPanelOpen: false });
      // Queued reports remain isolated for their author; never silently discard them on logout.
      clearOwner(prior, { keepReports: true }).catch(() => {});
      useSafetyStore.getState().set({ dataUpdatedAt: null, error: '' });
    }
  }, [owner, queryClient]);
  useEffect(() => {
    let active = true;
    get('userPreferences', owner, 'location').then(row => {
      if (active && row?.location && !useAppStore.getState().userLocation) useAppStore.getState().setUserLocation(row.location);
    }).catch(error => useSafetyStore.getState().set({ error: error.message }));
    return () => { active = false; };
  }, [owner]);
  useEffect(() => {
    if (location) put('userPreferences', owner, 'location', { location }).catch(error => useSafetyStore.getState().set({ error: error.message }));
  }, [owner, location]);
  useEffect(() => {
    if (location?.source !== 'browser' || journeyActive) return;
    let stop = () => {}, active = true;
    const watch = () => {
      stop();
      if (document.visibilityState === 'hidden') return;
      stop = browserLocation.watch(position => {
        const current = useAppStore.getState();
        if (!active || ownerOf(current.user) !== owner) return;
        if (!current.userLocation || position.timestamp - current.userLocation.timestamp >= 10000 || position.accuracy < current.userLocation.accuracy / 2) current.setUserLocation(position);
        useSafetyStore.getState().set({ locationError: '', locationStatus: 'available' });
      }, error => { if (active) useSafetyStore.getState().set({ locationStatus: error.code === 1 ? 'denied' : 'unavailable', locationError: 'Live location unavailable; last known position retained.' }); });
    };
    watch(); document.addEventListener('visibilitychange', watch);
    return () => { active = false; stop(); document.removeEventListener('visibilitychange', watch); };
  }, [owner, location?.source, journeyActive]);
  useEffect(() => {
    const unsubscribe = subscribeConnection(quality => useSafetyStore.getState().set({ quality }));
    window.addEventListener('offline', offlineEvent);
    registerPwa(pwa => useSafetyStore.getState().set({ pwa: { ...useSafetyStore.getState().pwa, ...pwa } }));
    return () => { unsubscribe(); window.removeEventListener('offline', offlineEvent); };
  }, []);
  useEffect(() => {
    let active = true, busy = false, retryTimer;
    const [lat, lng] = region?.split(':').map(Number) || [];
    const position = region ? { lat, lng } : null;
    const isCurrent = () => active && ownerOf(useAppStore.getState().user) === owner;
    const refresh = async () => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        if (region) {
          const stored = await get('incidents', owner, region);
          const packs = await getPacks(owner);
          if (!isCurrent()) return;
          const rows = stored?.records || activePackRecords(packs, position);
          const records = rows.filter(i => incidentActive(i));
          useAppStore.setState(state => ({ liveIncidents: records, recentlyCreated: [], selectedIncident: reconcileSelection(state.selectedIncident, records) }));
          useSafetyStore.getState().set({ dataUpdatedAt: stored?.updatedAt || null });
        }
        if (navigator.onLine === false) return;
        useSafetyStore.getState().set({ syncing: true });
        if (owner !== 'guest') {
          const base = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, '');
          const token = useAppStore.getState().token;
          await authorizeBackgroundReports(owner, token, base).catch(() => {});
          await flushReports(owner, { ...reportTransport({ base: `${base}/api`, authorization: `Bearer ${token}`, isCurrent }), isCurrent });
        }
        if (region && isCurrent()) {
          const stored = await synchronize(owner, position, radius, { isCurrent, fetchPage: incidentsApi.sync });
          if (!isCurrent() || !stored) return;
          const records = stored.records.filter(i => incidentActive(i));
          useAppStore.setState(state => ({ liveIncidents: records, recentlyCreated: [], selectedIncident: reconcileSelection(state.selectedIncident, records, true) }));
          useSafetyStore.getState().set({ dataUpdatedAt: stored.updatedAt, error: '' });
        }
      } catch (error) {
        if (isCurrent()) useSafetyStore.getState().set({ error: error.response?.data?.error || error.message || 'Refresh failed. Showing stored data when available.' });
      } finally {
        busy = false;
        if (isCurrent()) {
          useSafetyStore.getState().set({ syncing: false });
          clearTimeout(retryTimer);
          if (navigator.onLine && owner !== 'guest') {
            const reports = await list('pendingReports', owner).catch(() => []);
            const due = reports.filter(r => ['failed', 'pending', 'saved_offline', 'uploading'].includes(r.status)).map(r => Math.max(r.nextAttemptAt || 0, r.leaseUntil || 0));
            if (due.length && isCurrent()) retryTimer = setTimeout(refresh, Math.max(1000, Math.min(300000, Math.min(...due) - Date.now())));
          }
        }
      }
    };
    refresh();
    const timer = setInterval(refresh, low ? 90000 : 45000);
    for (const event of ['online', 'geoguard:sync', 'visibilitychange']) (event === 'visibilitychange' ? document : window).addEventListener(event, refresh);
    const workerMessage = event => { if (event.data?.type === 'SYNC_NOW') refresh(); };
    navigator.serviceWorker?.addEventListener('message', workerMessage);
    return () => {
      active = false; clearInterval(timer); clearTimeout(retryTimer);
      for (const event of ['online', 'geoguard:sync', 'visibilitychange']) (event === 'visibilitychange' ? document : window).removeEventListener(event, refresh);
      navigator.serviceWorker?.removeEventListener('message', workerMessage);
    };
  }, [owner, region, radius, low]);
  // Report outcomes decided by the server after a queued submission.
  useEffect(() => {
    const onStatus = ({ detail }) => {
      const notify = useAppStore.getState().addNotification;
      if (detail.status === 'requires_action') notify({ type: 'error', title: 'Report not published', message: `${detail.title}: ${detail.error}` });
      else if (detail.review) notify({ type: 'incident', title: 'Report under review', message: `${detail.title}: ${detail.review.message}` });
      else notify({ type: 'success', title: 'Report submitted', message: `${detail.title} was received by the server.` });
    };
    window.addEventListener('geoguard:report-status', onStatus);
    return () => window.removeEventListener('geoguard:report-status', onStatus);
  }, []);
  const incidents = useAppStore(s => s.liveIncidents);
  useEffect(() => {
    let active = true;
    const check = async () => {
      if (!location || document.visibilityState === 'hidden') return;
      for (const incident of incidents) {
        const warning = geofence(incident, location);
        const id = String(incident.id || incident._id), now = Date.now();
        if (!warning) { if (geofenceExited(incident, location, now)) await markZoneExited(owner, id); continue; }
        const claimed = active && await claimAlert(owner, id, 'foreground', now, { zone: true });
        if (!active && claimed) { await releaseAlert(claimed); continue; }
        if (active && claimed) useAppStore.getState().addNotification({ id: `hazard:${id}:${Math.floor(now / 300000)}`, type: 'incident', safety: { title: incident.title, distance: warning.distance, verified: warning.verified, underReview: !warning.verified && incident.needsReview === true }, title: translate(useSafetyStore.getState().locale, warning.uncertain ? 'Possible nearby hazard — location uncertain' : 'Nearby reported hazard'), message: `${incident.title} · about ${warning.distance} m · ${warning.verified ? 'verified report' : incident.needsReview ? 'unverified report under review' : 'unverified report'}. Stored information may be outdated.` });
      }
    };
    check().catch(() => {});
    return () => { active = false; };
  }, [owner, location, incidents]);
  return null;
}
