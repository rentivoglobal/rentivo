import React, { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Mail } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { AuthFailure } from '../lib/authErrors';
import { destinationFor, formatWait, isValidEmail, safeNextPath, signupDraft, useCooldown, withNext } from '../lib/authFlow';
import { authService } from '../services/authService';
import { AuthField, SubmitButton, focusFirstError } from '../components/auth/AuthFields';
import { AuthNotice, FailureNotice } from '../components/auth/AuthNotice';
import { AuthShell, AuthState } from '../components/auth/AuthShell';
import { InboxLink } from '../components/auth/InboxLink';
import { OtpInput } from '../components/auth/OtpInput';

export const VerifyPage: React.FC = () => {
  const [params, setParams] = useSearchParams();
  const type = params.get('type') === 'login' ? 'login' : 'signup';
  const email = (params.get('email') || '').trim().replace(/ /g, '+').toLowerCase();
  const next = safeNextPath(params.get('next'));
  const back = type === 'signup' ? { label: 'Back to sign-up', to: withNext('/signup', next) } : { label: 'Back to sign in', to: withNext('/login', next) };

  return (
    <AuthShell
      headline={type === 'signup' ? 'One last step.' : 'Sign in without a password.'}
      subtext={type === 'signup' ? 'Confirming your email keeps your account yours and makes sure updates reach you.' : 'We email you a code that only you can use.'}
      image={{ src: 'https://ik.imagekit.io/3unwhixxd/sign%20in.png', alt: '' }}
      back={back}
    >
      {isValidEmail(email) ? (
        // Keyed so that a different address starts with a clean slate.
        <CodeEntry key={`${type}:${email}`} type={type} email={email} next={next} />
      ) : (
        <AskForEmail type={type} onEmail={(value) => setParams((p) => { p.set('email', value); p.set('type', type); return p; }, { replace: true })} />
      )}
    </AuthShell>
  );
};

const CodeEntry: React.FC<{ type: 'signup' | 'login'; email: string; next: string | null }> = ({ type, email, next }) => {
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const inFlight = useRef(false);
  const [code, setCode] = useState('');
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [misses, setMisses] = useState(0);
  const [status, setStatus] = useState<'idle' | 'checking' | 'sending' | 'done'>('idle');
  const [resent, setResent] = useState(false);
  const [wait, startWait] = useCooldown(type, email);
  const [checkWait, startCheckWait] = useCooldown('check-code', email);
  const isNew = type === 'signup';

  const verify = async (value: string) => {
    if (inFlight.current || checkWait > 0) return;
    if (value.length !== 6) return;
    inFlight.current = true;
    setStatus('checking');
    setFailure(null);
    setResent(false);
    const result = await authService.verifyCode(email, value);
    if (result.success) {
      setStatus('done');
      signupDraft.clear();
      await refresh();
      navigate(destinationFor(result.user, { next, isNew }), { replace: true });
      return;
    }
    inFlight.current = false;
    setStatus('idle');
    setFailure(result.failure ?? null);
    if (result.failure?.code === 'code_invalid') {
      setMisses((n) => n + 1);
      setCode('');
    }
    if (result.failure?.retryAfter) startCheckWait(result.failure.retryAfter);
  };

  const resend = async () => {
    if (inFlight.current || wait > 0) return;
    inFlight.current = true;
    setStatus('sending');
    setFailure(null);
    setResent(false);
    const result = await authService.sendCode(email, type);
    inFlight.current = false;
    setStatus('idle');
    if (!result.success) {
      if (result.failure?.retryAfter) startWait(result.failure.retryAfter);
      return setFailure(result.failure ?? null);
    }
    startWait(60);
    setMisses(0);
    setCode('');
    setResent(true);
  };

  // Confirming from the email link in another tab finishes the job here too.
  if (user && status === 'idle') return <Navigate to={destinationFor(user, { next, isNew })} replace />;

  if (status === 'done') {
    return <AuthState tone="success" icon={<CheckCircle2 size={28} />} title={isNew ? 'Email confirmed' : 'You are signed in'} message="Taking you to your account…" />;
  }

  const shown = failure?.code === 'code_invalid' && misses >= 3
    ? { ...failure, title: 'Still not working', message: 'Ask for a new code below. Only the newest one works, and it replaces the older ones.' }
    : failure;
  const canRetry = failure && ['offline', 'timeout', 'server'].includes(failure.code) && code.length === 6;

  return (
    <>
      <h1>{isNew ? 'Confirm your email' : 'Enter your sign-in code'}</h1>
      <p className="sub">
        {isNew ? <>We sent a 6-digit code to <strong>{email}</strong>.</> : <>If <strong>{email}</strong> has an account, a 6-digit code is on its way.</>}{' '}
        <Link className="auth-link-btn" to={withNext(isNew ? '/signup' : '/login', next)} state={{ email }}>Wrong email?</Link>
      </p>

      {shown && (
        <div id="code-error">
          <FailureNotice
            failure={shown}
            wait={Math.max(wait, checkWait)}
            actions={canRetry ? <button type="button" onClick={() => void verify(code)}>Try again</button> : null}
          />
        </div>
      )}
      {resent && <AuthNotice tone="success" title="New code sent">Use the newest email. Older codes no longer work.</AuthNotice>}

      <form onSubmit={(e) => { e.preventDefault(); void verify(code); }}>
        <OtpInput
          autoFocus
          value={code}
          onValue={(v) => { setCode(v); if (failure?.code === 'code_invalid' && v) setFailure(null); }}
          onComplete={(v) => void verify(v)}
          invalid={failure?.code === 'code_invalid'}
          busy={status === 'checking'}
          errorId={shown ? 'code-error' : undefined}
        />
        <SubmitButton busy={status === 'checking'} busyLabel="Checking your code…" disabled={code.length !== 6 || checkWait > 0}>
          {isNew ? 'Confirm email' : 'Sign in'}
        </SubmitButton>
      </form>

      <div className="auth-actions">
        <InboxLink email={email} />
        <button type="button" className="auth-btn-outline" disabled={wait > 0 || status !== 'idle'} onClick={() => void resend()}>
          {status === 'sending' ? 'Sending a new code…' : wait > 0 ? `Send a new code in ${formatWait(wait)}` : 'Send a new code'}
        </button>
      </div>

      <details className="auth-details">
        <summary>Did not get the email?</summary>
        <ul>
          <li>Give it a minute or two, then check your spam and promotions folders.</li>
          <li>Make sure <strong>{email}</strong> is spelled correctly.</li>
          {isNew
            ? <li>Already confirmed? <Link className="auth-link-btn" to={withNext('/login', next)} state={{ email }}>Sign in</Link></li>
            : <li>No account yet? <Link className="auth-link-btn" to={withNext('/signup', next)} state={{ email }}>Create one</Link></li>}
        </ul>
      </details>
    </>
  );
};

const AskForEmail: React.FC<{ type: 'signup' | 'login'; onEmail: (email: string) => void }> = ({ type, onEmail }) => {
  const formRef = useRef<HTMLFormElement>(null);
  const [value, setValue] = useState(() => (type === 'signup' ? signupDraft.load()?.email ?? '' : ''));
  const [error, setError] = useState<string>();
  useEffect(() => setError(undefined), [value]);
  return (
    <>
      <h1>Which email is the code for?</h1>
      <p className="sub">Enter the address you used, then type in the code we sent you.</p>
      <form
        ref={formRef}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (isValidEmail(value)) return onEmail(value.trim().toLowerCase());
          setError('Enter a full email address, like name@example.com.');
          focusFirstError(formRef.current);
        }}
      >
        <AuthField label="Email address" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none"
          icon={<Mail size={18} />} placeholder="name@example.com" value={value} onValue={setValue} error={error} />
        <SubmitButton busy={false} busyLabel="">Continue</SubmitButton>
      </form>
    </>
  );
};
