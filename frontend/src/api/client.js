import { io } from 'socket.io-client';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const SOCKET_BASE = (import.meta.env.VITE_SOCKET_URL || API_BASE).replace(/\/$/, '');

export function getApiUrl(path) {
  if (!API_BASE) return path;
  return `${API_BASE}${path}`;
}

async function request(path, options = {}) {
  const token = localStorage.getItem('beram_token');
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(getApiUrl(path), {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error || `Request failed (${res.status})`);
    error.status = res.status;
    error.code = data.code;
    throw error;
  }

  return data;
}

export const api = {
  login: (email, password) =>
    request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  me: () => request('/auth/me'),
  getOrders: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.search) qs.set('search', params.search);
    if (params.activeOnly !== undefined) qs.set('activeOnly', String(params.activeOnly));
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    const query = qs.toString();
    return request(`/api/orders${query ? `?${query}` : ''}`);
  },
  createOrder: (payload) =>
    request('/api/orders', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  acceptOrder: (id) => request(`/api/orders/${id}/accept`, { method: 'PATCH' }),
  cancelOrder: (id) => request(`/api/orders/${id}/cancel`, { method: 'PATCH' }),
  getRiders: () => request('/api/riders'),
  getStores: () => request('/api/stores'),
  getStats: () => request('/api/stats'),
  getRiderOrders: () => request('/api/rider/orders'),
  getRiderProfile: () => request('/api/rider/profile'),
};

export function createSocketConnection(token) {
  const socketUrl = SOCKET_BASE || undefined;
  return io(socketUrl, {
    auth: { token },
    transports: ['websocket', 'polling'],
  });
}
