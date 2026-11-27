import api from './api.js';

export async function analyzeAnswerPaperRequest(
  { title = '', questionPaperFile, answerSheetFiles = [] },
  onUploadProgress
) {
  const formData = new FormData();
  if (title && title.trim()) {
    formData.append('title', title.trim());
  }
  if (questionPaperFile) {
    formData.append('questionPaper', questionPaperFile);
  }
  for (const sheet of answerSheetFiles) {
    formData.append('answerSheets', sheet);
  }

  const response = await api.post('/answer-papers/analyze', formData, {
    timeout: 90000,
    headers: {
      'Content-Type': 'multipart/form-data',
    },
    onUploadProgress: (progressEvent) => {
      if (typeof onUploadProgress === 'function' && progressEvent.total) {
        const percent = Math.round((progressEvent.loaded / progressEvent.total) * 100);
        onUploadProgress(percent);
      }
    },
  });

  return response.data;
}

export async function listAnswerPapersRequest() {
  const response = await api.get('/answer-papers');
  return response.data;
}

export async function getAnswerPaperRequest(sessionId) {
  const response = await api.get(`/answer-papers/${sessionId}`);
  return response.data;
}

export async function reevaluateAnswerPaperRequest(sessionId) {
  const response = await api.post(`/answer-papers/${sessionId}/re-evaluate`, {}, { timeout: 30000 });
  return response.data;
}

export async function exportAnswerPaperBlobRequest(sessionId, format = 'markdown') {
  const response = await api.get(`/answer-papers/${sessionId}/export`, {
    params: { format },
    responseType: 'blob',
    timeout: 30000,
  });

  const disposition = response.headers['content-disposition'] || '';
  const match = disposition.match(/filename="([^"]+)"/i);
  const ext = format === 'json' ? 'json' : 'md';
  const filename = match?.[1] || `answer-paper-report.${ext}`;

  return {
    blob: response.data,
    filename,
  };
}

export async function deleteAnswerPaperRequest(sessionId) {
  const response = await api.delete(`/answer-papers/${sessionId}`);
  return response.data;
}
