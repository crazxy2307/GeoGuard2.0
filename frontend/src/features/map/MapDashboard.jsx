import { useCallback, useRef, useState } from 'react';
import MapView from '../../components/map/MapView';
import MapControls from '../../components/map/MapControls';
import TopBar from '../../components/overlays/TopBar';
import IncidentFeed from '../../components/overlays/IncidentFeed';
import BottomBar from '../../components/overlays/BottomBar';
import IncidentDetailPanel from '../../components/overlays/IncidentDetailPanel';
import NavigationHUD from '../../components/overlays/NavigationHUD';
import FilterPanel from './FilterPanel';
import ReportPanel from '../incidents/ReportPanel';
import AnalyticsPanel from '../analytics/AnalyticsPanel';
import UserMenu from '../user/UserMenu';
import ProfilePanel from '../user/ProfilePanel';
import LeaderboardModal from '../user/LeaderboardModal';
import RoutingPanel from '../routing/RoutingPanel';
import AdminPanel from '../admin/AdminPanel';
import AiAssistant from '../ai/AiAssistant';
import NewsPanel from '../news/NewsPanel';
import SettingsPanel from '../user/SettingsPanel';
import { useNearbyIncidents } from '../../hooks/useIncidents';
import { useSocket } from '../../hooks/useSocket';
import useAppStore from '../../store/useAppStore';
import { activePanel } from '../../domain/panels';

import MobileNavigation from '../../components/mobile/MobileNavigation';
import NearbySheet from '../../components/mobile/NearbySheet';
import SafetyTools from '../../components/safety/SafetyTools';
import SafetyRuntime from '../../components/safety/SafetyRuntime';
import ConnectionStatus from '../../components/safety/ConnectionStatus';
import EmergencyDialog from '../../components/safety/EmergencyDialog';

export default function MapDashboard() {
  const mapRef = useRef(null);
  const section = useAppStore(activePanel);
  const alertsOpen = useAppStore(s => s.alertsPanelOpen), setAlertsOpen = useAppStore(s => s.setAlertsPanelOpen);
  const [emergencyOpen, setEmergencyOpen] = useState(false);

  useNearbyIncidents();
  useSocket();

  const {
    leaderboardOpen, setLeaderboardOpen, adminPanelOpen, setAdminPanelOpen, user,
    aiAssistantOpen, setAiAssistantOpen, profilePanelOpen, setProfilePanelOpen,
    newsPanelOpen, setNewsPanelOpen,
    settingsPanelOpen, setSettingsPanelOpen,
    clearNavigation, setJourneyCompleted,
    menuOpen, setMenuOpen, journeyActive,
    setSelectedIncident,
  } = useAppStore();

  const handleIncidentClick = useCallback((incident) => {
    setSelectedIncident(incident);
    // Fly to the incident location
    if (mapRef.current && Number.isFinite(incident.lng) && Number.isFinite(incident.lat)) {
      mapRef.current.flyTo({
        center: [incident.lng, incident.lat],
        zoom: 15,
        duration: 1200,
        essential: true,
      });
    }
  }, [setSelectedIncident]);

  const handleStopJourney = useCallback(() => {
    clearNavigation();
    setJourneyCompleted(false);
  }, [clearNavigation, setJourneyCompleted]);

  return (
    <div data-panel={section} data-journey={journeyActive || undefined} className="map-dashboard relative w-full h-full overflow-hidden" style={{ backgroundColor: 'rgb(var(--bg))' }}>
      <SafetyRuntime />
      <ConnectionStatus />
      <SafetyTools key={user?._id || user?.id || 'guest'} />
      {/* Map — pass ref so RoutingPanel can draw on it */}
      <MapView onIncidentClick={handleIncidentClick} mapRef={mapRef} />

      {/* Floating UI */}
      <div className="map-overlay absolute inset-0 pointer-events-none z-20">
        <div className="pointer-events-auto"><TopBar onMenuOpen={() => setMenuOpen(true)} /></div>
        <div className="pointer-events-auto"><NavigationHUD onStop={handleStopJourney} /></div>
        <div className="pointer-events-auto"><IncidentFeed onIncidentClick={handleIncidentClick} /></div>
        <div className="pointer-events-auto"><MapControls /></div>
        <div className="pointer-events-auto desktop-only"><BottomBar onEmergency={() => { useAppStore.getState().closePanels(); setEmergencyOpen(true); }} /></div>
      </div>
      <IncidentDetailPanel onClose={() => setSelectedIncident(null)} />
      <FilterPanel />
      <NearbySheet alertsOpen={alertsOpen} onClose={() => setAlertsOpen(false)} onIncidentClick={handleIncidentClick} />
      <MobileNavigation alertsOpen={alertsOpen} setAlertsOpen={setAlertsOpen} openEmergency={() => { useAppStore.getState().closePanels(); setEmergencyOpen(true); }} />
      <EmergencyDialog key={user?._id || user?.id || 'guest'} open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
      {/* Panels & modals */}
      <ReportPanel key={user?._id || user?.id || 'guest'} />
      <AnalyticsPanel />
      <RoutingPanel mapRef={mapRef} />
      <UserMenu open={menuOpen} onClose={() => setMenuOpen(false)} />
      <ProfilePanel open={profilePanelOpen} onClose={() => setProfilePanelOpen(false)} />
      <LeaderboardModal open={leaderboardOpen} onClose={() => setLeaderboardOpen(false)} />
      {(user?.role === 'admin' || user?.role === 'moderator') && (
        <AdminPanel open={adminPanelOpen} onClose={() => setAdminPanelOpen(false)} />
      )}
      <AiAssistant open={aiAssistantOpen} onClose={() => setAiAssistantOpen(false)} />
      <NewsPanel open={newsPanelOpen} onClose={() => setNewsPanelOpen(false)} />
      <SettingsPanel open={settingsPanelOpen} onClose={() => setSettingsPanelOpen(false)} />
    </div>
  );
}

