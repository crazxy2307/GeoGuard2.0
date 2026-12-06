import { io } from "socket.io-client";
import useAppStore from "../store/useAppStore";

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || window.location.origin;

let socket = null;

export const initSocket = () => {
  const token = useAppStore.getState().token;
  if (socket && socket.auth.token === token) return socket;
  socket?.disconnect();
  socket = io(SOCKET_URL, {
    auth: { token }, transports: ['websocket', 'polling'],
    reconnectionAttempts: Infinity, reconnectionDelay: 1000,
    reconnectionDelayMax: 30000, randomizationFactor: 0.5,
  });
  return socket;
};

export const getSocket = () => socket;

export const joinArea = (lng, lat, radius = 10) => {
  socket?.emit("join_area", { lng, lat, radius, syncHints: true });
};

export const updateLocation = (lng, lat) => {
  socket?.emit("update_location", { lng, lat });
};

export const joinIncident = (incidentId) => {
  if (!incidentId) return;
  socket?.emit("join_incident", { incidentId });
};

export const leaveIncident = (incidentId) => {
  if (!incidentId) return;
  socket?.emit("leave_incident", { incidentId });
};

export const disconnectSocket = () => {
  socket?.disconnect();
  socket = null;
};

export default {
  initSocket,
  getSocket,
  joinArea,
  updateLocation,
  joinIncident,
  leaveIncident,
  disconnectSocket,
};
