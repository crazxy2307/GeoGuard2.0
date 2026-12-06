export function mapStyleFor({ theme = 'dark', satellite = false, token } = {}) {
  if (!token || token === 'pk.demo') return {
    version: 8, sources: {},
    layers: [{ id: 'background', type: 'background', paint: { 'background-color': theme === 'light' ? '#F0F4F8' : '#0B0F1A' } }],
  };
  return satellite ? 'mapbox://styles/mapbox/satellite-streets-v12'
    : theme === 'light' ? 'mapbox://styles/mapbox/light-v11' : 'mapbox://styles/mapbox/dark-v11';
}

// Routes belong to the current journey, so keep them when replacing the base style.
export function savedRouteStyle(style) {
  const sources = Object.fromEntries(Object.entries(style?.sources || {}).filter(([id, source]) => id.startsWith('route-') && source.type === 'geojson'));
  return { sources, layers: (style?.layers || []).filter(layer => sources[layer.source]) };
}

export function restoreRouteStyle(map, saved) {
  for (const [id, source] of Object.entries(saved.sources)) if (!map.getSource(id)) map.addSource(id, source);
  for (const layer of saved.layers) if (!map.getLayer(layer.id)) map.addLayer(layer);
}
