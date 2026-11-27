import { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { extractApiError, setUnauthorizedHandler } from '../services/api.js';
import {
  getCurrentUserRequest,
  loginRequest,
  logoutRequest,
  registerRequest,
} from '../services/authService.js';

export const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState(null);

  const checkSession = useCallback(async () => {
    setIsLoading(true);
    setSessionError(null);
    try {
      const response = await getCurrentUserRequest();
      setUser(response?.data?.user || null);
    } catch (error) {
      const parsed = extractApiError(error);
      setUser(null);
      if (parsed.isNetworkError) {
        setSessionError(parsed.message);
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (credentials) => {
    const response = await loginRequest(credentials);
    const authenticatedUser = response?.data?.user || null;
    setUser(authenticatedUser);
    setSessionError(null);
    return authenticatedUser;
  }, []);

  const register = useCallback(async (payload) => {
    const response = await registerRequest(payload);
    const authenticatedUser = response?.data?.user || null;
    setUser(authenticatedUser);
    setSessionError(null);
    return authenticatedUser;
  }, []);

  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } finally {
      setUser(null);
    }
  }, []);

  const updateUser = useCallback((nextUser) => {
    if (nextUser) {
      setUser(nextUser);
    }
  }, []);

  const value = useMemo(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isLoading,
      sessionError,
      login,
      register,
      logout,
      updateUser,
      checkSession,
    }),
    [user, isLoading, sessionError, login, register, logout, updateUser, checkSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
