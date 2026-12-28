import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Link2Off, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthFailure, failure as makeFailure, failureFromUrl, toAuthFailure } from '../lib/authErrors';
import { destinationFor } from '../lib/authFlow';
import { authService } from '../services/authService';
import { AuthShell, AuthState } from '../components/auth/AuthShell';

const NEW_ACCOUNT_MS = 60 * 60 * 1000;

/** Where confirmation and sign-in links from our emails land. */
export const AuthCallbackPage: React.FC = () => {
  const navigate = useNavigate();
  const { refresh } = useAuth();
  const [openedAt] = useState(() => window.location.href);
  const [failure, setFailure] = useState<AuthFailure | null>(null);

  const finish = useCallback(async () => {
    setFailure(null);
    const reported = failureFromUrl(openedAt);
    if (reported) return setFailure(reported);
    const url = new URL(openedAt);
    if (url.searchParams.get('type') === 'recovery' || new URLSearchParams(url.hash.slice(1)).get('type') === 'recovery') {
      navigate(`/reset-password${url.search}${url.hash}`, { replace: true });
      return;
    }
    try {
      const problem = await authService.finishLink();
      const user = await authService.getSessionUser();
      if (!user) return setFailure(problem ?? makeFailure(url.searchParams.has('code') ? 'link_other_device' : 'link_invalid'));
      await refresh();
      const isNew = Boolean(user.createdAt) && Date.now() - new Date(user.createdAt!).getTime() < NEW_ACCOUNT_MS;
      navigate(destinationFor(user, { isNew }), { replace: true });
    } catch (err) {
      setFailure(toAuthFailure(err));
    }
  }, [navigate, openedAt, refresh]);

  useEffect(() => { void finish(); }, [finish]);

  const connection = failure && ['offline', 'timeout', 'server'].includes(failure.code);

  return (
    <AuthShell headline="Welcome to Rentivo." subtext="Verified places to rent in Ibadan." back={{ label: 'Back to sign in', to: '/login' }}>
      {!failure ? (
        <AuthState tone="busy" title="Signing you in" message="One moment while we check your link." />
      ) : (
        <AuthState tone={connection ? 'warning' : 'danger'} icon={connection ? <WifiOff size={28} /> : <Link2Off size={28} />} title={failure.title} message={failure.message}>
          {connection ? (
            <button type="button" className="auth-btn-primary" onClick={() => void finish()}>Try again</button>
          ) : (
            <button type="button" className="auth-btn-primary" onClick={() => navigate('/login', { replace: true })}>Sign in</button>
          )}
          {/* The sign-in screen can send a fresh code for confirmed and unconfirmed accounts alike. */}
          {connection && <button type="button" className="auth-btn-outline" onClick={() => navigate('/login', { replace: true })}>Back to sign in</button>}
        </AuthState>
      )}
    </AuthShell>
  );
};
