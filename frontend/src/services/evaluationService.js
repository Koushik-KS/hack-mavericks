import api from './api.js';

export async function getEvaluationRequest() {
  const response = await api.get('/evaluation');
  return response.data;
}

export async function generateEvaluationAiSummaryRequest() {
  const response = await api.post('/evaluation/ai-summary', {}, { timeout: 90000 });
  return response.data;
}
