import api from './api.js';

export async function generateInsightsRequest(payload) {
  const response = await api.post('/insights/generate', payload, { timeout: 90000 });
  return response.data;
}

export async function listInsightsRequest() {
  const response = await api.get('/insights');
  return response.data;
}

export async function getInsightRequest(insightId) {
  const response = await api.get(`/insights/${insightId}`);
  return response.data;
}

export async function regenerateInsightRequest(insightId) {
  const response = await api.post(`/insights/${insightId}/regenerate`, {}, { timeout: 90000 });
  return response.data;
}

export async function deleteInsightRequest(insightId) {
  const response = await api.delete(`/insights/${insightId}`);
  return response.data;
}
