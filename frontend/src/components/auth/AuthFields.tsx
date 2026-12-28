import React, { useId, useState } from 'react';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock } from 'lucide-react';

interface AuthFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'prefix'> {
  label: string;
  value: string;
  onValue: (value: string) => void;
  icon?: React.ReactNode;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  hint?: React.ReactNode;
  optional?: boolean;
  error?: string | null;
  children?: React.ReactNode;
}

export const AuthField: React.FC<AuthFieldProps> = ({
  label, value, onValue, icon, prefix, suffix, hint, optional, error, children, ...input
}) => {
  const id = useId();
  const described = [error ? `${id}-error` : null, hint ? `${id}-hint` : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`auth-field ${error ? 'error' : ''}`}>
      <label htmlFor={id} className="auth-field-label">
        <span>{label}</span>
        {optional && <span className="auth-optional-chip">Optional</span>}
      </label>
      <div className="auth-input-wrap">
        {icon && <span className="li" aria-hidden="true">{icon}</span>}
        {prefix}
        <input
          {...input}
          id={id}
          value={value}
          onChange={(e) => onValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={described}
          aria-required={optional ? undefined : true}
        />
        {suffix}
      </div>
      {error && (
        <p id={`${id}-error`} className="auth-field-error">
          <AlertCircle size={14} aria-hidden="true" />
          {error}
        </p>
      )}
      {hint && <p id={`${id}-hint`} className="auth-field-subtext">{hint}</p>}
      {children}
    </div>
  );
};

export const PasswordField: React.FC<Omit<AuthFieldProps, 'type' | 'icon' | 'suffix'>> = ({ hint, onKeyDown, onBlur, ...props }) => {
  const [visible, setVisible] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  return (
    <AuthField
      {...props}
      type={visible ? 'text' : 'password'}
      icon={<Lock size={18} />}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      onKeyDown={(e) => { setCapsLock(e.getModifierState?.('CapsLock') ?? false); onKeyDown?.(e); }}
      onBlur={(e) => { setCapsLock(false); onBlur?.(e); }}
      hint={capsLock ? 'Caps Lock is on.' : hint}
      suffix={
        <button
          type="button"
          className="auth-toggle-eye"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      }
    />
  );
};

const STRENGTH = [
  { label: 'Too short', color: '#B42318' },
  { label: 'Easy to guess', color: '#B42318' },
  { label: 'Fair', color: '#A15C00' },
  { label: 'Good', color: '#16794A' },
  { label: 'Strong', color: '#16794A' }
];

function strengthOf(password: string): number {
  if (password.length < 8) return 0;
  if (/^(.)\1+$/.test(password) || /password|12345678|qwerty|rentivo/i.test(password)) return 1;
  // Length matters more than symbols: a long phrase beats "P@ssw0rd".
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  return Math.min(4, 1 + (password.length >= 12 ? 1 : 0) + (password.length >= 16 ? 1 : 0) + (kinds >= 2 ? 1 : 0) + (kinds >= 3 ? 1 : 0));
}

export const PasswordStrength: React.FC<{ password: string }> = ({ password }) => {
  if (!password) return null;
  const score = strengthOf(password);
  const level = STRENGTH[score];
  return (
    <div className="auth-strength-wrap">
      <div className="auth-strength-track" aria-hidden="true">
        {[1, 2, 3, 4].map((seg) => (
          <span key={seg} className="auth-strength-seg" style={{ background: seg <= Math.max(score, 1) ? level.color : undefined }} />
        ))}
      </div>
      <span className="auth-strength-label" role="status" style={{ color: level.color }}>{level.label}</span>
    </div>
  );
};

interface SubmitButtonProps {
  busy: boolean;
  busyLabel: string;
  disabled?: boolean;
  children: React.ReactNode;
}

export const SubmitButton: React.FC<SubmitButtonProps> = ({ busy, busyLabel, disabled, children }) => (
  <button type="submit" className="auth-btn-primary" disabled={disabled} aria-disabled={busy || undefined}>
    {busy ? (
      <><span className="auth-spinner" aria-hidden="true" /><span role="status">{busyLabel}</span></>
    ) : (
      <><span>{children}</span><ArrowRight size={18} aria-hidden="true" /></>
    )}
  </button>
);

/** Send people straight to the first field that needs fixing. */
export function focusFirstError(form: HTMLFormElement | null): void {
  window.setTimeout(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(), 0);
}
