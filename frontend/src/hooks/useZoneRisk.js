import { useQuery } from '@tanstack/react-query';
import { predictionApi } from '../services/api';

export const useZoneRisk = (lat, lng, options = {}) => {
  return useQuery({
    queryKey: ['zoneRisk', lat, lng],
    queryFn: async () => {
      // Validate lat/lng exist
      if (lat == null || lng == null) return null;
      try {
        const data = await predictionApi.getZone({ lat, lng });
        return data ?? null; // Ensure we never return undefined
      } catch (error) {
        console.error('Failed to fetch zone risk:', error);
        return null;
      }
    },
    enabled: lat != null && lng != null,
    // Only refetch if coordinates change, but keep stale bounds loose so we don't spam
    staleTime: 5 * 60 * 1000, // 5 minutes
    ...options
  });
};
