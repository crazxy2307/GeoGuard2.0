import AppDrawer from '../../components/ui/AppDrawer';
import { motion } from 'framer-motion';
import { SlidersHorizontal, Check } from 'lucide-react';
import useAppStore from '../../store/useAppStore';
import { INCIDENT_CATEGORIES, SEVERITY_COLORS } from "../../utils/constants";
import Button from '../../components/ui/Button';

export default function FilterPanel() {
  const open = useAppStore(s => s.filterPanelOpen), setOpen = useAppStore(s => s.setFilterPanelOpen);
  const { filters, setFilters, clearFilters } = useAppStore();
  const hasFilters = filters.category || filters.severity || filters.since;

  const TIME_OPTS = [
    { label: 'Live (6h)', ms: null },
    { label: '24h', ms: 86_400_000 },
    { label: 'Last Month', ms: 2_592_000_000 },
    { label: 'Till Date', ms: 'all' },
  ];

  return (
    <>
      <motion.button
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.95 }}
        onClick={() => setOpen(true)}
        className={`desktop-only absolute top-24 right-4 z-20 pointer-events-auto
                   flex items-center gap-2 px-3 py-2 min-h-[44px] rounded-xl text-sm font-semibold
                   transition-all duration-200 shadow-card
                   ${hasFilters
                     ? 'bg-primary text-on-accent border border-primary/50 shadow-glow-blue'
                     : 'bg-surface/95 backdrop-blur-xl border border-border/10 text-foreground/70 hover:text-foreground hover:border-border/20'
                   }`}
      >
        <SlidersHorizontal className="w-4 h-4" />
        {hasFilters ? 'Filtered' : 'Filter'}
        {hasFilters && (
          <span className="w-5 h-5 rounded-full bg-white/20 text-on-accent text-[10px] font-bold flex items-center justify-center">
            {[filters.category, filters.severity, filters.since].filter(Boolean).length}
          </span>
        )}
      </motion.button>

      <AppDrawer open={open} onClose={() => setOpen(false)} label="filters">
              <div className="drawer-surface bg-surface border border-border/12 rounded-2xl shadow-card overflow-hidden">
                <div className="flex items-center justify-between p-4 border-b border-border/8">
                  <span className="text-foreground font-semibold text-sm">Filters</span>
                  <div className="flex items-center gap-2">
                    {hasFilters && (
                      <button onClick={clearFilters} className="text-xs text-red-400 hover:text-red-300">
                        Clear all
                      </button>
                    )}

                  </div>
                </div>

                <div className="drawer-scroll-body p-4 space-y-4">
                  {/* Category */}
                  <div>
                    <label className="text-xs text-foreground/65 mb-2 block font-semibold">Category</label>
                    <div className="fluid-grid [--fluid-min:5.5rem] gap-1.5">
                      {INCIDENT_CATEGORIES.map((cat) => {
                        const active = filters.category === cat.id;
                        return (
                          <button
                            key={cat.id}
                            onClick={() => setFilters({ category: active ? null : cat.id })}
                            className={`flex flex-col items-center gap-1 p-2 rounded-lg text-[9px] font-semibold transition-all
                              ${active ? 'scale-105' : 'bg-foreground/4 hover:bg-foreground/8 text-foreground/60'}`}
                            style={active ? {
                              backgroundColor: `${cat.color}25`,
                              border: `1px solid ${cat.color}60`,
                              color: cat.color,
                            } : { border: '1px solid transparent' }}
                          >
                            <span className="text-base">{cat.icon}</span>
                            <span className="w-full text-center leading-tight hyphens-auto break-words">{cat.label}</span>
                            {active && <Check className="w-2.5 h-2.5" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Severity */}
                  <div>
                    <label className="text-xs text-foreground/65 mb-2 block font-semibold">Min Severity</label>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((s) => {
                        const active = filters.severity === s;
                        const color = SEVERITY_COLORS[s];
                        return (
                          <button
                            key={s}
                            onClick={() => setFilters({ severity: active ? null : s })}
                            className="flex-1 py-1.5 rounded-lg text-xs font-bold transition-all"
                            style={{
                              backgroundColor: active ? `${color}30` : 'rgb(var(--fg) / 0.05)',
                              border: `1px solid ${active ? color + '60' : 'transparent'}`,
                              color: active ? color : 'rgb(var(--fg) / .7)',
                            }}
                          >
                            {s}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Time window */}
                  <div>
                    <label className="text-xs text-foreground/65 mb-2 block font-semibold">Time Window</label>
                    <div className="flex gap-1.5">
                      {TIME_OPTS.map(({ label, ms }) => {
                        const active = filters.since === ms;
                        return (
                          <button
                            key={label}
                            onClick={() => setFilters({ since: active ? null : ms })}
                            className="flex-1 py-1.5 rounded-lg text-xs font-bold transition-all"
                            style={{
                              backgroundColor: active ? 'rgba(99,102,241,0.25)' : 'rgb(var(--fg) / 0.05)',
                              border: `1px solid ${active ? 'rgba(99,102,241,0.5)' : 'transparent'}`,
                              color: active ? '#818CF8' : 'rgb(var(--fg) / .7)',
                            }}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Radius */}
                  <div>
                    <label className="text-xs text-foreground/65 mb-2 block font-semibold flex justify-between">
                      Radius <span className="text-foreground/70">{filters.radius} km</span>
                    </label>
                    <input
                      type="range" min={1} max={50} step={1}
                      value={filters.radius}
                      onChange={(e) => setFilters({ radius: parseInt(e.target.value) })}
                      className="w-full accent-primary"
                    />
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setOpen(false)}
                    className="w-full"
                  >
                    Apply Filters
                  </Button>
                </div>
              </div>
      </AppDrawer>
    </>
  );
}
