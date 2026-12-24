import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { api, sessionEvents, tokenStore, type User } from './api/client';
import { AuthContext, useAuth } from './auth-context';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(tokenStore.refresh() !== null);

  useEffect(() => {
    if (tokenStore.refresh() === null) return;
    api.me()
      .then(setUser)
      // An expired session is already cleared by the client. Other failures keep it: a reload tries again.
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    const expire = () => setUser(null);
    sessionEvents.addEventListener('expired', expire);
    return () => sessionEvents.removeEventListener('expired', expire);
  }, []);

  const login = async (loginName: string, password: string) => {
    const result = await api.login(loginName, password);
    if ('ticket' in result) return { ticket: result.ticket };
    tokenStore.set(result);
    setUser(await api.me());
    return null;
  };

  const completeLogin = async (ticket: string, code: string) => {
    tokenStore.set(await api.loginSecondFactor(ticket, code));
    setUser(await api.me());
  };

  const reloadUser = async () => setUser(await api.me());

  const logout = async () => {
    const refreshToken = tokenStore.refresh();
    // Close the session here first: a slow or unreachable server must not keep the user logged in.
    tokenStore.clear();
    setUser(null);
    if (refreshToken) await api.logout(refreshToken);
  };

  return <AuthContext.Provider value={{ user, loading, login, completeLogin, reloadUser, logout }}>{children}</AuthContext.Provider>;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p className="muted center">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}
