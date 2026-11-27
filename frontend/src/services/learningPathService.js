import api from './api.js';

export async function generateLearningPathRequest(payload) {
  const response = await api.post('/learning-path/generate', payload, { timeout: 90000 });
  return response.data;
}

export async function listLearningPathsRequest() {
  const response = await api.get('/learning-path');
  return response.data;
}

export async function getLearningPathRequest(pathId) {
  const response = await api.get(`/learning-path/${pathId}`);
  return response.data;
}

export async function updateLessonProgressRequest(pathId, payload) {
  const response = await api.patch(`/learning-path/${pathId}/progress`, payload);
  return response.data;
}

export async function regenerateLearningPathRequest(pathId) {
  const response = await api.post(`/learning-path/${pathId}/regenerate`, {}, { timeout: 90000 });
  return response.data;
}

export async function deleteLearningPathRequest(pathId) {
  const response = await api.delete(`/learning-path/${pathId}`);
  return response.data;
}
