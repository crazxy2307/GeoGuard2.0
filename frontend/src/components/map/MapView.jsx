import { useRef, useEffect, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import useAppStore from '../../store/useAppStore';
import { getSeverityColor, getCategory } from '../../utils/helpers';
import useSafetyStore from '../../store/useSafetyStore';
import OfflineMapView from './OfflineMapView';
import { mapStyleFor, savedRouteStyle, restoreRouteStyle } from '../../domain/mapStyle';

mapboxgl.accessToken = import.meta.env.VITE_MAPBOX_TOKEN || 'pk.demo';

function setupCluster(mapInstance) {
  if (mapInstance.getSource('incidents-cluster')) return;
  mapInstance.addSource('incidents-cluster', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: [] },
    cluster: true,
    clusterMaxZoom: 10,
    clusterRadius: 50,
  });
  mapInstance.addLayer({
    id: 'cluster-circles',
    type: 'circle',
    source: 'incidents-cluster',
    filter: ['has', 'point_count'],
    paint: {
      'circle-color': ['step', ['get', 'point_count'], '#3B82F6', 5, '#F59E0B', 10, '#EF4444'],
      'circle-radius': ['step', ['get', 'point_count'], 20, 5, 28, 10, 36],
      'circle-opacity': 0.85,
      'circle-stroke-width': 2,
      'circle-stroke-color': 'rgba(255,255,255,0.3)',
    },
  });
  mapInstance.addLayer({
    id: 'cluster-count',
    type: 'symbol',
    source: 'incidents-cluster',
    filter: ['has', 'point_count'],
    layout: {
      'text-field': '{point_count_abbreviated}',
      'text-font': ['DIN Offc Pro Medium', 'Arial Unicode MS Bold'],
      'text-size': 12,
    },
    paint: { 'text-color': '#ffffff' },
  });
}

function LiveMapView({ onIncidentClick, mapRef: externalMapRef, onMapError }) {
  const mapContainer = useRef(null);
  const map = useRef(null);
  const markersRef = useRef({});
  const errorHandler = useRef(onMapError); errorHandler.current = onMapError;
  const initialViewport = useRef(useAppStore.getState().viewport);
  const appliedStyle = useRef(null);
  const savedRoutes = useRef({ sources: {}, layers: [] });
  const [mapReady, setMapReady] = useState(0);

  const { theme, liveIncidents, userLocation, showHeatmap, showSatellite, showSafeZones, selectedIncident, pickingLocation, reportLocation, mapFocus, setMapFocus } = useAppStore();



  useEffect(() => {
    if (map.current || !mapContainer.current) return;

    const markers = markersRef.current, viewport = initialViewport.current;
    const state = useAppStore.getState();
    const style = mapStyleFor({ theme: state.theme, satellite: state.showSatellite, token: import.meta.env.VITE_MAPBOX_TOKEN });
    appliedStyle.current = style;

    try { map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style,
      center: [viewport.lng, viewport.lat],
      zoom: viewport.zoom,
      pitch: document.documentElement.classList.contains('low-data') ? 0 : 45,
      bearing: -10,
      antialias: !document.documentElement.classList.contains('low-data'),
    });

    } catch { errorHandler.current(); return; }
    const timeout = setTimeout(() => { if (!map.current?.loaded()) errorHandler.current(); }, 15000);
    const resize = new ResizeObserver(() => map.current?.resize()); resize.observe(mapContainer.current);
    // expose map instance to parent for routing
    if (externalMapRef) externalMapRef.current = map.current;

    map.current.on('load', () => {
      setMapReady(revision => revision + 1);
      setupCluster(map.current);

      const buildings = () => {
        const instance = map.current;
        if (!instance?.getSource('composite') || instance.getLayer('3d-buildings') || document.documentElement.classList.contains('low-data')) return;
        try {
          instance.addLayer({ id: '3d-buildings', source: 'composite', 'source-layer': 'building', filter: ['==', 'extrude', 'true'], type: 'fill-extrusion', minzoom: 12,
            paint: { 'fill-extrusion-color': useAppStore.getState().theme === 'light' ? '#cbd5e1' : '#1a2235', 'fill-extrusion-height': ['get', 'height'], 'fill-extrusion-opacity': 0.6 } });
        } catch { /* This base style may not contain building geometry. */ }
      };
      buildings();
      map.current.on('style.load', () => { setupCluster(map.current); buildings(); syncClusterVis(); setMapReady(revision => revision + 1); });

      // Zoom: toggle between cluster view and individual markers
      const syncClusterVis = () => {
        if (!map.current) return;
        const showClusters = map.current.getZoom() < 11;
        if (map.current.getLayer('cluster-circles')) {
          map.current.setLayoutProperty('cluster-circles', 'visibility', showClusters ? 'visible' : 'none');
          map.current.setLayoutProperty('cluster-count', 'visibility', showClusters ? 'visible' : 'none');
        }
        Object.entries(markersRef.current).forEach(([id, marker]) => {
          if (id.startsWith('__')) return;
          const el = marker.getElement();
          if (el) el.style.display = showClusters ? 'none' : '';
        });
      };
      map.current.on('zoom', syncClusterVis);
      syncClusterVis();

      // Click cluster to zoom in
      map.current.on('click', 'cluster-circles', (e) => {
        const features = map.current.queryRenderedFeatures(e.point, { layers: ['cluster-circles'] });
        if (!features.length) return;
        const clusterId = features[0].properties.cluster_id;
        map.current.getSource('incidents-cluster').getClusterExpansionZoom(clusterId, (err, zoom) => {
          if (err) return;
          map.current.easeTo({ center: features[0].geometry.coordinates, zoom: zoom + 1 });
        });
      });
      map.current.on('mouseenter', 'cluster-circles', () => { map.current.getCanvas().style.cursor = 'pointer'; });
      map.current.on('mouseleave', 'cluster-circles', () => { map.current.getCanvas().style.cursor = ''; });
    });

    map.current.on('moveend', () => {
      if (!map.current) return;
      const center = map.current.getCenter();
      useAppStore.getState().setViewport({ lng: center.lng, lat: center.lat, zoom: map.current.getZoom() });
    });

    map.current.addControl(new mapboxgl.NavigationControl({ showCompass: true, visualizePitch: true }), 'bottom-right');

    map.current.on('click', (e) => {
      const state = useAppStore.getState();
      if (state.pickingLocation) {
        state.setReportLocation({ lng: e.lngLat.lng, lat: e.lngLat.lat, timestamp: Date.now(), accuracy: null, source: 'manual' });
      }
    });

    return () => {
      clearTimeout(timeout); resize.disconnect();
      Object.values(markers).forEach((m) => m.remove());
      map.current?.remove();
      map.current = null;
      if (externalMapRef) externalMapRef.current = null;
    };
  }, [externalMapRef]);

  // Update pick marker
  useEffect(() => {
    if (!map.current || !mapReady) return;

    if (pickingLocation && reportLocation) {
      if (!markersRef.current['__pick__']) {
        const el = document.createElement('div');
        el.className = 'w-6 h-6 text-red-500 drop-shadow-md';
        el.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/></svg>';
        markersRef.current['__pick__'] = new mapboxgl.Marker({ element: el, anchor: 'bottom' })
          .setLngLat([reportLocation.lng, reportLocation.lat])
          .addTo(map.current);
      } else {
        markersRef.current['__pick__'].setLngLat([reportLocation.lng, reportLocation.lat]);
      }
    } else {
      if (markersRef.current['__pick__']) {
        markersRef.current['__pick__'].remove();
        delete markersRef.current['__pick__'];
      }
    }
  }, [pickingLocation, reportLocation, mapReady]);

  // Show crosshair cursor while picking location
  useEffect(() => {
    if (!map.current || !mapReady) return;
    map.current.getCanvas().style.cursor = pickingLocation ? 'crosshair' : '';
  }, [pickingLocation, mapReady]);

  // A style replacement keeps the camera, route, report selection and DOM markers.
  // The style revision repopulates incident/heatmap sources after Mapbox loads it.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !mapReady) return;
    const style = mapStyleFor({ theme, satellite: showSatellite, token: import.meta.env.VITE_MAPBOX_TOKEN });
    if (appliedStyle.current === style) return;
    if (instance.isStyleLoaded()) savedRoutes.current = savedRouteStyle(instance.getStyle());
    appliedStyle.current = style;
    const restore = () => restoreRouteStyle(instance, savedRoutes.current);
    instance.once('style.load', restore);
    instance.setStyle(style);
    return () => instance.off('style.load', restore);
  }, [theme, showSatellite, mapReady]);

  // fly to user location ONCE on initial load
  const hasFlewToUser = useRef(false);
  useEffect(() => {
    if (!map.current || !userLocation || !mapReady || hasFlewToUser.current) return;
    hasFlewToUser.current = true;
    map.current.flyTo({ center: [userLocation.lng, userLocation.lat], zoom: 13, duration: 1500 });
  }, [userLocation, mapReady]);

  // focus on specific location
  useEffect(() => {
    if (!map.current || !mapReady || !mapFocus) return;
    map.current.flyTo({
      center: [mapFocus.lng, mapFocus.lat],
      zoom: mapFocus.zoom || 15,
      essential: true,
      duration: 1200,
    });
    setMapFocus(null);
  }, [mapFocus, mapReady, setMapFocus]);

  // render incident markers
  useEffect(() => {
    if (!map.current || !mapReady) return;

    const current = new Set(liveIncidents.map((i) => i.id || i._id));
    Object.entries(markersRef.current).forEach(([id, marker]) => {
      if (id.startsWith('__')) return;
      if (!current.has(id)) { marker.remove(); delete markersRef.current[id]; }
    });

    liveIncidents.forEach((incident) => {
      const iid = incident.id || incident._id;
      if (!iid) return;
      if (markersRef.current[iid]) {
        markersRef.current[iid].setLngLat([incident.lng, incident.lat]);
        return;
      }

      const cat = getCategory(incident.category);
      const color = getSeverityColor(incident.severity);
      const size = 28 + incident.severity * 5;

      // Outer wrapper — Mapbox controls its transform for positioning, so we
      // must never overwrite el.style.transform.  All visual styles live on
      // an inner div whose transform we *can* safely change.
      const el = document.createElement('div');
      el.className = 'incident-marker-el';
      el.style.cssText = `width: ${size}px; height: ${size}px; cursor: pointer;`;

      const inner = document.createElement('div');
      inner.style.cssText = `
        width: 100%; height: 100%;
        border-radius: 50%;
        background: radial-gradient(circle at 40% 35%, ${color}dd, ${color}88);
        border: 2px solid ${color};
        box-shadow: 0 0 ${incident.severity * 6}px ${color}80, 0 0 ${incident.severity * 14}px ${color}30;
        display: flex; align-items: center; justify-content: center;
        font-size: ${12 + incident.severity}px;
        transition: transform 0.2s, box-shadow 0.2s;
        animation: markerPulse 2s ease-in-out infinite;
      `;
      inner.innerHTML = cat?.icon || '📍';
      inner.title = incident.title;
      el.appendChild(inner);

      el.addEventListener('mouseenter', () => {
        inner.style.transform = 'scale(1.3)';
        inner.style.boxShadow = `0 0 ${incident.severity * 10}px ${color}, 0 0 ${incident.severity * 20}px ${color}60`;
        el.style.zIndex = '999';
      });
      el.addEventListener('mouseleave', () => {
        inner.style.transform = 'scale(1)';
        inner.style.boxShadow = `0 0 ${incident.severity * 6}px ${color}80`;
        el.style.zIndex = '';
      });
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onIncidentClick?.(incident);
      });

      const marker = new mapboxgl.Marker({ element: el, anchor: 'center' })
        .setLngLat([incident.lng, incident.lat])
        .addTo(map.current);

      markersRef.current[iid] = marker;
    });

    // Keep cluster source in sync
    if (!map.current.getSource('incidents-cluster')) setupCluster(map.current);
    map.current.getSource('incidents-cluster')?.setData({
      type: 'FeatureCollection',
      features: liveIncidents.map((i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [i.lng, i.lat] },
        properties: { id: i.id, severity: i.severity },
      })),
    });
  }, [liveIncidents, mapReady, onIncidentClick]);

  // highlight selected incident marker
  useEffect(() => {
    if (!mapReady) return;
    const incidents = useAppStore.getState().liveIncidents;
    Object.entries(markersRef.current).forEach(([id, marker]) => {
      if (id.startsWith('__')) return;
      const el = marker.getElement();
      if (!el) return;
      const inner = el.querySelector('div');
      if (!inner) return;
      const incident = incidents.find((i) => i.id === id);
      if (!incident) return;
      const color = getSeverityColor(incident.severity);
      const isSelected = id === selectedIncident?.id || id === selectedIncident?._id;
      inner.style.transform = isSelected ? 'scale(1.45)' : 'scale(1)';
      el.style.zIndex = isSelected ? '999' : '';
      inner.style.boxShadow = isSelected
        ? `0 0 0 3px rgb(var(--fg) / 0.85), 0 0 ${incident.severity * 10}px ${color}, 0 0 ${incident.severity * 20}px ${color}60`
        : `0 0 ${incident.severity * 6}px ${color}80, 0 0 ${incident.severity * 14}px ${color}30`;
    });
  }, [selectedIncident, mapReady]);

  // heatmap layer
  useEffect(() => {
    if (!map.current || !mapReady) return;

    const hasSource = map.current.getSource('heatmap-data');

    if (showHeatmap && liveIncidents.length > 0) {
      const geoJson = {
        type: 'FeatureCollection',
        features: liveIncidents.map((i) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [i.lng, i.lat] },
          properties: { severity: i.severity },
        })),
      };

      if (hasSource) {
        map.current.getSource('heatmap-data').setData(geoJson);
      } else {
        map.current.addSource('heatmap-data', { type: 'geojson', data: geoJson });
        map.current.addLayer({
          id: 'heatmap-layer',
          type: 'heatmap',
          source: 'heatmap-data',
          paint: {
            'heatmap-weight': ['interpolate', ['linear'], ['get', 'severity'], 1, 0.2, 5, 1],
            'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 1, 14, 2],
            'heatmap-color': [
              'interpolate', ['linear'], ['heatmap-density'],
              0, 'rgba(0,0,0,0)',
              0.2, 'rgba(59,130,246,0.4)',
              0.5, 'rgba(245,158,11,0.7)',
              0.8, 'rgba(239,68,68,0.85)',
              1, 'rgba(239,68,68,1)',
            ],
            'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 20, 14, 50],
            'heatmap-opacity': 0.75,
          },
        });
      }
    } else {
      if (map.current.getLayer('heatmap-layer')) map.current.removeLayer('heatmap-layer');
      if (map.current.getSource('heatmap-data')) map.current.removeSource('heatmap-data');
    }
  }, [showHeatmap, liveIncidents, mapReady]);

  // user location marker
  useEffect(() => {
    if (!map.current || !userLocation || !mapReady) return;

    if (markersRef.current['__user__']) {
      markersRef.current['__user__'].setLngLat([userLocation.lng, userLocation.lat]);
      return;
    }

    const el = document.createElement('div');
    el.style.cssText = `
      width: 20px; height: 20px; border-radius: 50%;
      background: #3B82F6;
      border: 3px solid white;
      box-shadow: 0 0 0 8px rgba(59,130,246,0.25), 0 0 20px rgba(59,130,246,0.5);
      animation: userPulse 2s ease-in-out infinite;
    `;

    const pulse = document.createElement('div');
    pulse.style.cssText = `
      position: absolute; inset: -12px; border-radius: 50%;
      border: 2px solid rgba(59,130,246,0.4);
      animation: ping 2s cubic-bezier(0,0,0.2,1) infinite;
    `;
    el.appendChild(pulse);

    markersRef.current['__user__'] = new mapboxgl.Marker({ element: el, anchor: 'center' })
      .setLngLat([userLocation.lng, userLocation.lat])
      .addTo(map.current);
  }, [userLocation, mapReady]);

  // safe zones — hospitals, police stations, fire stations via Overpass API
  useEffect(() => {
    if (!map.current || !mapReady) return;

    const SZ = '__sz_';
    // Remove old safe-zone markers and popups
    Object.keys(markersRef.current).forEach((id) => {
      if (id.startsWith(SZ)) { markersRef.current[id].remove(); delete markersRef.current[id]; }
    });

    if (!showSafeZones || !userLocation) return;

    const { lng, lat } = userLocation;
    if (document.documentElement.classList.contains('low-data')) return;
    const q = `[out:json][timeout:20];(node["amenity"="hospital"](around:5000,${lat},${lng});node["amenity"="police"](around:5000,${lat},${lng});node["amenity"="fire_station"](around:5000,${lat},${lng}););out body;`;

    fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(q)}`, { signal: AbortSignal.timeout(12000) })
      .then((r) => r.json())
      .then((data) => {
        if (!map.current || !mapReady) return;
        (data.elements || []).forEach((el, i) => {
          if (!el.lat || !el.lon) return;
          const tags = Object.fromEntries(Object.entries(el.tags || {}).map(([key, value]) => [key, escapeHtml(String(value))]));
          const amenity = tags.amenity;
          const icon  = amenity === 'hospital' ? '🏥' : amenity === 'police' ? '🚔' : '🚒';
          const color = amenity === 'hospital' ? '#10B981' : amenity === 'police' ? '#3B82F6' : '#F59E0B';
          const label = amenity === 'hospital' ? 'Hospital' : amenity === 'police' ? 'Police Station' : 'Fire Station';

          const dom = document.createElement('div');
          dom.style.cssText = `width: 34px; height: 34px; cursor: pointer;`;

          const inner = document.createElement('div');
          inner.style.cssText = `
            width: 100%; height: 100%; border-radius: 50%;
            background: ${color}20; border: 2px solid ${color}70;
            display: flex; align-items: center; justify-content: center;
            font-size: 15px;
            box-shadow: 0 0 10px ${color}40;
            transition: transform 0.2s, box-shadow 0.2s;
          `;
          inner.innerHTML = icon;
          inner.title = tags.name || label;
          dom.appendChild(inner);

          // Hover effect — applied to inner div so Mapbox's transform isn't overwritten
          dom.addEventListener('mouseenter', () => {
            inner.style.transform = 'scale(1.25)';
            inner.style.boxShadow = `0 0 18px ${color}70, 0 0 30px ${color}30`;
          });
          dom.addEventListener('mouseleave', () => {
            inner.style.transform = 'scale(1)';
            inner.style.boxShadow = `0 0 10px ${color}40`;
          });

          // Build popup content from Overpass tags
          dom.addEventListener('click', (e) => {
            e.stopPropagation();

            // Close any existing safe-zone popup
            if (markersRef.current['__sz_popup__']) {
              markersRef.current['__sz_popup__'].remove();
              delete markersRef.current['__sz_popup__'];
            }

            const name     = tags.name || label;
            const addr     = [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ');
            const city     = tags['addr:city'] || tags['addr:suburb'] || '';
            const fullAddr = [addr, city, tags['addr:postcode']].filter(Boolean).join(', ');
            const phone = (tags.phone || tags['contact:phone'] || '').replace(/[^+\d]/g, '');
            const rawWebsite = tags.website || tags['contact:website'] || '';
            const website = /^https?:\/\//i.test(rawWebsite) ? rawWebsite : '';
            const hours    = tags.opening_hours || '';
            const operator = tags.operator || '';
            const wheelchair = tags.wheelchair || '';
            const emergency  = tags.emergency || '';
            const beds       = tags.beds || '';
            const healthcare = tags.healthcare || '';

            // Calculate distance from user
            const dLat = (el.lat - lat) * 111320;
            const dLng = (el.lon - lng) * 111320 * Math.cos(lat * Math.PI / 180);
            const dist = Math.round(Math.sqrt(dLat * dLat + dLng * dLng));
            const distLabel = dist >= 1000 ? `${(dist / 1000).toFixed(1)} km` : `${dist} m`;

            // Render detail rows
            const rows = [];
            if (fullAddr) rows.push(`<div style="display:flex;align-items:flex-start;gap:6px;"><span style="opacity:0.4;flex-shrink:0">📍</span><span>${fullAddr}</span></div>`);
            if (phone)    rows.push(`<div style="display:flex;align-items:center;gap:6px;"><span style="opacity:0.4">📞</span><a href="tel:${phone}" style="color:${color};text-decoration:none">${phone}</a></div>`);
            if (website)  rows.push(`<div style="display:flex;align-items:center;gap:6px;"><span style="opacity:0.4">🌐</span><a href="${website}" target="_blank" rel="noopener" style="color:${color};text-decoration:none;word-break:break-all">${website.replace(/^https?:\/\//, '').slice(0, 35)}${website.length > 42 ? '…' : ''}</a></div>`);
            if (hours)    rows.push(`<div style="display:flex;align-items:flex-start;gap:6px;"><span style="opacity:0.4">🕐</span><span>${hours}</span></div>`);
            if (operator) rows.push(`<div style="display:flex;align-items:center;gap:6px;"><span style="opacity:0.4">🏢</span><span>${operator}</span></div>`);
            if (beds)     rows.push(`<div style="display:flex;align-items:center;gap:6px;"><span style="opacity:0.4">🛏️</span><span>${beds} beds</span></div>`);
            if (healthcare && healthcare !== amenity) rows.push(`<div style="display:flex;align-items:center;gap:6px;"><span style="opacity:0.4">⚕️</span><span style="text-transform:capitalize">${healthcare}</span></div>`);

            // Status badges
            const badges = [];
            if (emergency === 'yes') badges.push(`<span style="font-size:9px;padding:2px 8px;border-radius:99px;background:${color}22;color:${color};border:1px solid ${color}40;font-weight:600">🚨 Emergency</span>`);
            if (wheelchair === 'yes') badges.push(`<span style="font-size:9px;padding:2px 8px;border-radius:99px;background:rgb(var(--fg) / 0.08);color:rgb(var(--fg) / 0.6);border:1px solid rgb(var(--fg) / 0.15)">♿ Accessible</span>`);
            if (wheelchair === 'limited') badges.push(`<span style="font-size:9px;padding:2px 8px;border-radius:99px;background:rgb(var(--fg) / 0.08);color:rgb(var(--fg) / 0.5);border:1px solid rgb(var(--fg) / 0.12)">♿ Limited</span>`);

            const popupHTML = `
              <div style="min-width:220px;max-width:280px;font-family:system-ui,-apple-system,sans-serif">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
                  <div style="width:36px;height:36px;border-radius:10px;background:${color}20;border:1px solid ${color}40;display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">${icon}</div>
                  <div style="min-width:0">
                    <div style="color:rgb(var(--fg));font-weight:700;font-size:13px;line-height:1.2;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${name}</div>
                    <div style="display:flex;align-items:center;gap:6px;margin-top:2px">
                      <span style="font-size:10px;color:${color};font-weight:600;text-transform:uppercase;letter-spacing:0.05em">${label}</span>
                      <span style="font-size:10px;color:rgb(var(--fg) / 0.35)">·</span>
                      <span style="font-size:10px;color:rgb(var(--fg) / 0.5)">${distLabel} away</span>
                    </div>
                  </div>
                </div>
                ${badges.length ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin-bottom:8px">${badges.join('')}</div>` : ''}
                ${rows.length ? `<div style="display:flex;flex-direction:column;gap:5px;font-size:11px;color:rgb(var(--fg) / 0.7);border-top:1px solid rgb(var(--fg) / 0.08);padding-top:8px">${rows.join('')}</div>` : '<div style="font-size:11px;color:rgb(var(--fg) / 0.35);border-top:1px solid rgb(var(--fg) / 0.08);padding-top:8px">No additional details available</div>'}
                <div style="margin-top:8px;display:flex;gap:6px">
                  <a href="https://www.google.com/maps/dir/?api=1&destination=${el.lat},${el.lon}" target="_blank" rel="noopener"
                     style="flex:1;text-align:center;font-size:10px;font-weight:600;padding:6px 0;border-radius:8px;background:${color}18;border:1px solid ${color}35;color:${color};text-decoration:none;transition:background 0.2s"
                     onmouseover="this.style.background='${color}30'" onmouseout="this.style.background='${color}18'">
                    🧭 Directions
                  </a>
                  ${phone ? `<a href="tel:${phone}" style="flex:1;text-align:center;font-size:10px;font-weight:600;padding:6px 0;border-radius:8px;background:rgb(var(--fg) / 0.05);border:1px solid rgb(var(--fg) / 0.12);color:rgb(var(--fg) / 0.7);text-decoration:none;transition:background 0.2s" onmouseover="this.style.background='rgb(var(--fg) / 0.1)'" onmouseout="this.style.background='rgb(var(--fg) / 0.05)'">📞 Call</a>` : ''}
                </div>
              </div>
            `;

            const popup = new mapboxgl.Popup({
              closeButton: true,
              closeOnClick: true,
              maxWidth: '300px',
              offset: 20,
              className: 'safe-zone-popup',
            })
              .setLngLat([el.lon, el.lat])
              .setHTML(popupHTML)
              .addTo(map.current);

            markersRef.current['__sz_popup__'] = popup;
            popup.on('close', () => { delete markersRef.current['__sz_popup__']; });
          });

          const id = `${SZ}${el.id || i}`;
          markersRef.current[id] = new mapboxgl.Marker({ element: dom, anchor: 'center' })
            .setLngLat([el.lon, el.lat])
            .addTo(map.current);
        });
      })
      .catch(() => {});
  }, [showSafeZones, userLocation, mapReady]);

  return (
    <>
      <style>{`
        @keyframes markerPulse {
          0%, 100% { box-shadow: 0 0 8px var(--shadow-color, rgba(59,130,246,0.5)); }
          50% { box-shadow: 0 0 20px var(--shadow-color, rgba(59,130,246,0.8)); }
        }
        @keyframes userPulse {
          0%, 100% { box-shadow: 0 0 0 6px rgba(59,130,246,0.2), 0 0 15px rgba(59,130,246,0.4); }
          50% { box-shadow: 0 0 0 12px rgba(59,130,246,0.1), 0 0 30px rgba(59,130,246,0.6); }
        }
        @keyframes ping {
          75%, 100% { transform: scale(2); opacity: 0; }
        }
      `}</style>
      <div ref={mapContainer} className="absolute inset-0 w-full h-full" style={{ zIndex: 0 }} />
      {!mapReady && (
        <div className="absolute inset-0 bg-background flex items-center justify-center z-10">
          <div className="text-center space-y-4">
            <div className="w-12 h-12 border-2 border-primary/30 border-t-primary rounded-full animate-spin mx-auto" />
            <p className="text-foreground/60 text-sm">Initializing Map...</p>
          </div>
        </div>
      )}
    </>
  );
}

function escapeHtml(value) {
  const node = document.createElement('span'); node.textContent = value; return node.innerHTML.replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}
export default function MapView(props) {
  const quality = useSafetyStore(s => s.quality);
  const [mapError, setMapError] = useState(false);
  const available = !!import.meta.env.VITE_MAPBOX_TOKEN && import.meta.env.VITE_MAPBOX_TOKEN !== 'pk.demo';
  if (!available || quality === 'offline' || mapError || !mapboxgl.supported()) return <OfflineMapView {...props} reason={quality === 'offline' ? 'Offline — base map unavailable' : 'Base map unavailable or not configured'} />;
  return <LiveMapView {...props} onMapError={() => setMapError(true)} />;
}
