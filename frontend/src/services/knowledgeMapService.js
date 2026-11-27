import api from './api.js';

export async function generateKnowledgeMapRequest(payload) {
  const response = await api.post('/knowledge-map/generate', payload, { timeout: 90000 });
  return response.data;
}

export async function listKnowledgeMapsRequest() {
  const response = await api.get('/knowledge-map');
  return response.data;
}

export async function getKnowledgeMapRequest(mapId) {
  const response = await api.get(`/knowledge-map/${mapId}`);
  return response.data;
}

export async function regenerateKnowledgeMapRequest(mapId) {
  const response = await api.post(`/knowledge-map/${mapId}/regenerate`, {}, { timeout: 90000 });
  return response.data;
}

export async function deleteKnowledgeMapRequest(mapId) {
  const response = await api.delete(`/knowledge-map/${mapId}`);
  return response.data;
}
