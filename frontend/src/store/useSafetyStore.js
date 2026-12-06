import { create } from 'zustand';
import { persist } from 'zustand/middleware';
export default create(persist((set) => ({
  quality: 'checking', dataUpdatedAt: null, error: '', syncing: false, lowData: 'auto', daylight: false, locale: 'en', pwa: {},
  set: updates => set(updates),
}), { name: 'geoguard-safety-preferences', partialize: s => ({ lowData: s.lowData, daylight: s.daylight, locale: s.locale }) }));
