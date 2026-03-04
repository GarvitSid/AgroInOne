import React, { createContext, useState, useEffect } from 'react';
import { toast } from 'react-toastify';
import { authService } from '../api/axiosConfig';

export const AuthContext = createContext();

function parseJwtPayload(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
}

function isTokenExpired(token) {
  const payload = parseJwtPayload(token);
  if (!payload || typeof payload.exp !== 'number') return true;
  return Date.now() >= payload.exp * 1000;
}

function readStoredUser() {
  try {
    const raw = localStorage.getItem('user');
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && parsed.email ? parsed : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    const handleUnauthorized = (event) => {
      if (!isMounted) return;
      setUser(null);
      const reason = event?.detail?.reason || 'Your session has expired. Please log in again.';
      toast.warn(reason, {
        toastId: 'session-expired-alert',
        position: 'top-center',
        autoClose: 4000
      });
    };

    window.addEventListener('auth:unauthorized', handleUnauthorized);

    async function verifySession() {
      const token = localStorage.getItem('token');
      if (!token) {
        if (isMounted) setLoading(false);
        return;
      }

      if (isTokenExpired(token)) {
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        if (isMounted) {
          setUser(null);
          setLoading(false);
        }
        return;
      }

      try {
        const { data } = await authService.getProfile();
        if (isMounted) {
          if (data?.user) {
            localStorage.setItem('user', JSON.stringify(data.user));
            setUser(data.user);
          } else {
            setUser(readStoredUser());
          }
        }
      } catch (err) {
        // 401 is handled via auth:unauthorized interceptor; preserve cached user only on transient network/5xx errors
        if (isMounted && err?.response?.status !== 401) {
          setUser(readStoredUser());
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    verifySession();

    return () => {
      isMounted = false;
      window.removeEventListener('auth:unauthorized', handleUnauthorized);
    };
  }, []);

  const login = (token, userData) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(userData));
    setUser(userData);
  };

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
