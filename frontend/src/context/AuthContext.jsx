import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { api } from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => localStorage.getItem('beram_token'));
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('beram_user');
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  });
  const [verifying, setVerifying] = useState(Boolean(token));

  const logout = useCallback(() => {
    localStorage.removeItem('beram_token');
    localStorage.removeItem('beram_user');
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;
    if (!token) {
      setVerifying(false);
      return undefined;
    }

    api
      .me()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
        localStorage.setItem('beram_user', JSON.stringify(res.user));
      })
      .catch(() => {
        if (!active) return;
        logout();
      })
      .finally(() => {
        if (active) setVerifying(false);
      });

    return () => {
      active = false;
    };
  }, [token, logout]);

  const login = useCallback(async (email, password) => {
    const res = await api.login(email, password);
    localStorage.setItem('beram_token', res.token);
    localStorage.setItem('beram_user', JSON.stringify(res.user));
    setToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  return (
    <AuthContext.Provider value={{ token, user, verifying, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
