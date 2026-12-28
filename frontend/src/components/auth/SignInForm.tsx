import React, { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Mail, MailCheck } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { AuthFailure } from '../../lib/authErrors';
import { destinationFor, formatWait, isValidEmail, startCooldown, suggestEmail, useCooldown, withNext } from '../../lib/authFlow';
import { setKeepSignedIn } from '../../lib/authStorage';
import { authService } from '../../services/authService';
import { AuthField, PasswordField, SubmitButton, focusFirstError } from './AuthFields';
import { AuthNotice, FailureNotice } from './AuthNotice';

const CODE_WAIT = 60;

export const SignInForm: React.FC<{ next: string | null }> = ({ next }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { refresh, endedReason, clearEndedReason } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);

  const [email, setEmail] = useState<string>((location.state as { email?: string } | null)?.email ?? '');
  const [password, setPassword] = useState('');
  const [keep, setKeep] = useState(true);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [busy, setBusy] = useState<'password' | 'code' | null>(null);
  const [misses, setMisses] = useState(0);
  const [wait, startWait] = useCooldown('signin', 'device');
  const suggestion = suggestEmail(email);
  const cleanEmail = email.trim().toLowerCase();

  const checkEmail = () => (!email.trim() ? 'Enter your email address.' : isValidEmail(email) ? undefined : 'Enter a full email address, like name@example.com.');

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (inFlight.current || wait > 0) return;
    const found = { email: checkEmail(), password: password ? undefined : 'Enter your password.' };
    setErrors(found);
    setFailure(null);
    if (found.email || found.password) return focusFirstError(formRef.current);

    inFlight.current = true;
    setBusy('password');
    setKeepSignedIn(keep);
    const result = await authService.login(cleanEmail, password);
    if (result.success) {
      clearEndedReason();
      await refresh();
      navigate(destinationFor(result.user, { next }), { replace: true });
      return;
    }
    inFlight.current = false;
    setBusy(null);
    setFailure(result.failure ?? null);
    if (result.failure?.code === 'invalid_credentials') setMisses((n) => n + 1);
    if (result.failure?.retryAfter) startWait(result.failure.retryAfter);
  };

  const sendCode = async (type: 'signup' | 'login') => {
    if (inFlight.current) return;
    const problem = checkEmail();
    setErrors({ email: problem });
    setFailure(null);
    if (problem) return focusFirstError(formRef.current);

    inFlight.current = true;
    setBusy('code');
    setKeepSignedIn(keep);
    const result = await authService.sendCode(cleanEmail, type);
    inFlight.current = false;
    setBusy(null);
    if (!result.success) {
      // Limited because a code was sent moments ago: that code is still good, so go and use it.
      if (result.failure?.code !== 'rate_limited') return setFailure(result.failure ?? null);
      startCooldown(type, cleanEmail, result.failure.retryAfter ?? CODE_WAIT);
    } else {
      startCooldown(type, cleanEmail, CODE_WAIT);
    }
    navigate(withNext(`/verify?type=${type}&email=${encodeURIComponent(cleanEmail)}`, next));
  };

  const toReset = () => navigate(withNext('/forgot-password', next), { state: { email: email.trim() } });

  const wayOut = () => {
    switch (failure?.code) {
      case 'invalid_credentials':
        return (
          <>
            <button type="button" onClick={toReset}>Reset password</button>
            <button type="button" onClick={() => void sendCode('login')}>Email me a code</button>
          </>
        );
      case 'email_not_confirmed':
        return <button type="button" onClick={() => void sendCode('signup')}>Send me a new code</button>;
      case 'offline':
      case 'timeout':
      case 'server':
        return <button type="button" onClick={() => void submit()}>Try again</button>;
      default:
        return null;
    }
  };

  return (
    <>
      <h1>Sign in</h1>
      <p className="sub">
        New to Rentivo? <Link to={withNext('/signup', next)} state={{ email: email.trim() }} className="auth-link-btn">Create an account</Link>
      </p>

      {failure ? (
        <FailureNotice
          failure={failure.code === 'invalid_credentials' && misses >= 3
            ? { ...failure, message: 'Still not matching. Resetting your password or using an email code is usually quicker.' }
            : failure}
          wait={wait}
          actions={wayOut()}
        />
      ) : endedReason ? (
        <AuthNotice tone={endedReason.code === 'suspended' ? 'danger' : 'info'} title={endedReason.title}>{endedReason.message}</AuthNotice>
      ) : next ? (
        <AuthNotice title="Sign in to continue">We will take you straight back to where you were.</AuthNotice>
      ) : null}

      <form ref={formRef} onSubmit={submit} noValidate>
        <AuthField
          label="Email address"
          type="email"
          name="email"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          icon={<Mail size={18} />}
          placeholder="name@example.com"
          value={email}
          onValue={(v) => { setEmail(v); setErrors((x) => ({ ...x, email: undefined })); }}
          onBlur={() => { if (email.trim()) setErrors((x) => ({ ...x, email: checkEmail() })); }}
          error={errors.email}
        >
          {suggestion && (
            <button type="button" className="auth-suggest" onClick={() => { setEmail(suggestion); setErrors((x) => ({ ...x, email: undefined })); }}>
              Did you mean <strong>{suggestion}</strong>?
            </button>
          )}
        </AuthField>

        <PasswordField
          label="Password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          value={password}
          onValue={(v) => { setPassword(v); setErrors((x) => ({ ...x, password: undefined })); }}
          error={errors.password}
        />

        <div className="auth-row-between">
          <label className="auth-checkbox-row">
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
            <span>Keep me signed in</span>
          </label>
          <button type="button" className="auth-link-btn" onClick={toReset}>Forgot password?</button>
        </div>
        {!keep && <p className="auth-field-subtext auth-keep-hint">Good for shared computers: you will be signed out when you close this tab.</p>}

        <SubmitButton busy={busy === 'password'} busyLabel="Signing in…" disabled={wait > 0}>
          {wait > 0 ? `Try again in ${formatWait(wait)}` : 'Sign in'}
        </SubmitButton>
      </form>

      <div className="auth-divider">or</div>

      <button type="button" className="auth-btn-outline" disabled={busy !== null} onClick={() => void sendCode('login')}>
        {busy === 'code' ? <span className="auth-spinner dark" aria-hidden="true" /> : <MailCheck size={18} aria-hidden="true" />}
        {busy === 'code' ? 'Sending your code…' : 'Email me a sign-in code'}
      </button>
    </>
  );
};
