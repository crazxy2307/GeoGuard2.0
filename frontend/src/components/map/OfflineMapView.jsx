import { useTranslation } from '../../services/translations';
import useAppStore from '../../store/useAppStore';
import { distanceM } from '../../domain/safety';
export default function OfflineMapView({ onIncidentClick, reason }) {
  const t = useTranslation();
  const { userLocation, liveIncidents, navigation, pickingLocation, setReportLocation } = useAppStore();
  const center = userLocation || { lat: 0, lng: 0 };
  const scale = 0.045, cos = Math.max(.1, Math.cos(center.lat * Math.PI / 180));
  const project = (lng, lat) => [200 + (lng - center.lng) * cos / scale * 200, 200 - (lat - center.lat) / scale * 200];
  const route = navigation?.route?.geometry?.coordinates?.map(([lng, lat]) => project(lng, lat).join(',')).join(' ');
  return <div className="absolute inset-0 bg-background text-foreground flex items-center justify-center">
    <div className="offline-map-notice"><strong>{t(reason)}</strong><p>{t("Coordinate diagram only; roads and base map unavailable. Stored reports may be outdated. North is up; circle radius is about 5 km.")}</p></div>
    <svg viewBox="0 0 400 400" aria-label={t("Approximate coordinates of available reports, not a street map")} style={{ width: 'min(100%, 650px)', height: '70%' }} onClick={event => {
      if (!pickingLocation || !userLocation) return;
      const point = event.currentTarget.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
      const local = point.matrixTransform(event.currentTarget.getScreenCTM().inverse());
      setReportLocation({ lng: center.lng + (local.x - 200) / 200 * scale / cos, lat: center.lat - (local.y - 200) / 200 * scale, accuracy: null, timestamp: Date.now(), source: 'manual' });
    }}>
      <circle cx="200" cy="200" r="170" fill="rgb(var(--surface-2))" stroke="#64748b" />
      <text x="200" y="18" fill="rgb(var(--fg))" textAnchor="middle" fontSize="14">{t("North")}</text>
      {route && <polyline points={route} fill="none" stroke="#60a5fa" strokeWidth="3" />}
      {userLocation && <><circle cx="200" cy="200" r="7" fill="#60a5fa" /><text x="215" y="205" fill="rgb(var(--fg))" fontSize="13">{t("Estimated position")}</text></>}
      {userLocation && liveIncidents.filter(i => distanceM(center, i) < 5000).map(incident => {
        const [x, y] = project(incident.lng, incident.lat);
        return <g key={incident.id || incident._id} role="button" tabIndex="0" aria-label={`${incident.title}, ${t('Severity')} ${incident.severity}`} onClick={event => { event.stopPropagation(); onIncidentClick(incident); }} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onIncidentClick(incident); } }}><circle cx={x} cy={y} r="18" fill="transparent" /><circle cx={x} cy={y} r="8" fill={incident.severity >= 4 ? '#f87171' : '#fbbf24'} /><title>{incident.title}</title></g>;
      })}
      {!userLocation && <text x="200" y="200" fill="rgb(var(--fg))" textAnchor="middle">{t("Choose a location in Offline & safety")}</text>}
    </svg>
  </div>;
}
