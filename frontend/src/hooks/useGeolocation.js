import { useState, useEffect, useCallback } from 'react';
import useSafetyStore from '../store/useSafetyStore';
import { ownerOf } from '../services/offline/identity';
import useAppStore from '../store/useAppStore';
import { browserLocation } from '../services/location/browserLocation';
export const useGeolocation = () => {
  const [error, setError] = useState(null), [loading, setLoading] = useState(false);
  const locate = useCallback(async (focusMap = false) => {
    setLoading(true);
    const owner = ownerOf(useAppStore.getState().user);
    useSafetyStore.getState().set({ locationStatus: 'acquiring', locationError: '' });
    try {
      const location = await browserLocation.get();
      const state = useAppStore.getState();
      if (ownerOf(state.user) !== owner) return;
      useSafetyStore.getState().set({ locationStatus: 'available', locationError: '' });
      state.setUserLocation(location);
      state.setViewport({ ...location, zoom: 13 });
      if (focusMap === true) state.setMapFocus({ ...location, zoom: 15 });
      setError(null);
    } catch (err) { setError(err.message); useSafetyStore.getState().set({ locationStatus: err.code === 1 ? 'denied' : 'unavailable', locationError: err.message }); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { locate(false); }, [locate]);
  return { locate, error, loading };
};
