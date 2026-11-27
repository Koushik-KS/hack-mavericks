import api from './api.js';

export async function getLibraryRequest(params = {}) {
  const response = await api.get('/library', { params });
  return response.data;
}

export async function deleteLibraryItemRequest(category, itemId, { force = false } = {}) {
  const response = await api.delete(`/library/${category}/${itemId}`, {
    params: force ? { force: 'true' } : undefined,
  });
  return response.data;
}
