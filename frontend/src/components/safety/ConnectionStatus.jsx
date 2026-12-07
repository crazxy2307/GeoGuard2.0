import { useState } from 'react';
import useSafetyStore from '../../store/useSafetyStore';
import useAppStore from '../../store/useAppStore';
import { translate } from '../../services/translations';
import { freshness } from '../../domain/safety';
const labels = { checking: 'Checking connection', strong: 'Backend reachable', weak: 'Weak connection', intermittent: 'Intermittent connection', offline: 'Offline — no new server alerts', unreachable: 'Backend unreachable' };
export default function ConnectionStatus() {
  const { quality, dataUpdatedAt, error, locale, locationError } = useSafetyStore();
  const location = useAppStore(s => s.userLocation);
  // Phones show each line truncated; tapping expands the full text (always read in full by screen readers).
  const [expanded, setExpanded] = useState(false);
  return <div className="safety-status" role="status" aria-live="polite" data-expanded={expanded || undefined} onClick={() => setExpanded(!expanded)}>
    <div className="safety-status-line"><span>{translate(locale, labels[quality])}</span>
    <span> · {dataUpdatedAt ? `${translate(locale, 'Stored reports')} · ${new Date(dataUpdatedAt).toLocaleTimeString()}` : translate(locale, 'No regional data downloaded')}</span></div>
    <div className="safety-status-line">{location ? `${translate(locale, location.source === 'manual' ? 'Manual' : 'Browser')} ${translate(locale, 'position')} · ${location.accuracy == null ? translate(locale, 'accuracy unknown') : `±${Math.round(location.accuracy)} m`} · ${translate(locale, freshness(location.timestamp))}` : translate(locale, 'Location unavailable — choose a manual position')}{error && ` · ${translate(locale, 'Refresh unavailable; saved data only')}`}{locationError && ` · ${translate(locale, locationError)}`}</div>
  </div>;
}
