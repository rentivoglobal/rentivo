import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Link2Off, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthFailure, failure as makeFailure, failureFromUrl, toAuthFailure } from '../lib/authErrors';
import { destinationFor, passwordProblem, useCooldown, formatWait } from '../lib/authFlow';
import { authService } from '../services/authService';
import { PasswordField, PasswordStrength, SubmitButton, focusFirstError } from '../components/auth/AuthFields';
import { FailureNotice } from '../components/auth/AuthNotice';
import { AuthShell, AuthState } from '../components/auth/AuthShell';

type Stage = { name: 'checking' } | { name: 'form' } | { name: 'done' } | { name: 'broken'; failure: AuthFailure };

export const ResetPasswordPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const [openedAt] = useState(() => window.location.href);
  const [stage, setStage] = useState<Stage>({ name: 'checking' });
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCooldown('new-password', 'device');

  const checkLink = useCallback(async () => {
    setStage({ name: 'checking' });
    const reported = failureFromUrl(openedAt);
    if (reported) return setStage({ name: 'broken', failure: reported });
    try {
      if (new URL(openedAt).searchParams.has('token_hash')) {
        const refused = await authService.finishLink(openedAt);
        if (refused) return setStage({ name: 'broken', failure: refused });
        // The key is used up: drop it so that refreshing the page still works.
        window.history.replaceState(window.history.state, '', '/reset-password');
        await refresh();
        return setStage({ name: 'form' });
      }
      if (await authService.hasActiveRecoverySession()) return setStage({ name: 'form' });
      const problem = await authService.finishLink();
      if (problem?.code === 'offline' || problem?.code === 'timeout') return setStage({ name: 'broken', failure: problem });
      const elsewhere = new URL(openedAt).searchParams.has('code') && problem?.code !== 'link_invalid';
      setStage({
        name: 'broken',
        failure: elsewhere
          ? makeFailure('link_other_device', { message: 'Reset links only work in the browser you requested them from. Open it there, or request a new link here.' })
          : makeFailure('link_invalid')
      });
    } catch (err) {
      setStage({ name: 'broken', failure: toAuthFailure(err) });
    }
  }, [openedAt, refresh]);

  useEffect(() => { void checkLink(); }, [checkLink]);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (inFlight.current || wait > 0) return;
    const problem = passwordProblem(password) ?? undefined;
    setError(problem);
    setFailure(null);
    if (problem) return focusFirstError(formRef.current);
    inFlight.current = true;
    setBusy(true);
    const result = await authService.updatePassword(password);
    inFlight.current = false;
    setBusy(false);
    if (result.success) {
      setStage({ name: 'done' });
      void refresh();
      return;
    }
    if (result.failure?.code === 'session_expired') return setStage({ name: 'broken', failure: makeFailure('link_invalid') });
    if (result.failure?.retryAfter) startWait(result.failure.retryAfter);
    setFailure(result.failure ?? null);
  };

  const connection = stage.name === 'broken' && ['offline', 'timeout', 'server'].includes(stage.failure.code);

  return (
    <AuthShell
      headline="Let us get you back in."
      subtext="Your saved places and requests stay exactly as they are."
      image={{ src: 'https://ik.imagekit.io/3unwhixxd/forget%20password.png', alt: '' }}
      back={{ label: 'Back to sign in', to: '/login' }}
    >
      {stage.name === 'checking' && <AuthState tone="busy" title="Checking your link" message="One moment." />}

      {stage.name === 'broken' && (
        <AuthState tone={connection ? 'warning' : 'danger'} icon={connection ? <WifiOff size={28} /> : <Link2Off size={28} />} title={stage.failure.title} message={stage.failure.message}>
          {connection ? (
            <button type="button" className="auth-btn-primary" onClick={() => void checkLink()}>Try again</button>
          ) : (
            <button type="button" className="auth-btn-primary" onClick={() => navigate('/forgot-password')}>Request a new link</button>
          )}
          <button type="button" className="auth-btn-outline" onClick={() => navigate('/login')}>Back to sign in</button>
        </AuthState>
      )}

      {stage.name === 'done' && (
        <AuthState tone="success" icon={<CheckCircle2 size={28} />} title="Password changed" message="You are signed in here, and signed out everywhere else.">
          <button type="button" className="auth-btn-primary" onClick={() => navigate(destinationFor(user), { replace: true })}>Continue to Rentivo</button>
        </AuthState>
      )}

      {stage.name === 'form' && (
        <>
          <h1>Choose a new password</h1>
          <p className="sub">{user ? <>For <strong>{user.email}</strong>. </> : null}Pick something you do not use on other sites.</p>
          {failure && (
            <FailureNotice failure={failure} wait={wait}
              actions={['offline', 'timeout', 'server'].includes(failure.code) ? <button type="button" onClick={() => void submit()}>Try again</button> : null} />
          )}
          <form ref={formRef} onSubmit={submit} noValidate>
            {/* Lets password managers update the right entry. */}
            <input type="email" name="email" autoComplete="username" value={user?.email ?? ''} readOnly hidden />
            <PasswordField label="New password" name="new-password" autoComplete="new-password" placeholder="At least 8 characters"
              value={password} onValue={(v) => { setPassword(v); setError(undefined); }} error={error}>
              <PasswordStrength password={password} />
            </PasswordField>
            <SubmitButton busy={busy} busyLabel="Saving your password…" disabled={wait > 0}>
              {wait > 0 ? `Try again in ${formatWait(wait)}` : 'Save new password'}
            </SubmitButton>
          </form>
        </>
      )}
    </AuthShell>
  );
};
