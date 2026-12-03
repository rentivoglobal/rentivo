import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authService } from '../services/authService';

export const AuthCallbackPage: React.FC = () => {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const run = async () => {
      try {
        const url = new URL(window.location.href);
        const hashParams = new URLSearchParams(url.hash.slice(1));
        if (url.searchParams.get('type') === 'recovery' || hashParams.get('type') === 'recovery') {
          const hasRecoverySession = await authService.hasActiveRecoverySession();
          if (!hasRecoverySession) throw new Error('This password reset link is invalid or has expired.');
          navigate('/reset-password', { replace: true });
          return;
        }
        const user = await authService.getSessionUser();
        if (!user) throw new Error('The sign-in link is invalid or has expired. Request a new link and try again.');
        if (user?.role === 'admin') navigate('/admin', { replace: true });
        else if (user?.role === 'landlord' || user?.role === 'agent') navigate('/lister', { replace: true });
        else navigate('/search', { replace: true });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not complete sign-in.');
      }
    };
    void run();
  }, [navigate]);

  return (
    <div style={{ minHeight: '70vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <div style={{ textAlign: 'center', color: '#000052' }}>
        <img src="/RENTIVO-lockup.svg" alt="Rentivo" style={{ height: 32, marginBottom: 16 }} />
        <p>{error || 'Completing sign-in…'}</p>
      </div>
    </div>
  );
};
