import { createPortal } from 'react-dom';
import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useIsPresent, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import useAppStore from '../../store/useAppStore';
import { useTranslation } from '../../services/translations';

const drawerTitles = {share:"Share My Location",menu:"Menu",routes:"Routes",report:"Report Incident",safety:"Offline & safety",settings:"Settings",filters:"Filters",news:"Safety News",assistant:"GeoGuard Assistant",analytics:"Safety Analytics",profile:"My Profile",leaderboard:"Leaderboard",admin:"Admin Workspace",details:"Incident details"};

function DrawerPane({ label, onClose, children, wide, picking, onFinishPicking, closeLabel }) {
  const t = useTranslation();
  const present = useIsPresent(), reduced = useReducedMotion();
  const node = useRef(null), close = useRef(onClose); close.current = onClose;
  const openPanel = useAppStore(s => s.openPanel);
  useEffect(() => {
    const previous = document.activeElement, element = node.current;
    const timer = requestAnimationFrame(() => node.current?.querySelector('[data-drawer-close]')?.focus({ preventScroll: true }));
    const escape = event => {
      if (event.key !== 'Escape' || document.querySelector('[aria-modal="true"]')) return;
      event.preventDefault(); close.current();
    };
    document.addEventListener('keydown', escape);
    return () => {
      cancelAnimationFrame(timer); document.removeEventListener('keydown', escape);
      if (element?.contains(document.activeElement) && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  return <motion.aside ref={node} role={present ? 'region' : undefined} aria-label={t(drawerTitles[label] || label)} aria-hidden={!present}
    inert={present ? undefined : ''} className={`app-drawer ${wide ? 'app-drawer-wide' : ''}`} data-picking={picking || undefined}
    initial={{ x: reduced ? 0 : '100%', opacity: reduced ? 1 : 0 }} animate={{ x: 0, opacity: 1 }}
    exit={{ x: reduced ? 0 : '100%', opacity: 0 }} transition={{ duration: reduced ? 0 : .18, ease: 'easeOut' }}>
    <div className="drawer-toolbar">
      <nav aria-label="Section navigation">
        {[
          ['map', 'Map', 'Back to map'], ['routes', 'Routes', 'Open routes'],
          ['report', 'Report', 'Open report form'], ['safety', 'Safety', 'Open safety tools'],
          ['settings', 'Settings', 'Open settings'], ['menu', 'More', 'Open menu'],
        ].map(([key, text, name]) => <button key={key} data-section={key} aria-label={t(name)} aria-current={label === key ? 'page' : undefined} onClick={() => openPanel(key)}>{t(text)}</button>)}
      </nav>
      <button data-drawer-close aria-label={closeLabel || t('Close')} title={closeLabel || t('Close')} onClick={onClose}><X size={20} /></button>
    </div>
    {picking && <div className="drawer-map-picker"><span>{t('Tap map to place pin')}</span><button onClick={onFinishPicking}>{t('Done')}</button></div>}
    <div className="app-drawer-content">{children}</div>
  </motion.aside>;
}

export default function AppDrawer({ open, ...props }) {
  return createPortal(<AnimatePresence>{open && <DrawerPane {...props} />}</AnimatePresence>, document.body);
}
