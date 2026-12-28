import React, { useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Mail, MailCheck } from 'lucide-react';
import { AuthFailure } from '../../lib/authErrors';
import { formatWait, isValidEmail, startCooldown, suggestEmail, useCooldown, withNext } from '../../lib/authFlow';
import { authService } from '../../services/authService';
import { AuthField, SubmitButton, focusFirstError } from './AuthFields';
import { AuthNotice, FailureNotice } from './AuthNotice';
import { AuthState } from './AuthShell';
import { InboxLink } from './InboxLink';

export const ForgotPasswordForm: React.FC<{ next: string | null }> = ({ next }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const [email, setEmail] = useState<string>((location.state as { email?: string } | null)?.email ?? '');
  const [error, setError] = useState<string | undefined>();
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [resent, setResent] = useState(false);
  const [wait] = useCooldown('reset', sentTo ?? email);
  const suggestion = suggestEmail(email);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (inFlight.current || wait > 0) return;
    const problem = !email.trim() ? 'Enter your email address.' : isValidEmail(email) ? undefined : 'Enter a full email address, like name@example.com.';
    setError(problem);
    setFailure(null);
    setResent(false);
    if (problem) return focusFirstError(formRef.current);

    inFlight.current = true;
    setBusy(true);
    const target = email.trim().toLowerCase();
    const result = await authService.requestPasswordReset(target);
    inFlight.current = false;
    setBusy(false);
    if (!result.success) {
      if (result.failure?.retryAfter) startCooldown('reset', target, result.failure.retryAfter);
      return setFailure(result.failure ?? null);
    }
    startCooldown('reset', target, 60);
    setResent(sentTo === target);
    setSentTo(target);
  };

  if (sentTo) {
    return (
      <>
        <AuthState
          tone="info"
          icon={<MailCheck size={28} />}
          title="Check your email"
          message={<>If <strong>{sentTo}</strong> has a Rentivo account, a reset link is on its way. If it does not, no email is sent.</>}
        >
          <InboxLink email={sentTo} />
          <button type="button" className="auth-btn-outline" disabled={wait > 0 || busy} onClick={() => void send()}>
            {busy ? 'Sending…' : wait > 0 ? `Send again in ${formatWait(wait)}` : 'Send the link again'}
          </button>
        </AuthState>
        {failure && <FailureNotice failure={failure} wait={wait} />}
        {resent && !failure && <AuthNotice tone="success" title="Sent again">Use the link in the newest email.</AuthNotice>}
        <p className="auth-help">
          Nothing after a few minutes? Check spam. You may have signed up with another address:{' '}
          <button type="button" className="auth-link-btn" onClick={() => { setSentTo(null); setFailure(null); setResent(false); }}>try a different email</button>.
        </p>
      </>
    );
  }

  return (
    <>
      <h1>Reset your password</h1>
      <p className="sub">Enter the email you signed up with and we will send you a link to choose a new password.</p>
      {failure && (
        <FailureNotice
          failure={failure}
          wait={wait}
          actions={['offline', 'timeout', 'server'].includes(failure.code) ? <button type="button" onClick={() => void send()}>Try again</button> : null}
        />
      )}
      <form ref={formRef} onSubmit={send} noValidate>
        <AuthField
          label="Email address" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
          icon={<Mail size={18} />} placeholder="name@example.com" value={email}
          onValue={(v) => { setEmail(v); setError(undefined); }} error={error}
        >
          {suggestion && (
            <button type="button" className="auth-suggest" onClick={() => { setEmail(suggestion); setError(undefined); }}>Did you mean <strong>{suggestion}</strong>?</button>
          )}
        </AuthField>
        <SubmitButton busy={busy} busyLabel="Sending your link…" disabled={wait > 0}>
          {wait > 0 ? `Try again in ${formatWait(wait)}` : 'Send reset link'}
        </SubmitButton>
      </form>
      <p className="auth-help">
        Remembered it?{' '}
        <button type="button" className="auth-link-btn" onClick={() => navigate(withNext('/login', next), { state: { email } })}>Back to sign in</button>
      </p>
    </>
  );
};
