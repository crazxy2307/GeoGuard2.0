import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { incidentsApi } from '../services/api';
import useAppStore from '../store/useAppStore';

const requestSync = () => window.dispatchEvent(new Event('geoguard:sync'));

// SafetyRuntime owns persistent regional reconciliation; votes/comments retain existing hooks.
export const useNearbyIncidents = () => null;

export const useCreateIncident = () => {
  const queryClient = useQueryClient();
  const addLiveIncident = useAppStore((s) => s.addLiveIncident);

  return useMutation({
    mutationFn: incidentsApi.create,
    onSuccess: (data) => {
      addLiveIncident(data.incident);
      queryClient.invalidateQueries({ queryKey: ['incidents'] });
      requestSync();
    },
  });
};

export const useVoteIncident = () => {
  const queryClient = useQueryClient();
  const updateLiveIncident = useAppStore((s) => s.updateLiveIncident);
  const addNotification = useAppStore((s) => s.addNotification);
  return useMutation({
    mutationFn: ({ id, voteType }) => incidentsApi.vote(id, voteType),
    onMutate: async ({ id, voteType }) => {
      // Optimistic update in Zustand store
      const state = useAppStore.getState();
      const incident = (state.selectedIncident?.id || state.selectedIncident?._id) === id
        ? state.selectedIncident : state.liveIncidents.find(i => (i.id || i._id) === id);
      if (incident) {
        const nextVote = incident._userVote === voteType ? null : voteType;
        const upDelta = Number(nextVote === 'up') - Number(incident._userVote === 'up');
        const downDelta = Number(nextVote === 'down') - Number(incident._userVote === 'down');
        updateLiveIncident({
          id,
          upvotes: Math.max(0, (incident.upvotes || 0) + upDelta),
          downvotes: Math.max(0, (incident.downvotes || 0) + downDelta),
          _userVote: nextVote,
        });
        return { previous: { id, upvotes: incident.upvotes || 0, downvotes: incident.downvotes || 0, _userVote: incident._userVote } };
      }
    },
    onSuccess: (data, { id }) => {
      // Reconcile with server truth
      updateLiveIncident({ id, upvotes: data.upvotes, downvotes: data.downvotes });
      queryClient.invalidateQueries({ queryKey: ['incidents'] });
      requestSync();
    },
    onError: (error, variables, context) => {
      if (context?.previous) updateLiveIncident(context.previous);
      addNotification({ type: 'error', title: 'Vote failed', message: error.response?.data?.error || error.message });
      queryClient.invalidateQueries({ queryKey: ['incidents'] });
      requestSync();
    },
  });
};

export const useConfirmIncident = () => {
  const updateLiveIncident = useAppStore((s) => s.updateLiveIncident);
  return useMutation({
    mutationFn: (id) => incidentsApi.confirm(id),
    onSuccess: (data, id) => {
      updateLiveIncident({ id, confirmCount: data.confirmCount });
      requestSync();
    },
  });
};

export const useAnalytics = (days = 7) =>
  useQuery({
    queryKey: ['analytics', days],
    queryFn: () => incidentsApi.getAnalytics({ days }),
    staleTime: 1000 * 60 * 5,
  });

export const useDeleteIncident = () => {
  const queryClient = useQueryClient();
  const setSelectedIncident = useAppStore((s) => s.setSelectedIncident);
  const addNotification = useAppStore((s) => s.addNotification);

  return useMutation({
    mutationFn: incidentsApi.delete,
    onSuccess: () => {
      setSelectedIncident(null);
      queryClient.invalidateQueries({ queryKey: ['incidents'] });
      requestSync();
      addNotification({ type: 'success', title: 'Deleted', message: 'Your report has been deleted.' });
    },
    onError: (err) => {
      addNotification({ type: 'error', title: 'Delete Failed', message: err.response?.data?.error || err.message });
    }
  });
};
