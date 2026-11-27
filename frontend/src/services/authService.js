import api from './api.js';

export async function registerRequest(payload) {
  const response = await api.post('/auth/register', payload);
  return response.data;
}

export async function loginRequest(payload) {
  const response = await api.post('/auth/login', payload);
  return response.data;
}

export async function logoutRequest() {
  const response = await api.post('/auth/logout');
  return response.data;
}

export async function getCurrentUserRequest() {
  const response = await api.get('/auth/me');
  return response.data;
}
