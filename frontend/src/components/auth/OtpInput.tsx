import React, { useId, useRef, useState } from 'react';

interface OtpInputProps {
  value: string;
  onValue: (value: string) => void;
  /** Fires once when the sixth digit lands, however it got there. */
  onComplete: (value: string) => void;
  invalid?: boolean;
  busy?: boolean;
  errorId?: string;
  autoFocus?: boolean;
}

/**
 * One real input drawn as six boxes. Separate boxes break phone autofill, pasting and
 * screen readers; a single field gets all three from the browser.
 */
export const OtpInput: React.FC<OtpInputProps> = ({ value, onValue, onComplete, invalid, busy, errorId, autoFocus }) => {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const active = Math.min(value.length, 5);
  return (
    <div className={`auth-otp ${invalid ? 'invalid' : ''} ${busy ? 'busy' : ''}`}>
      <label htmlFor={id} className="sr-only">6-digit code</label>
      <div className="auth-otp-boxes" aria-hidden="true">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <span key={i} className={`auth-otp-box ${value[i] ? 'filled' : ''} ${focused && i === active ? 'active' : ''}`}>{value[i] ?? ''}</span>
        ))}
      </div>
      <input
        id={id}
        ref={ref}
        className="auth-otp-input"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        autoFocus={autoFocus}
        value={value}
        readOnly={busy}
        aria-invalid={invalid || undefined}
        aria-describedby={errorId}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onSelect={() => ref.current?.setSelectionRange(value.length, value.length)}
        onChange={(e) => {
          const next = e.target.value.replace(/\D/g, '').slice(0, 6);
          if (next === value) return;
          onValue(next);
          if (next.length === 6) onComplete(next);
        }}
      />
    </div>
  );
};
