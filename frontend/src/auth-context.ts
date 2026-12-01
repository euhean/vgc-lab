import { createContext, useContext } from 'react';
import type { User } from './api/client';

export interface AuthState {
  user: User | null;
  loading: boolean;
  /** Logs in, or returns a ticket when the account also needs a two-factor code. */
  login: (login: string, password: string) => Promise<{ ticket: string } | null>;
  /** Second login step: a code from the authenticator app, or a recovery code. */
  completeLogin: (ticket: string, code: string) => Promise<void>;
  /** Reloads the user after account changes, such as turning on two-factor authentication. */
  reloadUser: () => Promise<void>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
