export const panelFlags = {
  menu: 'menuOpen', routes: 'routingPanelOpen', report: 'reportPanelOpen',
  settings: 'settingsPanelOpen', safety: 'safetyToolsOpen', filters: 'filterPanelOpen',
  news: 'newsPanelOpen', assistant: 'aiAssistantOpen', analytics: 'analyticsPanelOpen',
  profile: 'profilePanelOpen', leaderboard: 'leaderboardOpen', admin: 'adminPanelOpen',
  alerts: 'alertsPanelOpen', share: 'sharePanelOpen', details: 'selectedIncident',
};

export function panelPatch(flag, value = true) {
  const patch = Object.fromEntries(Object.values(panelFlags).map(key => [key, key === 'selectedIncident' ? null : false]));
  patch.pickingLocation = false;
  if (Object.values(panelFlags).includes(flag)) patch[flag] = value;
  return patch;
}

export function activePanel(state) {
  return Object.keys(panelFlags).find(key => state[panelFlags[key]]) || 'map';
}
