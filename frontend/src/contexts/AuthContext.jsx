import React, { useState, useEffect, useContext, createContext, useCallback, useRef } from 'react';

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

// Token storage keys
const ACCESS_TOKEN_KEY = 'gpo_access_token';
const REFRESH_TOKEN_KEY = 'gpo_refresh_token';
const USER_KEY = 'gpo_user';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const stored = localStorage.getItem(USER_KEY);
    return stored ? JSON.parse(stored) : null;
  });
  const [loading, setLoading] = useState(true);
  const refreshTimeoutRef = useRef(null);

  // Get stored tokens
  const getAccessToken = () => localStorage.getItem(ACCESS_TOKEN_KEY);
  const getRefreshToken = () => localStorage.getItem(REFRESH_TOKEN_KEY);

  // Store tokens
  const storeTokens = (accessToken, refreshToken, userData) => {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    if (userData) {
      localStorage.setItem(USER_KEY, JSON.stringify(userData));
      setUser(userData);
    }
  };

  // Clear tokens
  const clearTokens = () => {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setUser(null);
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }
  };

  // Refresh access token
  const refreshAccessToken = useCallback(async () => {
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      clearTokens();
      return null;
    }

    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken })
      });

      if (!res.ok) {
        clearTokens();
        return null;
      }

      const data = await res.json();
      storeTokens(data.accessToken, data.refreshToken, null);

      // Schedule next refresh (refresh 1 minute before expiry)
      scheduleRefresh(data.expiresIn);

      return data.accessToken;
    } catch (error) {
      console.error('Token refresh failed:', error);
      clearTokens();
      return null;
    }
  }, []);

  // Schedule token refresh
  const scheduleRefresh = useCallback((expiresIn) => {
    if (refreshTimeoutRef.current) {
      clearTimeout(refreshTimeoutRef.current);
    }

    // Refresh 1 minute before expiry (or at 80% of lifetime)
    const refreshTime = Math.max((expiresIn - 60) * 1000, expiresIn * 0.8 * 1000);

    refreshTimeoutRef.current = setTimeout(async () => {
      await refreshAccessToken();
    }, refreshTime);
  }, [refreshAccessToken]);

  // Initialize auth state
  useEffect(() => {
    const initAuth = async () => {
      const accessToken = getAccessToken();
      const refreshToken = getRefreshToken();

      if (!accessToken && !refreshToken) {
        setLoading(false);
        return;
      }

      // Try to validate current token or refresh
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${accessToken}` }
        });

        if (res.ok) {
          const userData = await res.json();
          setUser(userData);
          localStorage.setItem(USER_KEY, JSON.stringify(userData));
          scheduleRefresh(900); // Default 15 min
        } else if (res.status === 401) {
          // Try refresh
          const newToken = await refreshAccessToken();
          if (newToken) {
            const retryRes = await fetch('/api/auth/me', {
              headers: { Authorization: `Bearer ${newToken}` }
            });
            if (retryRes.ok) {
              const userData = await retryRes.json();
              setUser(userData);
              localStorage.setItem(USER_KEY, JSON.stringify(userData));
            }
          }
        }
      } catch (error) {
        console.error('Auth init error:', error);
        clearTokens();
      }

      setLoading(false);
    };

    initAuth();

    return () => {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }
    };
  }, [refreshAccessToken, scheduleRefresh]);

  // Login
  const login = async (username, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });

    if (!res.ok) {
      const error = await res.json();
      throw new Error(error.error || 'Login failed');
    }

    const data = await res.json();
    storeTokens(data.accessToken, data.refreshToken, data.user);
    scheduleRefresh(data.expiresIn);

    return data.user;
  };

  // Logout
  const logout = async () => {
    const refreshToken = getRefreshToken();
    const accessToken = getAccessToken();

    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`
        },
        body: JSON.stringify({ refreshToken })
      });
    } catch (error) {
      console.error('Logout error:', error);
    }

    clearTokens();
  };

  // Logout from all devices
  const logoutAll = async () => {
    const accessToken = getAccessToken();

    try {
      await fetch('/api/auth/logout-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` }
      });
    } catch (error) {
      console.error('Logout all error:', error);
    }

    clearTokens();
  };

  return (
    <AuthContext.Provider value={{
      user,
      login,
      logout,
      logoutAll,
      loading,
      getAccessToken,
      refreshAccessToken
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export default AuthContext;
