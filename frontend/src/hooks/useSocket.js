import { useEffect } from 'react';
import { initSocket, getSocket, joinArea, joinIncident, leaveIncident } from '../services/socket';
import useAppStore from '../store/useAppStore';
import useSoundAlerts from './useSoundAlerts';

export const useSocket = () => {
  const { userLocation, isAuthenticated, addNotification, addLiveIncident, updateLiveIncident,
    setSocketConnected, setConnectedUsers, liveMode, selectedIncident, user,
    addIncidentComment, updateIncidentComment, removeIncidentComment } = useAppStore();
  const { playNewIncident, playHighRisk, playSosAlert, playDangerZone } = useSoundAlerts();

  // Initial socket setup + event wiring
  useEffect(() => {
    const socket = initSocket();

    socket.on('connect',    () => setSocketConnected(true));
    socket.on('disconnect', () => setSocketConnected(false));
    socket.on('user_count', (n) => setConnectedUsers(n));

    socket.on('new_incident', (incident) => {
      addLiveIncident(incident);
      if (incident.severity >= 4) {
        playHighRisk();
        addNotification({
          type: 'incident',
          title: `High-Risk: ${incident.title}`,
          message: `Severity ${incident.severity} — ${incident.city || 'Unknown'}`,
        });
      } else {
        playNewIncident();
      }
    });

    socket.on('update_incident', (update) => {
      updateLiveIncident(update);

      if (update.isFake && update.authorId) {
        // Read user lazily since the hook deps might not include it
        const { user } = useAppStore.getState();
        if (user && (user.id === update.authorId || user._id === update.authorId)) {
          addNotification({
            type: 'error',
            title: '🚨 Fraudulent Post Detected',
            message: 'Your recent incident report was flagged as a fake by our AI moderation system. It has been removed and your trust score was penalized.',
          });
        } else {
          addNotification({
            type: 'info',
            title: '🛡️ Map Protected',
            message: 'Our AI moderation system just detected and removed a fake incident report from the map.',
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

    socket.on('danger_zone_alert', (data) => {
      playDangerZone();
      addNotification({
        type: 'danger_zone',
        title: `⚠️ Danger Zone — ${data.distanceM}m away`,
        message: data.message || data.title,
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
      socket.off('update_incident');
      socket.off('sos_alert');
      socket.off('danger_zone_alert');
      socket.off('comment:created');
      socket.off('comment:updated');
      socket.off('comment:deleted');
      socket.off('comment:flagged');
      socket.off('comment:notification');
    };
  }, [isAuthenticated, user]);

  // Join area room when location changes + send location for danger alerts
  useEffect(() => {
    if (!userLocation) return;
    joinArea(userLocation.lng, userLocation.lat);
    
    // Send location to backend for danger zone checks
    const socket = getSocket();
    if (socket) {
      socket.emit('update_location', { lng: userLocation.lng, lat: userLocation.lat });
    }
  }, [userLocation]);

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
