import { motion } from 'framer-motion';
import { Plus, Siren, Navigation, Share2 } from 'lucide-react';

import useAppStore from '../../store/useAppStore';
import LocationSharePanel from '../../features/share/LocationSharePanel';
import { useZoneRisk } from '../../hooks/useZoneRisk';

export default function BottomBar({ onEmergency }) {
  const { theme, liveIncidents, setReportPanelOpen, sosActive, isAuthenticated, shareActive, viewport } = useAppStore();
  const sharePanelOpen = useAppStore(s => s.sharePanelOpen), setSharePanelOpen = useAppStore(s => s.setSharePanelOpen);

  const { data: zoneRiskData, isLoading } = useZoneRisk(viewport?.lat, viewport?.lng);
  const riskScore = zoneRiskData?.zone_risk;
  const riskAvailable = Number.isFinite(riskScore);

  const riskColor = !riskAvailable ? 'rgb(var(--fg) / .7)' : theme === 'light'
    ? riskScore > 70 ? '#b91c1c' : riskScore > 40 ? '#92400e' : '#047857'
    : riskScore > 70 ? '#EF4444' : riskScore > 40 ? '#F59E0B' : '#10B981';
  const factorsText = isLoading
    ? 'Calculating risk...'
    : (zoneRiskData?.factors?.length > 0 ? zoneRiskData.factors.join(' · ') : 'Insufficient current information');

  return (
    <>
      <motion.div
        initial={{ y: 80, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.4, ease: 'easeOut', delay: 0.3 }}
        className="absolute bottom-6 inset-x-4 z-30 flex justify-center pointer-events-none"
      >
        {/* Centred with flexbox: framer-motion owns this wrapper's transform. */}
        <div className="pointer-events-auto max-w-full flex items-center gap-3 bg-surface/95 backdrop-blur-2xl border border-border/10 rounded-2xl px-4 py-3 shadow-card">
          {/* Risk Score */}
          <div className="flex items-center gap-2 pr-3 border-r border-border/10" title={factorsText}>
            <div className="relative w-8 h-8">
              <svg className="w-8 h-8 -rotate-90" viewBox="0 0 32 32">
                <circle cx="16" cy="16" r="12" fill="none" stroke="rgb(var(--fg) / 0.1)" strokeWidth="3" />
                <circle
                  cx="16" cy="16" r="12" fill="none"
                  stroke={isLoading ? 'rgb(var(--fg) / 0.2)' : riskColor}
                  strokeWidth="3"
                  strokeDasharray={`${(riskAvailable ? riskScore / 100 : 0) * 75.4} 75.4`}
                  strokeLinecap="round"
                />
              </svg>
              <span className={`absolute inset-0 flex items-center justify-center text-[8px] font-bold ${isLoading ? 'animate-pulse' : ''}`} style={{ color: isLoading ? 'rgb(var(--fg))' : riskColor }}>
                {isLoading ? '...' : riskAvailable ? riskScore : '—'}
              </span>
            </div>
            <div>
              <div className="text-[9px] text-foreground/65 uppercase tracking-wider">Risk</div>
              <div className="text-xs font-semibold" style={{ color: riskColor }}>
                {!riskAvailable ? 'Unavailable' : riskScore > 70 ? 'Elevated' : riskScore > 40 ? 'Moderate' : 'Lower estimate'}
              </div>
              <div className="text-[9px] text-foreground/65 max-w-[90px] truncate">{factorsText}</div>
            </div>
          </div>

          {/* Report Button */}
          <motion.button
            whileHover={{ scale: 1.05 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setReportPanelOpen(true)}
            className="flex items-center gap-2 bg-primary/20 border border-primary/40 rounded-xl px-4 py-2 min-h-[44px]
                       text-primary hover:bg-primary/30 hover:border-primary/60 transition-all duration-200"
          >
            <Plus className="w-4 h-4" />
            <span className="text-sm font-semibold">Report</span>
          </motion.button>

          {/* Share Location */}
          {isAuthenticated && (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={() => setSharePanelOpen(true)}
              title="Share My Location"
              aria-label="Share My Location"
              className={`flex items-center justify-center gap-2 border rounded-xl px-3 py-2 min-h-[44px] min-w-[44px] transition-all duration-200
                ${shareActive
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.3)]'
                  : 'bg-foreground/5 border-border/10 text-foreground/65 hover:bg-foreground/10 hover:text-foreground'
                }`}
            >
              <Share2 className="w-4 h-4" />
              {shareActive && <span className="text-xs font-semibold">Live</span>}
            </motion.button>
          )}

          {/* SOS Button */}
          {isAuthenticated && (
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              onClick={onEmergency}
              className={`flex items-center gap-2 border rounded-xl px-4 py-2 min-h-[44px] transition-all duration-200
                ${sosActive
                  ? 'bg-red-500 border-red-400 text-on-accent shadow-glow-red animate-pulse'
                  : 'bg-red-500/15 border-red-500/40 text-red-400 hover:bg-red-500/25'
                }`}
            >
              <Siren className="w-4 h-4" />
              <span className="text-sm font-semibold">{sosActive ? 'ACTIVE' : 'SOS'}</span>
            </motion.button>
          )}

          {/* Stats */}
          <div className="flex items-center gap-1.5 pl-3 border-l border-border/10 text-foreground/65">
            <Navigation className="w-3.5 h-3.5" />
            <span className="text-xs">{liveIncidents.length}</span>
          </div>
        </div>
      </motion.div>

      <LocationSharePanel open={sharePanelOpen} onClose={() => setSharePanelOpen(false)} />
    </>
  );
}
