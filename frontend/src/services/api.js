import axios from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

let onUnauthorizedCallback = null;

export function setUnauthorizedHandler(handler) {
  onUnauthorizedCallback = handler;
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const requestUrl = error?.config?.url || '';
    const isAuthAttempt =
      requestUrl.includes('/auth/login') ||
      requestUrl.includes('/auth/register') ||
      requestUrl.includes('/auth/me');

    if (status === 401 && !isAuthAttempt && typeof onUnauthorizedCallback === 'function') {
      onUnauthorizedCallback();
    }

    return Promise.reject(error);
  }
);

export function extractApiError(error, fallbackMessage = 'Something went wrong. Please try again.') {
  if (!error) {
    return { message: fallbackMessage, fieldErrors: {}, status: 0, isNetworkError: false };
  }

  if (!error.response) {
    return {
      message:
        'Unable to reach the KNOWORA server. Please check that the backend is running and try again.',
      fieldErrors: {},
      status: 0,
      isNetworkError: true,
    };
  }

  const data = error.response.data;
  const apiError = data?.error;

  return {
    message: apiError?.message || data?.message || fallbackMessage,
    fieldErrors: apiError?.details || {},
    code: apiError?.code || 'REQUEST_FAILED',
    status: error.response.status,
    isNetworkError: false,
  };
}

export default api;
