import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { incidentsApi } from '../services/api';
import useAppStore from '../store/useAppStore';

export const useIncidentComments = (incidentId, page = 1, limit = 20) => {
  const setIncidentComments = useAppStore((s) => s.setIncidentComments);
  const mergeIncidentComments = useAppStore((s) => s.mergeIncidentComments);

  return useQuery({
    queryKey: ['incident-comments', incidentId, page, limit],
    queryFn: async () => {
      if (!incidentId) return { comments: [], total: 0, page, limit, hasMore: false };
      const result = await incidentsApi.getComments(incidentId, { page, limit });
      if (page === 1) {
        setIncidentComments(incidentId, result.comments || []);
      } else {
        mergeIncidentComments(incidentId, result.comments || []);
      }
      return result;
    },
    enabled: !!incidentId,
    staleTime: 10000,
  });
};

export const useCreateComment = () => {
  const queryClient = useQueryClient();
  const addIncidentComment = useAppStore((s) => s.addIncidentComment);
  const addNotification = useAppStore((s) => s.addNotification);
  const user = useAppStore((s) => s.user);

  return useMutation({
    mutationFn: ({ incidentId, text, parentCommentId = null }) => incidentsApi.createComment(incidentId, { text, parentCommentId }),
    onMutate: async ({ incidentId, text, parentCommentId = null }) => {
      const tempId = `temp-${Date.now()}`;
      addIncidentComment(incidentId, {
        _id: tempId,
        incidentId,
        parentCommentId,
        text,
        createdAt: new Date().toISOString(),
        userId: {
          _id: user?._id || user?.id,
          name: user?.name || 'You',
          avatarUrl: user?.avatarUrl || null,
          role: user?.role || 'user',
        },
        replies: [],
        _pending: true,
      });
      return { incidentId, tempId };
    },
    onSuccess: (data, vars, ctx) => {
      queryClient.invalidateQueries({ queryKey: ['incident-comments', vars.incidentId] });
      if (ctx?.incidentId && ctx?.tempId) {
        useAppStore.getState().removeIncidentComment(ctx.incidentId, ctx.tempId);
      }
      if (data?.comment) {
        addIncidentComment(vars.incidentId, data.comment);
      }
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.incidentId && ctx?.tempId) {
        useAppStore.getState().removeIncidentComment(ctx.incidentId, ctx.tempId);
      }
      const message = _err?.response?.data?.reason || _err?.response?.data?.error || 'Comment could not be posted.';
      addNotification({ type: 'error', title: 'Comment Rejected', message });
    },
  });
};

export const useDeleteComment = () => {
  const queryClient = useQueryClient();
  const removeIncidentComment = useAppStore((s) => s.removeIncidentComment);

  return useMutation({
    mutationFn: ({ incidentId, commentId }) => incidentsApi.deleteComment(commentId),
    onSuccess: (_data, { incidentId, commentId }) => {
      removeIncidentComment(incidentId, commentId);
      queryClient.invalidateQueries({ queryKey: ['incident-comments', incidentId] });
    },
  });
};

export const useFlagComment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ incidentId, commentId }) => incidentsApi.flagComment(commentId),
    onSuccess: (_data, { incidentId }) => {
      queryClient.invalidateQueries({ queryKey: ['incident-comments', incidentId] });
    },
  });
};

export const useModerateComment = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ incidentId, commentId, action }) => incidentsApi.moderateComment(commentId, action),
    onSuccess: (_data, { incidentId }) => {
      queryClient.invalidateQueries({ queryKey: ['incident-comments', incidentId] });
    },
  });
};

export const useEditComment = () => {
  const queryClient = useQueryClient();
  const updateIncidentComment = useAppStore((s) => s.updateIncidentComment);
  const addNotification = useAppStore((s) => s.addNotification);

  return useMutation({
    mutationFn: ({ incidentId, commentId, text }) => incidentsApi.updateComment(commentId, { text }),
    onSuccess: (data, { incidentId }) => {
      if (data?.comment) {
        updateIncidentComment(incidentId, data.comment);
      }
      queryClient.invalidateQueries({ queryKey: ['incident-comments', incidentId] });
    },
    onError: (err) => {
      const message = err?.response?.data?.reason || err?.response?.data?.error || 'Comment update failed.';
      addNotification({ type: 'error', title: 'Edit Rejected', message });
    },
  });
};
