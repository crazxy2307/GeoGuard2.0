import { motion, AnimatePresence } from 'framer-motion';
import { Shield, Search, Wifi, WifiOff, BarChart2, Menu, Brain, Radio, MapPin, Newspaper } from 'lucide-react';
import { useState, useEffect } from 'react';
import useAppStore from '../../store/useAppStore';
import { LiveBadge } from '../ui/Badge';

export default function TopBar({ onMenuOpen }) {
  const {
    socketConnected, connectedUsers, notifications,
    setAnalyticsPanelOpen, setNewsPanelOpen,
    liveMode, toggleLiveMode, setAiAssistantOpen, setView
  } = useAppStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);

  // Search logic
  useEffect(() => {
    if (!searchQuery.trim()) { setSuggestions([]); return; }
    const timer = setTimeout(async () => {
      const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
      const { userLocation, viewport, liveIncidents } = useAppStore.getState();
      const prox = userLocation || viewport;
      let mapboxResults = [];
      if (MAPBOX_TOKEN && MAPBOX_TOKEN !== 'pk.demo') {
        try {
          const proximityParam = prox ? `&proximity=${prox.lng},${prox.lat}` : '';
          const res = await fetch(
            `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(searchQuery)}.json?access_token=${MAPBOX_TOKEN}&types=place,locality,neighborhood,address,poi,region,district&limit=5${proximityParam}`
          );
          const data = await res.json();
          mapboxResults = data.features?.map(f => ({ type: 'location', id: f.id, text: f.place_name, center: f.center })) || [];
        } catch { mapboxResults = []; }
      }

      const q = searchQuery.toLowerCase();
      const incidentResults = liveIncidents
        .filter(i => (i.title || '').toLowerCase().includes(q) || (i.address || '').toLowerCase().includes(q) || (i.city || '').toLowerCase().includes(q))
        .map(i => ({
          type: 'incident',
          id: i.id || i._id,
          text: i.title,
          data: {
            ...i,
            lng: i.lng ?? i.location?.coordinates?.[0],
            lat: i.lat ?? i.location?.coordinates?.[1],
          },
        }))
        .filter(s => s.data.lng != null && s.data.lat != null)
        .slice(0, 3);

      setSuggestions([...incidentResults, ...mapboxResults]);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleSelect = (s) => {
    setShowDropdown(false);
    setSearchQuery('');
    if (s.type === 'location' && s.center) {
      useAppStore.getState().setViewport({ lng: s.center[0], lat: s.center[1], zoom: 14 });
      useAppStore.getState().setMapFocus({ lng: s.center[0], lat: s.center[1], zoom: 14, _ts: Date.now() });
    } else if (s.type === 'incident' && s.data) {
      useAppStore.getState().setViewport({ lng: s.data.lng, lat: s.data.lat, zoom: 15 });
      useAppStore.getState().setMapFocus({ lng: s.data.lng, lat: s.data.lat, zoom: 15, _ts: Date.now() });
      useAppStore.getState().setSelectedIncident(s.data);
    }
  };

  const handleKeyDown = async (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (suggestions.length > 0) {
      handleSelect(suggestions[0]);
      return;
    }
    const q = searchQuery.trim();
    if (!q) return;
    const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN;
    if (MAPBOX_TOKEN && MAPBOX_TOKEN !== 'pk.demo') {
      try {
        const res = await fetch(
          `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?access_token=${MAPBOX_TOKEN}&limit=1`
        );
        const data = await res.json();
        const first = data.features?.[0];
        if (first?.center) {
          handleSelect({ type: 'location', id: first.id, text: first.place_name, center: first.center });
        }
      } catch { /* Keep the current map when search is unavailable. */ }
    }
  };

  return (
    <motion.div
      initial={{ y: -60, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.4, ease: 'easeOut' }}
      className="map-topbar absolute top-4 left-4 right-4 z-30 pointer-events-auto"
    >
      <div className="flex items-center gap-3">
        {/* Logo */}
        <div
          className="topbar-brand flex items-center gap-2.5 glass-panel rounded-2xl px-4 py-2.5 shadow-card flex-shrink-0 cursor-pointer hover:border-primary/50 transition-colors"
          onClick={() => setView('landing')}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setView('landing'); } }}
          role="button"
          tabIndex={0}
          aria-label="GeoGuard — return to home"
          title="Return to Home"
        >
          <div className="topbar-brand-mark relative">
            <div className="w-8 h-8 rounded-xl bg-primary/20 border border-primary/30 flex items-center justify-center">
              <Shield className="w-4 h-4 text-primary" />
            </div>
            <div className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-primary animate-pulse" />
          </div>
          <div className="topbar-brand-text hidden sm:block">
            <div className="flex items-center gap-2">
              <h1 className="text-foreground font-bold text-lg tracking-tight">GeoGuard</h1>
              {/* Live mode indicator */}
              <AnimatePresence>
                {liveMode && socketConnected && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.8 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.8 }}
                    className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-red-500/20 text-red-400 border border-red-500/30 flex items-center gap-1"
                  >
                    <span className="w-1 h-1 rounded-full bg-red-400 animate-ping" />
                    LIVE
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
            <div className="flex items-center gap-1.5 mt-0.5">
              {socketConnected
                ? <Wifi className="w-2.5 h-2.5 text-emerald-400" />
                : <WifiOff className="w-2.5 h-2.5 text-red-400" />
              }
              <span className="micro-label">
                {socketConnected
                  ? (connectedUsers > 0 ? `${connectedUsers} online` : 'connected')
                  : 'connecting...'}
              </span>
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="topbar-search flex-1 relative">
          <div className="glass-panel rounded-2xl shadow-card overflow-hidden focus-within:ring-2 focus-within:ring-blue-400">
            <div className="flex items-center px-4 gap-3">
              <Search className="w-4 h-4 text-foreground/65 flex-shrink-0" />
              <input
                type="search"
                enterKeyHint="search"
                aria-label="Search locations and incidents"
                placeholder="Search locations, incidents..."
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setShowDropdown(true); }}
                onKeyDown={handleKeyDown}
                onFocus={() => { useAppStore.getState().closePanels(); setShowDropdown(true); }}
                onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
                className="flex-1 min-w-0 min-h-[44px] py-2.5 bg-transparent text-sm placeholder-foreground/65 outline-none"
                style={{ color: 'rgb(var(--fg))', caretColor: '#3B82F6' }}
              />
              {liveMode && socketConnected && <span className="desktop-secondary"><LiveBadge /></span>}
            </div>
          </div>

          {/* Autocomplete Dropdown */}
          <AnimatePresence>
            {showDropdown && suggestions.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                className="absolute top-full left-0 right-0 mt-2 bg-surface/95 backdrop-blur-xl border border-border/10 shadow-xl rounded-2xl overflow-hidden z-50 py-1"
              >
                {suggestions.map((s, i) => (
                  <button
                    key={`${s.id}-${i}`}
                    onClick={() => handleSelect(s)}
                    className="w-full text-left px-4 py-2.5 flex items-start gap-3 hover:bg-foreground/5 transition-colors"
                  >
                    <div className="mt-0.5">
                      {s.type === 'incident' ? (
                        <Shield className="w-4 h-4 text-primary" />
                      ) : (
                        <MapPin className="w-4 h-4 text-foreground/65" />
                      )}
                    </div>
                    <div>
                      <p className="text-foreground text-sm font-medium leading-tight">{s.text}</p>
                      <p className="text-foreground/65 text-[10px] uppercase mt-0.5 tracking-wider">
                        {s.type === 'incident' ? 'Incident' : 'Location'}
                      </p>
                    </div>
                  </button>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Action buttons */}
        <div className="topbar-actions flex items-center gap-2">
          {/* News */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setNewsPanelOpen(true)}
            title="Safety News"
            className="w-10 h-10 glass-panel rounded-xl flex items-center justify-center text-foreground/70 hover:text-foreground
                       shadow-card transition-all duration-200 hover:border-primary/40"
          >
            <Newspaper className="w-4 h-4" />
          </motion.button>

          {/* AI Assistant */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setAiAssistantOpen(true)}
            title="AI Safety Assistant"
            className="w-10 h-10 glass-panel rounded-xl flex items-center justify-center text-foreground/70 hover:text-foreground
                       shadow-card transition-all duration-200 hover:border-primary/40"
          >
            <Brain className="w-4 h-4" />
          </motion.button>

          {/* Live mode toggle */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={toggleLiveMode}
            title={liveMode ? 'Disable live mode' : 'Enable live mode'}
            className={`w-10 h-10 glass-panel rounded-xl flex items-center justify-center shadow-card transition-all duration-200
              ${liveMode ? 'text-red-400 border-red-500/40 bg-red-500/10' : 'text-foreground/70 hover:text-foreground'}`}
          >
            <Radio className="w-4 h-4" />
          </motion.button>

          {/* Analytics */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setAnalyticsPanelOpen(true)}
            title="Analytics"
            className="w-10 h-10 glass-panel rounded-xl flex items-center justify-center text-foreground/70 hover:text-foreground
                       shadow-card transition-all duration-200"
          >
            <BarChart2 className="w-4 h-4" />
          </motion.button>

          {/* Menu */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={onMenuOpen}
            title="Menu"
            aria-label="Menu"
            className="w-10 h-10 glass-panel rounded-xl flex items-center justify-center text-foreground/70 hover:text-foreground
                       shadow-card transition-all duration-200 relative"
          >
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 text-on-accent text-[9px] font-bold rounded-full flex items-center justify-center">
                {notifications.length}
              </span>
            )}
            <Menu className="w-4 h-4" />
          </motion.button>
        </div>
      </div>
    </motion.div>
  );
}
