import api from './api.js';

export async function uploadDocumentsRequest(files, onUploadProgress) {
  const formData = new FormData();
  for (const file of files) {
    formData.append('files', file);
  }

  const response = await api.post('/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
    onUploadProgress: (progressEvent) => {
      if (typeof onUploadProgress === 'function' && progressEvent.total) {
        const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
        onUploadProgress(percent);
      }
    },
  });

  return response.data;
}

export async function listDocumentsRequest(params = {}) {
  const response = await api.get('/documents', { params });
  return response.data;
}

export async function getDocumentRequest(documentId) {
  const response = await api.get(`/documents/${documentId}`);
  return response.data;
}

export async function getDocumentAnalysisRequest(documentId) {
  const response = await api.get(`/documents/${documentId}/analysis`);
  return response.data;
}

export async function getDocumentContentRequest(documentId, params = {}) {
  const response = await api.get(`/documents/${documentId}/content`, { params });
  return response.data;
}

export async function fetchDocumentPdfBuffer(documentId) {
  const response = await api.get(`/documents/${documentId}/pdf`, {
    responseType: 'arraybuffer',
    timeout: 60000,
  });
  return response.data;
}

export async function reanalyzeDocumentRequest(documentId) {
  const response = await api.post(`/documents/${documentId}/reanalyze`);
  return response.data;
}

export async function deleteDocumentRequest(documentId) {
  const response = await api.delete(`/documents/${documentId}`);
  return response.data;
}
