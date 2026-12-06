import { useTranslation } from '../../services/translations';
import { Map, Bell, Siren, Navigation, User, Plus } from 'lucide-react';
import useAppStore from '../../store/useAppStore';
import { activePanel } from '../../domain/panels';

export default function MobileNavigation({ setAlertsOpen, openEmergency }) {
  const t = useTranslation();
  const state = useAppStore();
  const select = (target) => {
    state.closePanels();
    if (target === 'alerts') setAlertsOpen(true);
    if (target === 'sos') openEmergency();
    if (target === 'routes') state.setRoutingPanelOpen(true);
    if (target === 'profile') {
      if (state.isAuthenticated) state.setProfilePanelOpen(true);
      else state.setMenuOpen(true);
    }
  };
  const active = activePanel(state);
  return <div className="mobile-only">
    <button className="mobile-report" onClick={() => state.setReportPanelOpen(true)}><Plus size={18} />{t('Report incident')}</button>
    <nav className="mobile-navigation" aria-label="Primary navigation">
      {[
        ['map', Map, 'Map'], ['alerts', Bell, 'Alerts'], ['sos', Siren, 'SOS'],
        ['routes', Navigation, 'Routes'], ['profile', User, 'Profile'],
      ].map(([key, Icon, label]) => <button key={key} onClick={() => select(key)} aria-current={active === key ? 'page' : undefined} className={key === 'sos' ? 'emergency-link' : ''}><Icon size={21} /><span>{t(label)}</span></button>)}
    </nav>
  </div>;
}
