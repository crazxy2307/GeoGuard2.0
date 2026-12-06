import { useEffect } from 'react';
import { initSocket, getSocket, joinArea, joinIncident, leaveIncident } from '../services/socket';
import useAppStore from '../store/useAppStore';
import useSoundAlerts from './useSoundAlerts';

export const useSocket = () => {
  const { userLocation, isAuthenticated, addNotification,
    setSocketConnected, setConnectedUsers, liveMode, selectedIncident, user,
    addIncidentComment, updateIncidentComment, removeIncidentComment } = useAppStore();
  const { playSosAlert } = useSoundAlerts();
  const radius = useAppStore(s => s.filters.radius);

  // Initial socket setup + event wiring
  useEffect(() => {
    const socket = initSocket();

    socket.on('connect', () => {
      setSocketConnected(true);
      const state = useAppStore.getState();
      if (state.userLocation) joinArea(state.userLocation.lng, state.userLocation.lat, state.filters.radius);
      const id = state.selectedIncident?.id || state.selectedIncident?._id;
      if (id) joinIncident(id);
      window.dispatchEvent(new Event('geoguard:sync'));
    });
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('user_count', (n) => setConnectedUsers(n));

    socket.on('new_incident', () => {
      window.dispatchEvent(new Event('geoguard:sync'));
    });
    socket.on('regional_incidents_changed', () => window.dispatchEvent(new Event('geoguard:sync')));

    socket.on('update_incident', (update) => {
      window.dispatchEvent(new Event('geoguard:sync'));

      if (update.isFake && update.authorId) {
        // Read user lazily since the hook deps might not include it
        const { user } = useAppStore.getState();
        if (user && (user.id === update.authorId || user._id === update.authorId)) {
          addNotification({
            type: 'error',
            title: 'Report review updated',
            message: 'Your report was marked inaccurate. Open your reports to review its current status.',
          });
        } else {
          addNotification({
            type: 'info',
            title: 'Incident status updated',
            message: 'A report was marked inaccurate. Refreshing current incident information.',
          });
        }
      }
    });

    socket.on('sos_alert', () => {
      playSosAlert();
      addNotification({
        type: 'sos',
        title: '🚨 SOS Alert Nearby',
        message: 'A community member needs emergency help.',
      });
    });

    socket.on('comment:created', ({ incidentId, comment, notifyUserIds }) => {
      addIncidentComment(incidentId, comment);

      const myId = user?._id || user?.id;
      if (myId && Array.isArray(notifyUserIds) && notifyUserIds.includes(myId)) {
        addNotification({
          type: 'info',
          title: 'Comment Mention/Reply',
          message: 'Someone mentioned or replied to you on an incident.',
        });
      }
    });

    socket.on('comment:updated', ({ incidentId, comment }) => {
      updateIncidentComment(incidentId, comment);
    });

    socket.on('comment:deleted', ({ incidentId, commentId }) => {
      removeIncidentComment(incidentId, commentId);
    });

    socket.on('comment:flagged', ({ incidentId, comment }) => {
      updateIncidentComment(incidentId, comment);
    });

    socket.on('comment:notification', ({ title, message }) => {
      addNotification({ type: 'info', title, message });
    });

    return () => {
      socket.off('connect');
      socket.off('disconnect');
      socket.off('user_count');
      socket.off('new_incident');
      socket.off('regional_incidents_changed');
      socket.off('update_incident');
      socket.off('sos_alert');
      socket.off('danger_zone_alert');
      socket.off('comment:created');
      socket.off('comment:updated');
      socket.off('comment:deleted');
      socket.off('comment:flagged');
      socket.off('comment:notification');
    };
  }, [isAuthenticated, user, setSocketConnected, setConnectedUsers, addNotification, addIncidentComment, updateIncidentComment, removeIncidentComment, playSosAlert]);

  // Join area room when location changes + send location for danger alerts
  useEffect(() => {
    if (!userLocation) return;
    joinArea(userLocation.lng, userLocation.lat, radius);
    
    // Send location to backend for danger zone checks
    const socket = getSocket();
    if (socket && useAppStore.getState().journeyActive) {
      socket.emit('update_location', { lng: userLocation.lng, lat: userLocation.lat });
    }
  }, [userLocation, radius]);

  // Live mode: opt in/out of high-frequency updates
  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    if (liveMode) socket.emit('enable_live_mode');
    else          socket.emit('disable_live_mode');
  }, [liveMode]);

  useEffect(() => {
    const incidentId = selectedIncident?.id || selectedIncident?._id;
    if (!incidentId) return;

    joinIncident(incidentId);
    return () => leaveIncident(incidentId);
  }, [selectedIncident?.id, selectedIncident?._id]);

  return getSocket();
};
