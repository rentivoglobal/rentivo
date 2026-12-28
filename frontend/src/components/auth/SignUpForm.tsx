import React, { useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Building2, Home, Mail, Phone, User } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { AuthFailure } from '../../lib/authErrors';
import { destinationFor, formatWait, isValidEmail, passwordProblem, signupDraft, startCooldown, suggestEmail, useCooldown, withNext } from '../../lib/authFlow';
import { setKeepSignedIn } from '../../lib/authStorage';
import { authService } from '../../services/authService';
import { UserRole } from '../../types';
import { validateNigerianPhone } from '../../utils/phoneValidator';
import { AuthField, PasswordField, PasswordStrength, SubmitButton, focusFirstError } from './AuthFields';
import { FailureNotice } from './AuthNotice';

type Role = 'renter' | 'lister';
type Errors = Partial<Record<'fullName' | 'phone' | 'email' | 'password' | 'terms', string>>;

interface SignUpFormProps {
  role: Role;
  onRole: (role: Role) => void;
  next: string | null;
  onWorking: (working: boolean) => void;
}

export const SignUpForm: React.FC<SignUpFormProps> = ({ role, onRole, next, onWorking }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const { refresh } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);

  // Coming back from the code screen to fix a typo should not mean typing it all again.
  const [form, setForm] = useState(() => {
    const draft = signupDraft.load();
    const email = (location.state as { email?: string } | null)?.email;
    return {
      fullName: draft?.fullName ?? '',
      phone: draft?.phone ?? '',
      email: email || (draft?.email ?? ''),
      agencyName: draft?.agencyName ?? '',
      password: '',
      terms: false
    };
  });
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<AuthFailure | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, startWait] = useCooldown('signup-form', 'device');
  const suggestion = suggestEmail(form.email);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((x) => ({ ...x, [key]: undefined }));
  };

  const check = (): Errors => {
    const phone = validateNigerianPhone(form.phone);
    return {
      fullName: form.fullName.trim().length < 2 ? 'Enter your full name.' : undefined,
      phone: phone.isValid ? undefined : phone.errorMessage || 'Enter a valid Nigerian phone number.',
      email: !form.email.trim() ? 'Enter your email address.' : isValidEmail(form.email) ? undefined : 'Enter a full email address, like name@example.com.',
      password: passwordProblem(form.password) ?? undefined,
      terms: form.terms ? undefined : 'Please agree to the terms to create an account.'
    };
  };
  const checkOnLeave = (key: keyof Errors, filled: string) => () => {
    if (filled.trim()) setErrors((x) => ({ ...x, [key]: check()[key] }));
  };

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (inFlight.current || wait > 0) return;
    const found = check();
    setErrors(found);
    setFailure(null);
    if (Object.values(found).some(Boolean)) return focusFirstError(formRef.current);

    inFlight.current = true;
    setBusy(true);
    onWorking(true);
    setKeepSignedIn(true);
    const email = form.email.trim().toLowerCase();
    signupDraft.save({ fullName: form.fullName, phone: form.phone, email, agencyName: form.agencyName, role });
    const agencyName = role === 'lister' ? form.agencyName.trim() : '';
    const dbRole: UserRole = role === 'lister' ? (agencyName ? 'agent' : 'landlord') : 'tenant';
    const result = await authService.signup({
      fullName: form.fullName.trim(),
      phone: validateNigerianPhone(form.phone).cleaned,
      email,
      role: dbRole,
      agencyName: agencyName || undefined,
      password: form.password
    });

    if (result.success && result.needsConfirmation) {
      startCooldown('signup', email, 60);
      navigate(withNext(`/verify?type=signup&email=${encodeURIComponent(email)}`, next));
      return;
    }
    if (result.success) {
      signupDraft.clear();
      await refresh();
      navigate(destinationFor(result.user, { next, isNew: true }), { replace: true });
      return;
    }
    inFlight.current = false;
    setBusy(false);
    onWorking(false);
    setFailure(result.failure ?? null);
    if (result.failure?.retryAfter) startWait(result.failure.retryAfter);
    formRef.current?.closest('.auth-form-wrap')?.scrollIntoView({ block: 'start' });
  };

  const known = { email: form.email.trim() };
  const wayOut = () => {
    switch (failure?.code) {
      case 'account_exists':
        return (
          <>
            <Link to={withNext('/login', next)} state={known}>Sign in</Link>
            <Link to={withNext('/forgot-password', next)} state={known}>Reset password</Link>
          </>
        );
      case 'timeout':
        return (
          <>
            <Link to={withNext('/login', next)} state={known}>Sign in</Link>
            <button type="button" onClick={() => void submit()}>Try again</button>
          </>
        );
      case 'offline':
      case 'server':
        return <button type="button" onClick={() => void submit()}>Try again</button>;
      default:
        return null;
    }
  };

  return (
    <>
      <h1>Create your account</h1>
      <p className="sub">
        Already have one? <Link to={withNext('/login', next)} state={known} className="auth-link-btn">Sign in</Link>
      </p>

      {failure && <FailureNotice failure={failure} wait={wait} actions={wayOut()} />}

      <form ref={formRef} onSubmit={submit} noValidate>
        <fieldset className="auth-roles">
          <legend>I want to</legend>
          <label className={role === 'renter' ? 'on' : ''}>
            <input type="radio" name="role" checked={role === 'renter'} onChange={() => onRole('renter')} />
            <Home size={20} aria-hidden="true" />
            <span><strong>Rent a place</strong>Search and request viewings</span>
          </label>
          <label className={role === 'lister' ? 'on' : ''}>
            <input type="radio" name="role" checked={role === 'lister'} onChange={() => onRole('lister')} />
            <Building2 size={20} aria-hidden="true" />
            <span><strong>List a property</strong>For landlords and agents</span>
          </label>
        </fieldset>

        <AuthField
          label="Full name" name="name" autoComplete="name" icon={<User size={18} />} placeholder="Adeola Balogun"
          value={form.fullName} onValue={(v) => set('fullName', v)} onBlur={checkOnLeave('fullName', form.fullName)} error={errors.fullName}
        />
        <AuthField
          label="Phone number" type="tel" name="tel" autoComplete="tel" inputMode="tel" icon={<Phone size={18} />} placeholder="0803 123 4567"
          value={form.phone} onValue={(v) => set('phone', v)} onBlur={checkOnLeave('phone', form.phone)} error={errors.phone}
        />
        <AuthField
          label="Email address" type="email" name="email" autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
          icon={<Mail size={18} />} placeholder="name@example.com" hint="Use one you can open now, in case we need to send you a code."
          value={form.email} onValue={(v) => set('email', v)} onBlur={checkOnLeave('email', form.email)} error={errors.email}
        >
          {suggestion && (
            <button type="button" className="auth-suggest" onClick={() => set('email', suggestion)}>Did you mean <strong>{suggestion}</strong>?</button>
          )}
        </AuthField>
        {role === 'lister' && (
          <AuthField
            label="Agency or business name" optional name="organization" autoComplete="organization" icon={<Building2 size={18} />}
            placeholder="Bodija Properties Ltd" hint="Leave this empty if you are letting your own property."
            value={form.agencyName} onValue={(v) => set('agencyName', v)}
          />
        )}
        <PasswordField
          label="Password" name="new-password" autoComplete="new-password" placeholder="At least 8 characters"
          value={form.password} onValue={(v) => set('password', v)} onBlur={checkOnLeave('password', form.password)} error={errors.password}
        >
          <PasswordStrength password={form.password} />
        </PasswordField>

        <div className={`auth-terms ${errors.terms ? 'error' : ''}`}>
          <label className="auth-checkbox-row">
            <input
              type="checkbox" checked={form.terms} onChange={(e) => set('terms', e.target.checked)}
              aria-invalid={errors.terms ? true : undefined} aria-describedby={errors.terms ? 'terms-error' : undefined}
            />
            <span>
              I agree to the <a href="/terms" target="_blank" rel="noopener" className="auth-link-btn">Terms of Service</a> and{' '}
              <a href="/privacy" target="_blank" rel="noopener" className="auth-link-btn">Privacy Policy</a>
            </span>
          </label>
          {errors.terms && <p id="terms-error" className="auth-field-error">{errors.terms}</p>}
        </div>

        <SubmitButton busy={busy} busyLabel="Creating your account…" disabled={wait > 0}>
          {wait > 0 ? `Try again in ${formatWait(wait)}` : 'Create account'}
        </SubmitButton>
      </form>
    </>
  );
};
