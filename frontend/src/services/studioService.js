import api from './api.js';

export async function uploadStudioFileRequest({ file, title = '' }, onUploadProgress) {
  const formData = new FormData();
  if (title && title.trim()) {
    formData.append('title', title.trim());
  }
  formData.append('file', file);

  const response = await api.post('/studio/sources/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000,
    onUploadProgress: (progressEvent) => {
      if (typeof onUploadProgress === 'function' && progressEvent.total) {
        const percent = Math.round((progressEvent.loaded / progressEvent.total) * 100);
        onUploadProgress(percent);
      }
    },
  });

  return response.data;
}

export async function createStudioTextRequest(payload) {
  const response = await api.post('/studio/sources/text', payload, { timeout: 90000 });
  return response.data;
}

export async function createStudioUrlRequest(payload) {
  const response = await api.post('/studio/sources/url', payload, { timeout: 90000 });
  return response.data;
}

export async function createStudioExistingDocRequest(payload) {
  const response = await api.post('/studio/sources/document', payload, { timeout: 90000 });
  return response.data;
}

export async function listStudioSessionsRequest() {
  const response = await api.get('/studio/sessions');
  return response.data;
}

export async function getStudioSessionRequest(sessionId) {
  const response = await api.get(`/studio/sessions/${sessionId}`);
  return response.data;
}

export async function runStudioModeRequest(sessionId, payload) {
  const response = await api.post(`/studio/sessions/${sessionId}/mode`, payload, {
    timeout: 90000,
  });
  return response.data;
}

export async function sendStudioFollowupRequest(sessionId, payload) {
  const response = await api.post(`/studio/sessions/${sessionId}/messages`, payload, {
    timeout: 90000,
  });
  return response.data;
}

export async function resetStudioMessagesRequest(sessionId) {
  const response = await api.post(`/studio/sessions/${sessionId}/messages/reset`);
  return response.data;
}

export async function deleteStudioSessionRequest(sessionId) {
  const response = await api.delete(`/studio/sessions/${sessionId}`);
  return response.data;
}
