import api from './api.js';

export async function getSettingsRequest() {
  const response = await api.get('/settings');
  return response.data;
}

export async function updateProfileRequest(payload) {
  const response = await api.patch('/settings/profile', payload);
  return response.data;
}

export async function updatePreferencesRequest(payload) {
  const response = await api.patch('/settings/preferences', payload);
  return response.data;
}

export async function updateStudyGoalsRequest(payload) {
  const response = await api.patch('/settings/goals', payload);
  return response.data;
}

export async function changePasswordRequest(payload) {
  const response = await api.patch('/settings/password', payload);
  return response.data;
}

export async function getLlmSettingsRequest() {
  const response = await api.get('/settings/llm');
  return response.data;
}

export async function updateLlmSettingsRequest(payload) {
  const response = await api.patch('/settings/llm', payload);
  return response.data;
}

export async function testLlmConnectionRequest(payload = {}) {
  const response = await api.post('/settings/llm/test', payload, { timeout: 25000 });
  return response.data;
}

export async function removeCustomLlmKeyRequest() {
  const response = await api.delete('/settings/llm/key');
  return response.data;
}
