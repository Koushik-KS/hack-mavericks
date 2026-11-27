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
