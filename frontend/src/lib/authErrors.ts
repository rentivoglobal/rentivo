/**
 * One place that turns anything auth can throw at us (Supabase errors, dropped
 * connections, timeouts, broken links) into a failure the screens can explain.
 */
export type AuthFailureCode =
  | 'invalid_credentials'
  | 'email_not_confirmed'
  | 'account_exists'
  | 'weak_password'
  | 'same_password'
  | 'code_invalid'
  | 'link_invalid'
  | 'link_other_device'
  | 'rate_limited'
  | 'offline'
  | 'timeout'
  | 'server'
  | 'signup_disabled'
  | 'email_rejected'
  | 'suspended'
  | 'profile_missing'
  | 'session_expired'
  | 'not_configured'
  | 'validation'
  | 'unknown';

export interface AuthFailure {
  code: AuthFailureCode;
  title: string;
  message: string;
  /** Seconds to wait before trying again, when the server limits attempts. */
  retryAfter?: number;
}

const COPY: Record<AuthFailureCode, [title: string, message: string]> = {
  invalid_credentials: ['Email or password is incorrect', 'Check both and try again, or use an email code instead of your password.'],
  email_not_confirmed: ['Confirm your email first', 'Your account is ready, but we still need the 6-digit code we emailed you.'],
  account_exists: ['You already have an account', 'This email is already registered. Sign in, or reset your password if you have forgotten it.'],
  weak_password: ['Choose a stronger password', 'This password is too easy to guess. Use a longer one that you do not use anywhere else.'],
  same_password: ['That is your current password', 'Choose a password that is different from the one you use now.'],
  code_invalid: ['That code did not work', 'It may be mistyped or expired. Use the code in the newest email we sent you.'],
  link_invalid: ['This link no longer works', 'Links work once and expire after a while. Request a new one to continue.'],
  link_other_device: ['Open the link where you started', 'This link only works in the browser you requested it from. Your email may already be confirmed, so try signing in.'],
  rate_limited: ['Too many attempts', 'For your security, please wait a little before trying again.'],
  offline: ['You appear to be offline', 'We could not reach Rentivo. Check your connection and try again. Nothing you typed was lost.'],
  timeout: ['This is taking too long', 'Your connection may be slow. Please try again.'],
  server: ['Something went wrong on our side', 'Your details are fine. Please try again in a minute.'],
  signup_disabled: ['Sign-up is paused', 'We are not accepting new accounts right now. Please try again later.'],
  email_rejected: ['We cannot send email to that address', 'Check the spelling, or use a different email address.'],
  suspended: ['This account is suspended', 'Please contact Rentivo support to restore access.'],
  profile_missing: ['Your account setup is incomplete', 'You signed in, but we could not find your profile. Please contact Rentivo support.'],
  session_expired: ['You have been signed out', 'Please sign in again to continue.'],
  not_configured: ['Sign-in is unavailable', 'Authentication is not configured on this site.'],
  validation: ['Check your details', 'Some of the details need attention.'],
  unknown: ['We could not complete that', 'Please try again. If it keeps happening, contact Rentivo support.']
};

export function failure(code: AuthFailureCode, overrides: Partial<Omit<AuthFailure, 'code'>> = {}): AuthFailure {
  const [title, message] = COPY[code];
  return { code, title, message, ...overrides };
}

export class AuthFailureError extends Error {
  readonly failure: AuthFailure;
  constructor(value: AuthFailure) {
    super(value.message);
    this.name = 'AuthFailureError';
    this.failure = value;
  }
}

const BY_SUPABASE_CODE: Record<string, AuthFailureCode> = {
  invalid_credentials: 'invalid_credentials',
  email_not_confirmed: 'email_not_confirmed',
  user_already_exists: 'account_exists',
  email_exists: 'account_exists',
  weak_password: 'weak_password',
  same_password: 'same_password',
  otp_expired: 'code_invalid',
  over_request_rate_limit: 'rate_limited',
  over_email_send_rate_limit: 'rate_limited',
  signup_disabled: 'signup_disabled',
  email_provider_disabled: 'signup_disabled',
  email_address_invalid: 'email_rejected',
  email_address_not_authorized: 'email_rejected',
  user_banned: 'suspended',
  session_not_found: 'session_expired',
  session_expired: 'session_expired',
  refresh_token_not_found: 'session_expired',
  refresh_token_already_used: 'session_expired',
  bad_code_verifier: 'link_other_device',
  pkce_code_verifier_not_found: 'link_other_device',
  flow_state_not_found: 'link_invalid',
  flow_state_expired: 'link_invalid',
  request_timeout: 'timeout',
  unexpected_failure: 'server'
};

export function toAuthFailure(error: unknown): AuthFailure {
  if (error instanceof AuthFailureError) return error.failure;
  const e = (error ?? {}) as { name?: string; message?: string; status?: number; code?: string };
  const message = e.message || '';
  const text = `${e.name || ''} ${message}`.toLowerCase();

  const known = e.code ? BY_SUPABASE_CODE[e.code] : undefined;
  if (known === 'rate_limited' || (!known && e.status === 429)) {
    // Supabase says "...you can only request this after 43 seconds".
    const seconds = Number(/after (\d+) second/i.exec(message)?.[1]) || 60;
    return failure('rate_limited', { retryAfter: seconds });
  }
  if (known) return failure(known);

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return failure('offline');
  if (/failed to fetch|networkerror|load failed|network request failed/.test(text)) return failure('offline');
  if (/code verifier|codeverifier/.test(text)) return failure('link_other_device');
  if (/invalid login credentials/.test(text)) return failure('invalid_credentials');
  if (/email not confirmed/.test(text)) return failure('email_not_confirmed');
  if (/already (registered|exists)/.test(text)) return failure('account_exists');
  if (/session (missing|expired|not found)|sessionmissing/.test(text)) return failure('session_expired');
  if (/expired|invalid.*(token|otp|code)/.test(text)) return failure('code_invalid');
  if (e.status && e.status >= 500) return failure('server');
  return failure('unknown');
}

/** Slow mobile networks can leave a request hanging forever; give people a way out. */
export function withTimeout<T>(work: PromiseLike<T>, ms = 20000, message?: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new AuthFailureError(failure('timeout', message ? { message } : {}))),
      ms
    );
    Promise.resolve(work).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err) => { clearTimeout(timer); reject(err); }
    );
  });
}

/** Failures that Supabase reports in the address of a confirmation, sign-in or reset link. */
export function failureFromUrl(href: string): AuthFailure | null {
  const url = new URL(href);
  const hash = new URLSearchParams(url.hash.replace(/^#/, ''));
  const get = (key: string) => url.searchParams.get(key) || hash.get(key);
  if (!get('error') && !get('error_code')) return null;
  const code = get('error_code') || '';
  if (code === 'otp_expired' || get('error') === 'access_denied') return failure('link_invalid');
  return toAuthFailure({ code, message: get('error_description') || '' });
}
