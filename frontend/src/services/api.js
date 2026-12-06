import axios from 'axios';
import useAppStore from '../store/useAppStore';
import { recordRequest } from './network';
import useSafetyStore from '../store/useSafetyStore';
import { ownerOf } from './offline/identity';
  
const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/api\/?$/, '').replace(/\/$/, '');
const api = axios.create({
  baseURL: `${API_BASE}/api`,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  if (config.owner && config.owner !== ownerOf(useAppStore.getState().user)) throw new Error('Account changed; request cancelled.');
  const safety = useSafetyStore.getState();
  const low = safety.lowData === 'on' || safety.lowData === 'auto' && ['weak', 'intermittent', 'offline', 'unreachable'].includes(safety.quality);
  if (low && /^\/(prediction|news|chat)\b|\/analytics/.test(config.url)) return Promise.reject(new Error('Nonessential request paused in low-data mode.'));
  config.requestStarted = performance.now();
  const token = useAppStore.getState().token;
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => { recordRequest(true, performance.now() - response.config.requestStarted); return response.data; },
  (error) => { if (error.config?.requestStarted != null) recordRequest(!!error.response && error.response.status < 500, performance.now() - error.config.requestStarted); return Promise.reject(error); }
);

// Auth
export const authApi = {
  sendVerification: (data) => api.post('/auth/send-verification', data),
  register: (data) => api.post('/auth/register', data),
  login: (data) => api.post('/auth/login', data),
  me: () => api.get('/auth/me'),
  exchangeOAuth: (code) => api.post('/auth/oauth/exchange', {code}, {withCredentials:true}),
};

// Incidents
export const incidentsApi = {
  sync: (params) => api.get('/incidents/sync', { params }),
  getNearby: (params) => api.get('/incidents/nearby', { params }),
  getAll: (params) => api.get('/incidents', { params }),
  getById: (id) => api.get(`/incidents/${id}`),
  create: (data, owner) => api.post('/incidents', data, { owner }),
  vote: (id, voteType) => api.post(`/incidents/${id}/vote`, { voteType }),
  confirm: (id) => api.post(`/incidents/${id}/confirm`),
  delete: (id) => api.delete(`/incidents/${id}`),
  getAnalytics: (params) => api.get('/incidents/analytics', { params }),
  getComments: (incidentId, params) => api.get(`/incidents/${incidentId}/comments`, { params }),
  createComment: (incidentId, data) => api.post(`/incidents/${incidentId}/comments`, data),
  updateComment: (commentId, data) => api.patch(`/incidents/comments/${commentId}`, data),
  deleteComment: (commentId) => api.delete(`/incidents/comments/${commentId}`),
  flagComment: (commentId) => api.post(`/incidents/comments/${commentId}/flag`),
  moderateComment: (commentId, action) => api.patch(`/incidents/comments/${commentId}/moderate`, { action }),
};

// Users
export const usersApi = {
  me: () => api.get('/users/me'),
  updateProfile: (data) => api.put('/users/me', data),
  updateLocation: (data) => api.post('/users/me/location', data),
  getLeaderboard: () => api.get('/users/leaderboard'),
  getProfile: (id) => api.get(`/users/${id}`),
  sendSOS: (data) => api.post('/users/sos', data),
  getSOS: (id) => api.get(`/users/sos/${id}`),
};

// Media
export const mediaApi = {
  upload: (formData) => api.post('/media/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
};

// News
export const newsApi = {
  get: (params) => api.get('/news', { params }),
};

// Location sharing
export const shareApi = {
  create: (data) => api.post('/users/share-location', data),
  get: (token) => api.get(`/users/share-location/${token}`),
  update: (token, data) => api.put(`/users/share-location/${token}`, data),
  stop: (token) => api.delete(`/users/share-location/${token}`),
};

// Prediction / AI
export const predictionApi = {
  getRisk:    (params) => api.get('/prediction/risk', { params }),
  getZone:    (params) => api.get('/prediction/zone', { params }),
  ask:        (data)   => api.post('/prediction/ask', data),
};

export const routesApi = {
  getCorridor: (params) => api.get('/routes/corridor', { params }),
  evaluate: (data) => api.post('/routes/evaluate', data),
  getSafe: (data) => api.post('/routes/safe', data),
};

export default api;
