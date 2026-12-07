import { useState, useEffect, lazy, Suspense } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
const LandingPage = lazy(() => import('../features/auth/LandingPage'));
const MapDashboard = lazy(() => import('../features/map/MapDashboard'));

import ShareLocationView from '../features/share/ShareLocationView';
import ToastContainer from '../components/ui/Toast';
import useAppStore from '../store/useAppStore';
import { authApi } from '../services/api';

/** Branded startup screen, also used while lazy sections load so the shell never flashes. */
function AppLoading({ message = 'Loading safety intelligence...' }) {
  return (
    <div role="status" aria-live="polite" className="w-full h-full flex items-center justify-center bg-background">
      <motion.div
        initial={{ opacity: 0, scale: 0.8 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center gap-4"
      >
        <div className="relative">
          <div className="w-16 h-16 rounded-2xl bg-primary/20 border border-primary/30 flex items-center justify-center">
            <svg className="w-8 h-8 text-primary" fill="none" viewBox="0 0 24 24">
              <path fill="currentColor" d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
            </svg>
          </div>
          <div className="absolute inset-0 rounded-2xl border-2 border-primary/30 animate-ping" />
        </div>
        <div className="text-center">
          <div className="text-foreground font-bold text-xl tracking-tight">GeoGuard</div>
          <div className="text-foreground/65 text-sm mt-1">{message}</div>
        </div>
        <div className="flex gap-1.5">
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              animate={{ opacity: [0.3, 1, 0.3] }}
              transition={{ duration: 1, repeat: Infinity, delay: i * 0.2 }}
              className="w-2 h-2 rounded-full bg-primary"
            />
          ))}
        </div>
      </motion.div>
    </div>
  );
}

export default function App() {
  const view = useAppStore((s) => s.view);
  const setView = useAppStore((s) => s.setView);
  const [isLoading, setIsLoading] = useState(true);
  const [shareToken, setShareToken] = useState(null);
  const theme = useAppStore((s) => s.theme);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle('dark', theme !== 'light');
    html.classList.toggle('light', theme === 'light');
    html.style.removeProperty('--bg');
    html.style.colorScheme = theme === 'light' ? 'light' : 'dark';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#F0F4F8' : '#0B0F1A');
  }, [theme]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'map') setView('app');
    // Home-screen shortcuts from the manifest open one workspace section directly.
    const shortcut = params.get('panel');
    if (['report', 'routes', 'safety'].includes(shortcut)) {
      useAppStore.getState().openPanel(shortcut);
      window.history.replaceState({}, '', '/?view=map');
    }
    const code = new URLSearchParams(window.location.hash.slice(1)).get('code');
    // Legacy bearer tokens in URLs are deliberately not accepted.
    const legacyToken = params.has('token');
    const sToken = params.get('shareToken');
    const existingToken = useAppStore.getState().token;

    if (sToken) {
      setShareToken(sToken);
      setView('share');
      setIsLoading(false);
      return;
    }

    if (code) {
      window.history.replaceState({}, '', '/?view=map');
      authApi.exchangeOAuth(code).then(({user,token}) => {
        if (useAppStore.getState().token !== existingToken) return;
        useAppStore.getState().setAuth(user,token);setView('app');
      }).catch(() => useAppStore.getState().addNotification({type:'error',title:'Sign-in incomplete',message:'Sign-in expired or was not started in this browser. Please try again.'}));
    } else if (existingToken) {
      authApi.me().then(({ user }) => {
        if (useAppStore.getState().token === existingToken) useAppStore.getState().setAuth(user, existingToken);
      }).catch(error => { if (error.response?.status === 401 && useAppStore.getState().token === existingToken) useAppStore.getState().logout(); });
    }

    if (legacyToken) window.history.replaceState({}, '', '/');
    if (!navigator.onLine && existingToken) setView('app');
    const timer = setTimeout(() => setIsLoading(false), 800);
    return () => clearTimeout(timer);
  }, [setView]);

  if (isLoading) return <AppLoading />;

  return (
    <div className="w-full h-full bg-background">
      <Suspense fallback={<AppLoading message="Opening GeoGuard…" />}>
      <AnimatePresence mode="wait">
        {view === 'share' ? (
          <ShareLocationView key="share" token={shareToken} />
        ) : view === 'landing' ? (
          <motion.div
            key="landing"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.98 }}
            transition={{ duration: 0.4 }}
            className="w-full h-full overflow-auto"
          >
            <LandingPage onEnterApp={() => setView('app')} />
          </motion.div>
        ) : (
          <motion.div
            key="app"
            initial={{ opacity: 0, scale: 1.02 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5 }}
            className="w-full h-full"
          >
            <MapDashboard />
          </motion.div>
        )}
      </AnimatePresence>
      </Suspense>

      <ToastContainer />
    </div>
  );
}






















// working
