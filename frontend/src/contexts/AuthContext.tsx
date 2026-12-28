import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { User } from '../types';
import { authService, clearPasswordRecoverySession, markPasswordRecoverySession } from '../services/authService';
import { AuthFailure, failure, toAuthFailure, withTimeout } from '../lib/authErrors';
import { isLiveBackend } from '../lib/config';
import { supabase } from '../lib/supabase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  /** Set when we could not find out who is signed in, which is different from "nobody is". */
  error: AuthFailure | null;
  /** Why the person was signed out without asking to be. */
  endedReason: AuthFailure | null;
  clearEndedReason: () => void;
  refresh: () => Promise<User | null>;
  signOut: () => Promise<void>;
  isLister: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  error: null,
  endedReason: null,
  clearEndedReason: () => undefined,
  refresh: async () => null,
  signOut: async () => undefined,
  isLister: false,
  isAdmin: false
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AuthFailure | null>(null);
  const [endedReason, setEndedReason] = useState<AuthFailure | null>(null);
  const userRef = useRef<User | null>(null);
  const latestRefresh = useRef(0);
  const signingOut = useRef(false);

  const applyUser = useCallback((next: User | null) => {
    // Supabase re-announces the session whenever the tab regains focus. Keeping the same
    // object stops open forms from resetting when nothing about the person changed.
    if (JSON.stringify(next) === JSON.stringify(userRef.current)) return;
    userRef.current = next;
    setUser(next);
  }, []);

  const refresh = useCallback(async (): Promise<User | null> => {
    const turn = ++latestRefresh.current;
    try {
      const next = await withTimeout(authService.getSessionUser(), 15000);
      if (turn === latestRefresh.current) {
        applyUser(next);
        setError(null);
        if (next) setEndedReason(null);
      }
      return next;
    } catch (err) {
      const reason = toAuthFailure(err);
      if (turn === latestRefresh.current) {
        if (reason.code === 'suspended') {
          await authService.logout();
          applyUser(null);
          setEndedReason(reason);
        } else {
          setError(reason);
        }
      }
      return userRef.current;
    } finally {
      if (turn === latestRefresh.current) setLoading(false);
    }
  }, [applyUser]);

  useEffect(() => {
    if (!isLiveBackend || !supabase) {
      void refresh();
      return;
    }
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') markPasswordRecoverySession();
      if (event === 'SIGNED_OUT') {
        clearPasswordRecoverySession();
        if (userRef.current && !signingOut.current) setEndedReason(failure('session_expired'));
      }
      window.setTimeout(() => {
        void refresh();
      }, 0);
    });
    void refresh();
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  // A failed check caused by a dropped connection should heal itself.
  useEffect(() => {
    if (!error) return;
    const retry = () => void refresh();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [error, refresh]);

  const signOut = useCallback(async () => {
    signingOut.current = true;
    try {
      await authService.logout();
      applyUser(null);
      setEndedReason(null);
    } finally {
      signingOut.current = false;
    }
  }, [applyUser]);

  const clearEndedReason = useCallback(() => setEndedReason(null), []);

  const value = useMemo(
    () => ({
      user,
      loading,
      error,
      endedReason,
      clearEndedReason,
      refresh,
      signOut,
      isLister: user?.role === 'landlord' || user?.role === 'agent',
      isAdmin: user?.role === 'admin'
    }),
    [user, loading, error, endedReason, clearEndedReason, refresh, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  return useContext(AuthContext);
}
