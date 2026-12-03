import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { User } from '../types';
import { authService, clearPasswordRecoverySession, markPasswordRecoverySession } from '../services/authService';
import { isLiveBackend } from '../lib/config';
import { supabase } from '../lib/supabase';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  isLister: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loading: true,
  refresh: async () => undefined,
  signOut: async () => undefined,
  isLister: false,
  isAdmin: false
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const next = await authService.getSessionUser();
    setUser(next);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (!isLiveBackend || !supabase) {
      void refresh();
      return;
    }
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') markPasswordRecoverySession();
      if (event === 'SIGNED_OUT') clearPasswordRecoverySession();
      window.setTimeout(() => {
        void refresh();
      }, 0);
    });
    void refresh();
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const signOut = useCallback(async () => {
    await authService.logout();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      refresh,
      signOut,
      isLister: user?.role === 'landlord' || user?.role === 'agent',
      isAdmin: user?.role === 'admin'
    }),
    [user, loading, refresh, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth() {
  return useContext(AuthContext);
}
