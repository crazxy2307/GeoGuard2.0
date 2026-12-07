import AppDrawer from '../../components/ui/AppDrawer';
import { useState, useRef, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  Navigation, Shield, Zap, MapPin, AlertTriangle,
  Clock, Route, Car, Bike, Footprints, Siren, CheckCircle2,
} from 'lucide-react';
import useAppStore from '../../store/useAppStore';
import Button from '../../components/ui/Button';
import { getSeverityColor } from '../../utils/helpers';
import { routesApi } from '../../services/api';
import { computeSafeAndFastRoutes, haversineMeters } from '../../utils/safeRouting';

const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;

import { useZoneRisk } from '../../hooks/useZoneRisk';
function formatDuration(seconds) {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function formatDistance(meters) {
  if (meters < 1000) return `${Math.round(meters)}m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function formatSuggestionDist(meters) {
  if (meters < 1000) return `${Math.round(meters)} m`;
  if (meters < 10000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters / 1000)} km`;
}

const ALL_ROUTE_LAYER_IDS = [
  'route-safe-casing',
  'route-safe',
  'route-safe-conn',
  'route-safe-dest',
  'route-fast-casing',
  'route-fast',
  'route-fast-conn',
  'route-fast-dest',
  'route-hazards-ring',
  'route-hazards-core',
];

const ALL_ROUTE_SOURCE_IDS = [
  'route-safe-src',
  'route-safe-src-conn',
  'route-safe-src-dest',
  'route-fast-src',
  'route-fast-src-conn',
  'route-fast-src-dest',
  'route-hazards-src',
];

function clearAllRouteLayers(map) {
  if (!map || !map.getStyle) return;
  try {
    ALL_ROUTE_LAYER_IDS.forEach((id) => {
      if (map.getLayer?.(id)) map.removeLayer(id);
    });
    ALL_ROUTE_SOURCE_IDS.forEach((id) => {
      if (map.getSource?.(id)) map.removeSource(id);
    });
  } catch {
    // Map style might be mid-reload
  }
}

function LocationInput({ value, onChange, onSelectCoords, placeholder, icon: Icon, iconColor, iconClass, userLocation }) {
  const [suggestions, setSuggestions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const userLocRef = useRef(userLocation);

  useEffect(() => {
    userLocRef.current = userLocation;
  }, [userLocation]);

  useEffect(() => {
    if (!value || value.toLowerCase().trim() === 'my location') {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      const token = import.meta.env.VITE_MAPBOX_TOKEN;
      if (!token || token === 'pk.demo') return;
      try {
        const loc = userLocRef.current || useAppStore.getState().viewport;
        const proximityParam = loc ? `&proximity=${loc.lng},${loc.lat}` : '';
        const res = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(value)}.json?access_token=${token}&types=place,locality,neighborhood,district,address,poi&limit=6${proximityParam}`
        );
        const data = await res.json();
        setSuggestions(data.features || []);
      } catch {
        // ignore network errors during typing
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <div className="relative">
      {Icon && <Icon className={`absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 ${iconColor}`} />}
      {iconClass && <div className={`absolute left-3 top-1/2 -translate-y-1/2 ${iconClass}`} />}
      <input
        value={value}
        onChange={(e) => { onChange(e.target.value); setShowDropdown(true); }}
        onFocus={() => setShowDropdown(true)}
        onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
        placeholder={placeholder}
        className="input-glass pl-8 text-sm w-full"
      />
      {showDropdown && suggestions.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-surface border border-border/10 shadow-lg rounded-xl overflow-hidden z-50">
          {suggestions.map(s => {
            const dist = userLocation && s.center
              ? haversineMeters(userLocation.lng, userLocation.lat, s.center[0], s.center[1])
              : null;
            return (
              <button
                key={s.id}
                onClick={() => { onChange(s.place_name); onSelectCoords?.(s.center); setShowDropdown(false); }}
                className="w-full text-left px-3 py-2.5 hover:bg-foreground/8 transition-colors flex items-start gap-2 group"
              >
                <MapPin className="w-3 h-3 text-foreground/65 mt-0.5 flex-shrink-0 group-hover:text-primary" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-foreground/80 group-hover:text-foreground truncate">
                    {s.text || s.place_name.split(',')[0]}
                  </p>
                  <p className="text-[10px] text-foreground/65 truncate mt-0.5">
                    {s.place_name}
                  </p>
                </div>
                {dist != null && (
                  <span className="text-[10px] text-foreground/65 flex-shrink-0 mt-0.5">
                    {formatSuggestionDist(dist)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function RoutingPanel({ mapRef }) {
  const { routingPanelOpen, setRoutingPanelOpen, liveIncidents, userLocation, viewport } = useAppStore();
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [originCoordsState, setOriginCoordsState] = useState(null);
  const [destCoordsState, setDestCoordsState] = useState(null);
  const [routeType, setRouteType] = useState('safe');
  const [transportMode, setTransportMode] = useState('driving');
  const [routes, setRoutes] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [activeRoute, setActiveRoute] = useState('safe');
  const watchIdRef = useRef(null);

  const {
    setNavigation,
    setJourneyCompleted,
    journeyActive,
  } = useAppStore();

  const { data: zoneRiskData, isLoading: riskLoading } = useZoneRisk(viewport?.lat, viewport?.lng);
  const areaRiskScore = zoneRiskData?.zone_risk || 0;

  const startJourney = () => {
    if (!routes || !activeRoute) return;
    const selectedRoute = routes[activeRoute];
    if (!selectedRoute) return;

    setNavigation({
      route: selectedRoute,
      distance: selectedRoute.distance,
      duration: selectedRoute.duration,
      riskLevel: selectedRoute.risk > 60 ? 'high' : selectedRoute.risk > 30 ? 'medium' : 'low',
      transportMode,
      destCoords: routes.destCoords,
      steps: selectedRoute.steps || [],
      hazardCount: selectedRoute.hazardCount || 0,
    });
    useAppStore.getState().setJourneyActive(true);
    setJourneyCompleted(false);

    // Close panel, keep route visible on map
    setRoutingPanelOpen(false);

    if (watchIdRef.current) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    if ('geolocation' in navigator) {
      watchIdRef.current = navigator.geolocation.watchPosition(
        (pos) => {
          const { longitude: lng, latitude: lat } = pos.coords;
          const store = useAppStore.getState();
          const prevLoc = store.userLocation;
          store.setUserLocation({ lng, lat, accuracy: pos.coords.accuracy, timestamp: pos.timestamp, source: 'browser' });

          if (mapRef?.current) {
            let bearing = mapRef.current.getBearing();
            const posHeading = pos.coords.heading;

            if (posHeading != null && !isNaN(posHeading)) {
              bearing = posHeading;
            } else if (prevLoc) {
              const y = Math.sin((lng - prevLoc.lng) * Math.PI / 180) * Math.cos(lat * Math.PI / 180);
              const x =
                Math.cos(prevLoc.lat * Math.PI / 180) * Math.sin(lat * Math.PI / 180) -
                Math.sin(prevLoc.lat * Math.PI / 180) * Math.cos(lat * Math.PI / 180) * Math.cos((lng - prevLoc.lng) * Math.PI / 180);
              const calcBearing = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;

              if (haversineMeters(prevLoc.lng, prevLoc.lat, lng, lat) > 2) {
                bearing = calcBearing;
              }
            }

            mapRef.current.easeTo({
              center: [lng, lat],
              bearing,
              pitch: 60,
              duration: 1000,
              easing: (t) => t * (2 - t),
            });
          }

          const dest = routes.destCoords;
          if (dest) {
            const dist = haversineMeters(lng, lat, dest[0], dest[1]);
            if (dist < 100) {
              store.setJourneyActive(false);
              store.setJourneyCompleted(true);
              if (watchIdRef.current) {
                navigator.geolocation.clearWatch(watchIdRef.current);
                watchIdRef.current = null;
              }
            }
          }
        },
        (err) => console.warn('Geolocation error:', err),
        { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
      );
    }
  };

  const prevJourneyActive = useRef(journeyActive);
  useEffect(() => {
    // Clear geolocation watcher and map route if navigation is stopped via NavigationHUD or arrival
    if (prevJourneyActive.current && !journeyActive) {
      if (watchIdRef.current) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setRoutes(null);
      clearAllRouteLayers(mapRef?.current);
    }
    prevJourneyActive.current = journeyActive;
  }, [journeyActive, mapRef]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (routingPanelOpen && userLocation && !origin) {
      setOrigin('My location');
    }
  }, [routingPanelOpen, userLocation, origin]);

  const close = () => {
    setRoutingPanelOpen(false);
    setRoutes(null);
    setError('');
    clearAllRouteLayers(mapRef?.current);
  };

  const drawRouteOnMap = useCallback((
    route,
    sourceId,
    layerId,
    color,
    { isSecondary = false, exactDestCoords = null } = {}
  ) => {
    const map = mapRef?.current;
    if (!map?.getStyle || !route?.geometry?.coordinates?.length) return;

    map.addSource(sourceId, {
      type: 'geojson',
      data: { type: 'Feature', geometry: route.geometry },
    });

    map.addLayer({
      id: layerId + '-casing',
      type: 'line',
      source: sourceId,
      paint: {
        'line-color': '#000',
        'line-width': isSecondary ? 5 : 9,
        'line-opacity': isSecondary ? 0.2 : 0.4,
      },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    });

    map.addLayer({
      id: layerId,
      type: 'line',
      source: sourceId,
      paint: {
        'line-color': color,
        'line-width': isSecondary ? 3.5 : 5.5,
        'line-opacity': isSecondary ? 0.45 : 0.95,
        ...(isSecondary && { 'line-dasharray': [2, 2] }),
      },
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    });

    if (isSecondary) return;

    const coords = route.geometry.coordinates;
    const roadEnd = coords[coords.length - 1];
    const destPoint = exactDestCoords || roadEnd;

    if (exactDestCoords && (roadEnd[0] !== exactDestCoords[0] || roadEnd[1] !== exactDestCoords[1])) {
      map.addSource(sourceId + '-conn', {
        type: 'geojson',
        data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [roadEnd, exactDestCoords] } },
      });
      map.addLayer({
        id: layerId + '-conn',
        type: 'line',
        source: sourceId + '-conn',
        paint: {
          'line-color': color,
          'line-width': 3,
          'line-opacity': 0.6,
          'line-dasharray': [1, 2],
        },
      });
    }

    map.addSource(sourceId + '-dest', {
      type: 'geojson',
      data: { type: 'Feature', geometry: { type: 'Point', coordinates: destPoint } },
    });

    map.addLayer({
      id: layerId + '-dest',
      type: 'circle',
      source: sourceId + '-dest',
      paint: {
        'circle-radius': 8,
        'circle-color': color,
        'circle-stroke-width': 3,
        'circle-stroke-color': '#ffffff',
        'circle-pitch-alignment': 'map',
      },
    });
  }, [mapRef]);

  const drawRouteHazardsOnMap = useCallback((hazards = []) => {
    const map = mapRef?.current;
    if (!map?.getStyle || !hazards.length) return;

    const unique = new Map();
    hazards.forEach((h) => {
      if (h?.lng != null && h?.lat != null && !unique.has(h.id)) {
        unique.set(h.id, h);
      }
    });

    const features = Array.from(unique.values()).map((h) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
      properties: { severity: h.severity, title: h.title },
    }));

    if (!features.length) return;

    map.addSource('route-hazards-src', {
      type: 'geojson',
      data: { type: 'FeatureCollection', features },
    });

    map.addLayer({
      id: 'route-hazards-ring',
      type: 'circle',
      source: 'route-hazards-src',
      paint: {
        'circle-radius': 22,
        'circle-color': 'rgba(239, 68, 68, 0.14)',
        'circle-stroke-width': 2,
        'circle-stroke-color': 'rgba(239, 68, 68, 0.75)',
        'circle-pitch-alignment': 'map',
      },
    });

    map.addLayer({
      id: 'route-hazards-core',
      type: 'circle',
      source: 'route-hazards-src',
      paint: {
        'circle-radius': 5,
        'circle-color': '#EF4444',
        'circle-stroke-width': 2,
        'circle-stroke-color': '#ffffff',
        'circle-pitch-alignment': 'map',
      },
    });
  }, [mapRef]);

  useEffect(() => {
    const map = mapRef?.current;
    if (!map?.getStyle) return;

    const renderRoutes = () => {
      clearAllRouteLayers(map);
      if (!routes || !activeRoute) return;

      const isSame = routes.summary?.isSameRoute;

      // Draw unselected route faintly underneath for visual detour comparison
      if (!isSame) {
        if (activeRoute === 'safe' && routes.fast) {
          drawRouteOnMap(routes.fast, 'route-fast-src', 'route-fast', '#3B82F6', {
            isSecondary: true,
          });
        } else if (activeRoute === 'fast' && routes.safe) {
          drawRouteOnMap(routes.safe, 'route-safe-src', 'route-safe', '#10B981', {
            isSecondary: true,
          });
        }
      }

      // Draw selected route on top
      if (activeRoute === 'safe' && routes.safe) {
        drawRouteOnMap(routes.safe, 'route-safe-src', 'route-safe', '#10B981', {
          isSecondary: false,
          exactDestCoords: routes.destCoords,
        });
      } else if (activeRoute === 'fast' && routes.fast) {
        drawRouteOnMap(routes.fast, 'route-fast-src', 'route-fast', '#3B82F6', {
          isSecondary: false,
          exactDestCoords: routes.destCoords,
        });
      }

      // Highlight hazards intersecting either route so users see why the safest path detours
      const combinedHazards = [
        ...(routes.safe?.hazards || []),
        ...(routes.fast?.hazards || []),
      ];
      drawRouteHazardsOnMap(combinedHazards);
    };

    renderRoutes();
    map.on?.('style.load', renderRoutes);
    return () => {
      map.off?.('style.load', renderRoutes);
    };
  }, [routes, activeRoute, mapRef, drawRouteOnMap, drawRouteHazardsOnMap]);

  const handleSelectRouteChoice = (choice) => {
    setRouteType(choice);
    if (routes) setActiveRoute(choice);
  };

  const handleGetRoutes = async () => {
    if (!origin.trim() || !destination.trim()) {
      setError('Enter both origin and destination');
      return;
    }
    setLoading(true);
    setError('');
    setRoutes(null);

    try {
      let originCoords =
        origin.toLowerCase().includes('my location') && userLocation
          ? [userLocation.lng, userLocation.lat]
          : originCoordsState || null;
      let destCoords = destCoordsState || null;

      if (MAPBOX_TOKEN && MAPBOX_TOKEN !== 'pk.demo') {
        const proximityParam = userLocation ? `&proximity=${userLocation.lng},${userLocation.lat}` : '';
        const geocode = async (query) => {
          const r = await fetch(
            `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json?access_token=${MAPBOX_TOKEN}&limit=1${proximityParam}`
          );
          const d = await r.json();
          return d.features?.[0]?.center;
        };

        if (!originCoords && !origin.toLowerCase().includes('my location')) {
          originCoords = await geocode(origin);
        }
        if (!originCoords && userLocation) {
          originCoords = [userLocation.lng, userLocation.lat];
        }
        if (!destCoords) {
          destCoords = await geocode(destination);
        }
      }

      if (!originCoords) {
        if (!userLocation) throw new Error('Choose an origin or provide your position.');
        originCoords = [userLocation.lng, userLocation.lat];
      }
      if (!destCoords) {
        setError('Could not find destination location. Try selecting a suggestion.');
        setLoading(false);
        return;
      }

      const evaluated = await computeSafeAndFastRoutes({
        origin: originCoords,
        destination: destCoords,
        profile: transportMode,
        mapboxToken: MAPBOX_TOKEN,
        liveIncidents,
        routesApi,
      });

      const result = {
        fast: evaluated.fast,
        safe: evaluated.safe,
        summary: evaluated.summary,
        originCoords,
        destCoords,
      };

      setRoutes(result);
      setActiveRoute(routeType);

      if (mapRef?.current?.getStyle && MAPBOX_TOKEN !== 'pk.demo') {
        const allCoords = [
          ...(result.safe?.geometry?.coordinates || []),
          ...(result.fast?.geometry?.coordinates || []),
        ];
        if (allCoords.length) {
          const bounds = allCoords.reduce(
            (b, c) => [
              [Math.min(b[0][0], c[0]), Math.min(b[0][1], c[1])],
              [Math.max(b[1][0], c[0]), Math.max(b[1][1], c[1])],
            ],
            [
              [allCoords[0][0], allCoords[0][1]],
              [allCoords[0][0], allCoords[0][1]],
            ]
          );
          mapRef.current.fitBounds?.(bounds, { padding: 80 });
        }
      }
    } catch (err) {
      setError(err.message || 'Failed to fetch routes');
    } finally {
      setLoading(false);
    }
  };

  const selectedRouteObj = routes?.[activeRoute];
  const selectedHazards = selectedRouteObj?.hazards || [];
  const avoidedHazards =
    activeRoute === 'safe' && routes?.fast?.hazards?.length
      ? routes.fast.hazards.filter(
          (fh) => !selectedHazards.some((sh) => sh.id === fh.id)
        )
      : [];

  return (
    <AppDrawer open={routingPanelOpen} onClose={close} label="routes">
            <div className="routes-header p-5 border-b border-border/8">
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                    <Route className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div>
                    <h2 className="text-foreground font-bold">Smart Routing</h2>
                    <p className="text-foreground/65 text-xs">Avoid danger zones</p>
                  </div>
                </div>

              </div>
            </div>

            <div className="routes-form p-4 space-y-3 border-b border-border/8">
              <LocationInput
                value={origin}
                onChange={(v) => { setOrigin(v); setOriginCoordsState(null); }}
                onSelectCoords={(coords) => setOriginCoordsState(coords)}
                placeholder={userLocation ? 'My location' : 'Origin address...'}
                iconClass="w-2.5 h-2.5 rounded-full bg-blue-400 border-2 border-border/20"
                userLocation={userLocation}
              />
              <LocationInput
                value={destination}
                onChange={(v) => { setDestination(v); setDestCoordsState(null); }}
                onSelectCoords={(coords) => setDestCoordsState(coords)}
                placeholder="Destination address..."
                icon={MapPin}
                iconColor="text-red-400"
                userLocation={userLocation}
              />

              {error && <p className="text-red-400 text-xs">{error}</p>}

              {/* Transport Mode toggle */}
              <div className="route-modes flex gap-1.5 pt-1">
                {[
                  { id: 'driving', icon: Car, label: 'Car' },
                  { id: 'cycling', icon: Bike, label: 'Bike' },
                  { id: 'walking', icon: Footprints, label: 'Walk' },
                  { id: 'driving-traffic', icon: Siren, label: 'Emergency' },
                ].map(({ id, icon: Icon, label }) => (
                  <button
                    key={id}
                    onClick={() => setTransportMode(id)}
                    className={`flex-1 flex flex-col items-center justify-center gap-1 py-2 rounded-xl text-[10px] font-semibold border transition-all
                      ${transportMode === id
                        ? 'bg-blue-500/20 border-blue-500/50 text-blue-400'
                        : 'bg-foreground/5 border-border/10 text-foreground/65 hover:text-foreground/70'
                      }`}
                  >
                    <Icon className="w-4 h-4 mb-0.5" />
                    {label}
                  </button>
                ))}
              </div>

              {/* Route preference toggle */}
              <div className="route-prefs flex gap-2">
                {[
                  { id: 'safe', icon: Shield, label: 'Lower estimated risk', color: 'emerald' },
                  { id: 'fast', icon: Zap, label: 'Fastest', color: 'amber' },
                ].map(({ id, icon: Icon, label, color }) => (
                  <button
                    key={id}
                    onClick={() => handleSelectRouteChoice(id)}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-semibold border transition-all
                      ${routeType === id
                        ? color === 'emerald'
                          ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                          : 'bg-blue-500/20 border-blue-500/50 text-blue-400'
                        : 'bg-foreground/5 border-border/10 text-foreground/65 hover:text-foreground/70'
                      }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {label}
                  </button>
                ))}
              </div>

              <Button onClick={handleGetRoutes} loading={loading} className="routes-submit w-full" size="sm">
                <Navigation className="w-4 h-4" /> Get Routes
              </Button>
            </div>

            {/* Route Results */}
            <div className="routes-results flex-1 overflow-y-auto p-4 space-y-3 scrollbar-thin">
              {routes ? (
                <>
                  <p className="text-foreground/40 text-xs font-semibold uppercase tracking-wider">Route Options</p>

                  {/* Safety summary banner */}
                  {routes.summary && (
                    <div
                      className={`p-2.5 rounded-xl border text-[11px] flex items-start gap-2 ${
                        routes.summary.riskReduction > 0 || routes.summary.avoidedHazardsCount > 0 || routes.summary.safestClear
                          ? 'bg-emerald-500/10 border-emerald-500/25 text-emerald-300'
                          : 'bg-amber-500/10 border-amber-500/25 text-amber-300'
                      }`}
                    >
                      {routes.summary.safestClear || routes.summary.riskReduction > 0 ? (
                        <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />
                      )}
                      <span>
                        {routes.summary.riskReduction > 0 || routes.summary.avoidedHazardsCount > 0
                          ? `Lower-risk option reduces the reported-hazard score by ${routes.summary.riskReduction} points${
                              routes.summary.avoidedHazardsCount > 0
                                ? ` and avoids ${routes.summary.avoidedHazardsCount} hazard${routes.summary.avoidedHazardsCount > 1 ? 's' : ''}`
                                : ''
                            }${routes.summary.extraMinutes > 0 ? ` (+${routes.summary.extraMinutes} min)` : ''}.`
                          : routes.summary.safestClear
                            ? 'No reported hazards were found near the fastest option. This does not guarantee safety.'
                            : `Best available path still passes near ${routes.safe.hazardCount} hazard${routes.safe.hazardCount > 1 ? 's' : ''}. Stay alert.`}
                      </span>
                    </div>
                  )}

                  {[
                    { key: 'safe', ...routes.safe },
                    { key: 'fast', ...routes.fast },
                  ].map((route) => {
                    const rColor = route.risk > 60 ? '#EF4444' : route.risk > 30 ? '#F59E0B' : '#10B981';
                    const isActive = activeRoute === route.key;
                    return (
                      <motion.button
                        key={route.key}
                        whileHover={{ scale: 1.01 }}
                        whileTap={{ scale: 0.99 }}
                        onClick={() => handleSelectRouteChoice(route.key)}
                        className={`route-card w-full text-left p-4 rounded-2xl border transition-all duration-200
                          ${isActive
                            ? 'bg-foreground/8 border-border/20 shadow-card'
                            : 'bg-foreground/3 border-border/8 hover:bg-foreground/6'
                          }`}
                      >
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-2">
                            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: route.color }} />
                            <span className="text-foreground font-semibold text-sm">{route.label}</span>
                            {route.isDetour && (
                              <span className="text-[9px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 rounded-full px-1.5 py-0.5">
                                Detour
                              </span>
                            )}
                          </div>
                          {isActive && (
                            <span className="text-[10px] bg-primary/20 text-primary border border-primary/30 rounded-full px-2 py-0.5">
                              Selected
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div className="text-center">
                            <Clock className="w-3.5 h-3.5 text-foreground/65 mx-auto mb-1" />
                            <p className="text-foreground font-bold text-sm">{formatDuration(route.duration)}</p>
                            <p className="text-foreground/65 text-[10px]">Duration</p>
                          </div>
                          <div className="text-center">
                            <Navigation className="w-3.5 h-3.5 text-foreground/65 mx-auto mb-1" />
                            <p className="text-foreground font-bold text-sm">{formatDistance(route.distance)}</p>
                            <p className="text-foreground/65 text-[10px]">Distance</p>
                          </div>
                          <div className="text-center">
                            <AlertTriangle className="w-3.5 h-3.5 mx-auto mb-1" style={{ color: rColor }} />
                            <p className="font-bold text-sm" style={{ color: rColor }}>{route.risk}%</p>
                            <p className="text-foreground/65 text-[10px]">Risk</p>
                          </div>
                        </div>

                        {/* Risk bar */}
                        <div className="mt-3 h-1.5 bg-foreground/10 rounded-full overflow-hidden">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${route.risk}%` }}
                            transition={{ duration: 0.8, ease: 'easeOut' }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: rColor }}
                          />
                        </div>
                      </motion.button>
                    );
                  })}

                  <Button onClick={startJourney} className="routes-start w-full mt-2" size="sm">
                    <Navigation className="w-4 h-4" /> Start Journey
                  </Button>

                  {/* Hazards along selected route */}
                  {selectedHazards.length > 0 && (
                    <div className="mt-2 p-3 bg-red-500/10 border border-red-500/25 rounded-xl">
                      <div className="flex items-center gap-2 mb-2">
                        <AlertTriangle className="w-4 h-4 text-red-400 flex-shrink-0" />
                        <span className="text-red-400 text-xs font-bold">
                          Hazards Near This Route ({selectedHazards.length})
                        </span>
                      </div>
                      {selectedHazards.slice(0, 4).map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => mapRef?.current?.flyTo?.({ center: [h.lng, h.lat], zoom: 15, duration: 900 })}
                          className="w-full flex items-center justify-between gap-2 py-1 text-left hover:bg-foreground/5 rounded px-1 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: getSeverityColor(h.severity) }}
                            />
                            <span className="text-foreground/75 text-xs truncate">{h.title}</span>
                          </div>
                          <span className="text-[10px] text-foreground/40 flex-shrink-0">
                            {h.distanceMeters}m away
                          </span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Hazards avoided by taking Safest over Fastest */}
                  {avoidedHazards.length > 0 && (
                    <div className="mt-2 p-3 bg-emerald-500/10 border border-emerald-500/25 rounded-xl">
                      <div className="flex items-center gap-2 mb-2">
                        <Shield className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                        <span className="text-emerald-400 text-xs font-bold">
                          Reported hazards bypassed ({avoidedHazards.length})
                        </span>
                      </div>
                      {avoidedHazards.slice(0, 3).map((h) => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => mapRef?.current?.flyTo?.({ center: [h.lng, h.lat], zoom: 15, duration: 900 })}
                          className="w-full flex items-center justify-between gap-2 py-1 text-left hover:bg-foreground/5 rounded px-1 transition-colors"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                              style={{ backgroundColor: getSeverityColor(h.severity) }}
                            />
                            <span className="text-foreground/70 text-xs truncate">{h.title}</span>
                          </div>
                          <span className="text-[10px] text-emerald-300/70 flex-shrink-0">Bypassed</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <div className="py-12 text-center space-y-3">
                  <div className="w-14 h-14 rounded-2xl bg-foreground/4 border border-border/8 flex items-center justify-center mx-auto">
                    <Route className="w-6 h-6 text-foreground/65" />
                  </div>
                  <div>
                    <p className="text-foreground/65 text-sm font-semibold">Plan your route</p>
                    <p className="text-foreground/65 text-xs mt-1">
                      {liveIncidents.length} incidents tracked in your area
                    </p>
                  </div>

                  {/* Area risk */}
                  <div className="bg-foreground/4 border border-border/8 rounded-xl p-3 text-left">
                    <p className="text-foreground/65 text-xs mb-2 font-semibold">Current Area Risk</p>
                    <div className="flex items-center gap-2">
                        {riskLoading ? (
                            <span className="text-foreground/70 text-xs animate-pulse">Calculating area risk score...</span>
                        ) : (
                          <>
                            <div className="flex-1 h-2 bg-foreground/10 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${areaRiskScore}%`,
                                  backgroundColor: areaRiskScore > 70 ? '#EF4444' : areaRiskScore > 40 ? '#F59E0B' : '#10B981',
                                }}
                              />
                            </div>
                            <span className="text-foreground/70 text-xs font-bold w-8">{areaRiskScore}%</span>
                          </>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
    </AppDrawer>
  );
}
