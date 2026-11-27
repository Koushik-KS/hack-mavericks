import api from './api.js';

export async function createChatSessionRequest(payload) {
  const response = await api.post('/chat/sessions', payload);
  return response.data;
}

export async function listChatSessionsRequest() {
  const response = await api.get('/chat/sessions');
  return response.data;
}

export async function getChatSessionRequest(sessionId) {
  const response = await api.get(`/chat/sessions/${sessionId}`);
  return response.data;
}

export async function sendChatMessageRequest(sessionId, payload) {
  const response = await api.post(`/chat/sessions/${sessionId}/messages`, payload, {
    timeout: 90000,
  });
  return response.data;
}

export async function updateChatSessionRequest(sessionId, payload) {
  const response = await api.patch(`/chat/sessions/${sessionId}`, payload);
  return response.data;
}

export async function deleteChatSessionRequest(sessionId) {
  const response = await api.delete(`/chat/sessions/${sessionId}`);
  return response.data;
}
