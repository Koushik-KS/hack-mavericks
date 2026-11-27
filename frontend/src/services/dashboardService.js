import api from './api.js';

export async function getDashboardRequest() {
  const response = await api.get('/dashboard');
  return response.data;
}
