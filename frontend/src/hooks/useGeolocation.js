import { useState, useEffect, useCallback, useRef } from 'react';
import useAppStore from '../store/useAppStore';

const getBrowserPosition = (options) =>
  new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, options);
  });

const getIpFallbackLocation = async () => {
  try {
    const res = await fetch('https://ipwho.is/');
    const data = await res.json();
    if (data?.success && typeof data.latitude === 'number' && typeof data.longitude === 'number') {
      return { lat: data.latitude, lng: data.longitude, city: data.city };
    }
  } catch {
    // ignore
  }
  return null;
};

export const useGeolocation = () => {
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const setUserLocation = useAppStore((s) => s.setUserLocation);
  const setViewport = useAppStore((s) => s.setViewport);
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const addNotification = useAppStore((s) => s.addNotification);
  const didInitialLocate = useRef(false);

  const locate = useCallback(async (manualTrigger = false) => {
    setLoading(true);
    setError(null);

    const applyLocation = (loc, zoom = 14) => {
      setUserLocation({ lng: loc.lng, lat: loc.lat });
      setViewport({ lng: loc.lng, lat: loc.lat, zoom });
      setMapFocus({ lng: loc.lng, lat: loc.lat, zoom, _ts: Date.now() });
    };

    if (navigator.geolocation) {
      try {
        // 1. Try high-accuracy GPS first
        const pos = await getBrowserPosition({
          enableHighAccuracy: true,
          timeout: 5000,
          maximumAge: 60000,
        });
        applyLocation({ lng: pos.coords.longitude, lat: pos.coords.latitude }, 14);
        setLoading(false);
        return;
      } catch (highErr) {
        // 2. Retry with network/Wi-Fi location if high accuracy timed out or was unavailable
        if (highErr?.code !== 1) {
          try {
            const pos = await getBrowserPosition({
              enableHighAccuracy: false,
              timeout: 8000,
              maximumAge: 300000,
            });
            applyLocation({ lng: pos.coords.longitude, lat: pos.coords.latitude }, 14);
            setLoading(false);
            return;
          } catch {
            // fall through to IP fallback
          }
        }
      }
    }

    // 3. Fallback to approximate IP location if browser geolocation is denied or unavailable
    const ipLoc = await getIpFallbackLocation();
    if (ipLoc) {
      applyLocation({ lng: ipLoc.lng, lat: ipLoc.lat }, 13);
      if (manualTrigger) {
        addNotification({
          type: 'info',
          title: 'Approximate Location',
          message: `Browser GPS unavailable — centered on ${ipLoc.city || 'your network area'}.`,
        });
      }
      setLoading(false);
      return;
    }

    const msg = 'Location unavailable. Allow browser location permission or search your city above.';
    setError(msg);
    if (manualTrigger) {
      addNotification({
        type: 'error',
        title: 'Location Unavailable',
        message: msg,
      });
    }
    setLoading(false);
  }, [setUserLocation, setViewport, setMapFocus, addNotification]);

  useEffect(() => {
    if (didInitialLocate.current) return;
    didInitialLocate.current = true;
    locate(false);
  }, [locate]);

  return { locate: () => locate(true), error, loading };
};
