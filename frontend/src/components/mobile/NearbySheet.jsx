import { useTranslation } from '../../services/translations';
import { useState } from 'react';
import { ChevronUp, ChevronDown, X } from 'lucide-react';
import useAppStore from '../../store/useAppStore';

export default function NearbySheet({ alertsOpen, onClose, onIncidentClick }) {
  const t = useTranslation();
  const closePanels = useAppStore(s => s.closePanels);
  const incidents = useAppStore(s => s.liveIncidents);
  const notifications = useAppStore(s => s.notifications);
  const [expanded, setExpanded] = useState(false);
  return <section className={`mobile-only nearby-sheet ${expanded || alertsOpen ? 'expanded' : ''}`} aria-label={t(alertsOpen ? 'Alerts' : 'Nearby incidents')}>
    <div className="sheet-heading">
      <button aria-expanded={expanded || alertsOpen} onClick={() => { if (!alertsOpen) closePanels(); setExpanded(!expanded); }}><strong>{alertsOpen ? t('Alerts') : `${t('Nearby reports')} · ${incidents.length}`}</strong>{expanded ? <ChevronDown size={18} /> : <ChevronUp size={18} />}</button>
      {alertsOpen && <button aria-label={t("Close alerts")} onClick={onClose}><X size={18} /></button>}
    </div>
    <div className="sheet-content">
      <p>{t('Reports may be incomplete. No reports does not establish safety.')}</p>
      {alertsOpen ? notifications.map(n => <article key={n.id}><strong>{n.title}</strong><p>{n.message}</p></article>) : incidents.map(i => <button key={i.id || i._id} className="incident-row" onClick={() => { setExpanded(false); onIncidentClick(i); }}><strong>{i.title}</strong><span>{t("Severity")} {i.severity}/5 · {t(i.isVerified ? 'Verified' : 'Unverified')} · {new Date(i.updatedAt || i.createdAt || i.created_at).toLocaleString()}</span></button>)}
      {!(alertsOpen ? notifications.length : incidents.length) && <p>{t(alertsOpen ? 'No recent alerts on this device.' : 'No reports available. Connect to refresh, choose a location or download a safety pack.')}</p>}
    </div>
  </section>;
}
