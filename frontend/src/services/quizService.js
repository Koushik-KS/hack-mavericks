import api from './api.js';

export async function generateQuizRequest(payload) {
  const response = await api.post('/quizzes/generate', payload, { timeout: 90000 });
  return response.data;
}

export async function listQuizzesRequest() {
  const response = await api.get('/quizzes');
  return response.data;
}

export async function getQuizRequest(quizId) {
  const response = await api.get(`/quizzes/${quizId}`);
  return response.data;
}

export async function submitQuizRequest(quizId, payload) {
  const response = await api.post(`/quizzes/${quizId}/submit`, payload, { timeout: 90000 });
  return response.data;
}

export async function getQuizAttemptsRequest(quizId) {
  const response = await api.get(`/quizzes/${quizId}/attempts`);
  return response.data;
}

export async function getAllQuizAttemptsRequest() {
  const response = await api.get('/quizzes/attempts/history');
  return response.data;
}

export async function getQuizAttemptByIdRequest(attemptId) {
  const response = await api.get(`/quizzes/attempts/${attemptId}`);
  return response.data;
}

export async function deleteQuizRequest(quizId) {
  const response = await api.delete(`/quizzes/${quizId}`);
  return response.data;
}
