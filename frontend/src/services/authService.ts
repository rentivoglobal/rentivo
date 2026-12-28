import { User, UserRole } from '../types';
import { supabase } from '../lib/supabase';
import { APP_URL } from '../lib/config';
import { renterProfileService } from './renterProfileService';
import { AuthFailure, AuthFailureCode, AuthFailureError, failure, toAuthFailure, withTimeout } from '../lib/authErrors';
import { forgetStoredSession } from '../lib/authStorage';
import { isValidEmail, passwordProblem } from '../lib/authFlow';

export interface AuthResult {
  success: boolean;
  user?: User;
  /** Plain-language message, for callers that only show one line. */
  error?: string;
  /** Full failure state, for screens that offer a way forward. */
  failure?: AuthFailure;
  needsConfirmation?: boolean;
}

const fail = (value: AuthFailure): AuthResult => ({ success: false, error: value.message, failure: value });
const invalid = (message: string): AuthResult => fail(failure('validation', { message }));
const failWith = (code: AuthFailureCode): AuthResult => fail(failure(code));

/** Runs an auth step so that every way it can break ends as an explained failure. */
async function guarded(work: () => Promise<AuthResult>): Promise<AuthResult> {
  try {
    return await work();
  } catch (err) {
    return fail(toAuthFailure(err));
  }
}

const PASSWORD_RECOVERY_SESSION_KEY = 'rentivo:password-recovery';

export function markPasswordRecoverySession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(PASSWORD_RECOVERY_SESSION_KEY, 'true');
  } catch (error) {
    console.warn('Could not persist password recovery state:', error);
  }
}

export function clearPasswordRecoverySession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(PASSWORD_RECOVERY_SESSION_KEY);
  } catch (error) {
    console.warn('Could not clear password recovery state:', error);
  }
}

// A key works once. React may run an effect twice, so the second run shares the first answer.
const redeemed = new Map<string, Promise<{ error: unknown }>>();
function redeemLinkKey(key: string, type: 'recovery' | 'invite'): Promise<{ error: unknown }> {
  const known = redeemed.get(key);
  if (known) return known;
  const attempt = supabase!.auth.verifyOtp({ token_hash: key, type }).then(({ error }) => {
    if (error) redeemed.delete(key);
    return { error };
  });
  redeemed.set(key, attempt);
  return attempt;
}

function isPasswordRecoveryRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  const url = new URL(window.location.href);
  const hashParams = new URLSearchParams(url.hash.slice(1));
  const isResetRoute = url.pathname.replace(/\/+$/, '') === '/reset-password';
  return url.searchParams.get('type') === 'recovery'
    || hashParams.get('type') === 'recovery'
    || (isResetRoute && url.searchParams.has('code'));
}

function mapProfile(row: {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  agency_name?: string | null;
  created_at?: string;
}): User {
  return {
    id: row.id,
    name: row.full_name,
    email: row.email,
    phone: row.phone,
    role: row.role,
    agencyName: row.agency_name || undefined,
    favorites: [],
    createdAt: row.created_at
  };
}

let cachedUser: User | null = null;

async function fetchProfile(userId: string): Promise<User | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.from('users').select('*').eq('id', userId).maybeSingle();
  if (error) {
    // A dropped connection is not a sign-out: keep showing the person we already know.
    if (cachedUser?.id === userId) return cachedUser;
    const reason = toAuthFailure(error);
    throw new AuthFailureError(reason.code === 'offline' ? reason : failure('server'));
  }
  if (!data) return null;
  if ((data as { is_active?: boolean }).is_active === false) throw new AuthFailureError(failure('suspended'));
  const profile = mapProfile(data as never);
  cachedUser = profile;
  return profile;
}

async function endLocalSession(): Promise<void> {
  cachedUser = null;
  try {
    const result = await supabase?.auth.signOut({ scope: 'local' });
    if (result?.error) forgetStoredSession();
  } catch {
    forgetStoredSession();
  }
}

/** Shared last step of every sign-in: a session is only useful with a working profile. */
async function completeSignIn(userId: string): Promise<AuthResult> {
  let profile: User | null;
  try {
    profile = await withTimeout(fetchProfile(userId));
  } catch (err) {
    const reason = toAuthFailure(err);
    if (reason.code === 'suspended') await endLocalSession();
    return fail(reason);
  }
  if (!profile) {
    await endLocalSession();
    return failWith('profile_missing');
  }
  if (profile.role === 'tenant' || profile.role === 'business_renter') {
    void renterProfileService.syncGuestProfile(profile.id);
  }
  return { success: true, user: profile };
}

export const authService = {
  getCurrentUser(): User | null {
    return cachedUser;
  },

  async getSessionUser(): Promise<User | null> {
    if (!supabase) return null;
    const { data } = await supabase.auth.getSession();
    if (!data.session?.user) {
      cachedUser = null;
      return null;
    }
    return fetchProfile(data.session.user.id);
  },

  isLister(user?: User | null): boolean {
    const u = user ?? this.getCurrentUser();
    return u ? u.role === 'landlord' || u.role === 'agent' : false;
  },

  isAdmin(user?: User | null): boolean {
    const u = user ?? this.getCurrentUser();
    return u ? u.role === 'admin' : false;
  },

  async login(email: string, password: string): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return invalid('Enter your email address.');
    if (!password) return invalid('Enter your password.');

    const client = supabase;
    if (!client) return failWith('not_configured');
    return guarded(async () => {
      const { data, error } = await withTimeout(client.auth.signInWithPassword({ email: cleanEmail, password }));
      if (error || !data.user) return fail(toAuthFailure(error));
      return completeSignIn(data.user.id);
    });
  },

  async signup(input: {
    fullName: string;
    email: string;
    phone: string;
    role: UserRole;
    agencyName?: string;
    password?: string;
  }): Promise<AuthResult> {
    // Whitelist allowed public signup roles (strictly prevent admin role escalation)
    const ALLOWED_SIGNUP_ROLES: UserRole[] = ['tenant', 'landlord', 'agent', 'business_renter'];
    const role: UserRole = ALLOWED_SIGNUP_ROLES.includes(input.role) ? input.role : 'tenant';
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanName = input.fullName.trim();
    const cleanPhone = input.phone.trim();

    if (!isValidEmail(cleanEmail)) return invalid('Enter a valid email address.');
    const badPassword = passwordProblem(input.password || '');
    if (badPassword) return invalid(badPassword);

    const client = supabase;
    if (!client) return failWith('not_configured');
    return guarded(async () => {
      const { data, error } = await withTimeout(
        client.auth.signUp({
          email: cleanEmail,
          password: input.password || '',
          options: {
            emailRedirectTo: `${APP_URL}/auth/callback`,
            data: { full_name: cleanName, phone: cleanPhone, role, agency_name: input.agencyName?.trim() || '' }
          }
        }),
        25000,
        'Your account may already have been created. Try signing in before you sign up again.'
      );
      if (error) return fail(toAuthFailure(error));
      if (data.session?.user) return completeSignIn(data.session.user.id);
      if (data.user) {
        // With confirmation on, Supabase hides existing accounts: it returns a user with no
        // identities and sends no email, so waiting for a code would leave the person stuck.
        if (data.user.identities?.length === 0) return failWith('account_exists');
        return { success: true, needsConfirmation: true };
      }
      return failWith('unknown');
    });
  },

  /** Confirms a 6-digit code from a sign-up or sign-in email. */
  async verifyCode(email: string, token: string): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    const code = token.replace(/\D/g, '');
    if (code.length !== 6) return invalid('Enter all 6 digits of your code.');
    const client = supabase;
    if (!client) return failWith('not_configured');
    return guarded(async () => {
      // 'email' covers both sign-up and sign-in codes. Trying several types would spend
      // two of the person's limited attempts on every mistake.
      const { data, error } = await withTimeout(
        client.auth.verifyOtp({ email: cleanEmail, token: code, type: 'email' })
      );
      if (error || !data.user) return fail(toAuthFailure(error));
      return completeSignIn(data.user.id);
    });
  },

  async sendCode(email: string, type: 'signup' | 'login'): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) return invalid('Enter a valid email address.');
    const client = supabase;
    if (!client) return failWith('not_configured');
    return guarded(async () => {
      const emailRedirectTo = `${APP_URL}/auth/callback`;
      const { error } = await withTimeout(
        type === 'signup'
          ? client.auth.resend({ type: 'signup', email: cleanEmail, options: { emailRedirectTo } })
          : client.auth.signInWithOtp({ email: cleanEmail, options: { emailRedirectTo, shouldCreateUser: false } })
      );
      // Do not reveal which addresses have accounts; the code screen explains both cases.
      if (error && (error.code === 'otp_disabled' || error.code === 'user_not_found')) return { success: true };
      return error ? fail(toAuthFailure(error)) : { success: true };
    });
  },

  async requestPasswordReset(email: string): Promise<AuthResult> {
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) return invalid('Enter a valid email address.');
    const client = supabase;
    if (!client) return failWith('not_configured');
    clearPasswordRecoverySession();
    return guarded(async () => {
      const { error } = await withTimeout(
        client.auth.resetPasswordForEmail(cleanEmail, { redirectTo: `${APP_URL}/reset-password` })
      );
      return error ? fail(toAuthFailure(error)) : { success: true };
    });
  },

  /** Waits for the email link in the address bar to be processed and reports why it failed. */
  async finishLink(openedAt = window.location.href): Promise<AuthFailure | null> {
    if (!supabase) return null;
    try {
      // Our emails carry a key instead of a code tied to one browser, so the link also works
      // when it opens inside Gmail or on another phone.
      const params = new URL(openedAt).searchParams;
      const key = params.get('token_hash');
      const type = params.get('type');
      if (key && (type === 'recovery' || type === 'invite')) {
        const { error: refused } = await withTimeout(redeemLinkKey(key, type));
        if (refused) {
          const reason = toAuthFailure(refused);
          return ['offline', 'timeout', 'server', 'rate_limited'].includes(reason.code) ? reason : failure('link_invalid');
        }
        markPasswordRecoverySession();
        return null;
      }
      const { error } = await withTimeout(supabase.auth.initialize());
      return error ? toAuthFailure(error) : null;
    } catch (err) {
      return toAuthFailure(err);
    }
  },

  async hasActiveRecoverySession(): Promise<boolean> {
    if (!supabase) return false;
    if (typeof window === 'undefined') return false;
    const recoveryRedirect = isPasswordRecoveryRedirect();
    const { data, error } = await withTimeout(supabase.auth.getSession());
    if (error) throw error;
    if (recoveryRedirect && data.session?.user) markPasswordRecoverySession();
    let hasRecoveryMarker = false;
    try {
      hasRecoveryMarker = window.sessionStorage.getItem(PASSWORD_RECOVERY_SESSION_KEY) === 'true';
    } catch (err) {
      console.warn('Could not read password recovery state:', err);
    }
    return hasRecoveryMarker && Boolean(data.session?.user);
  },

  async updatePassword(password: string): Promise<AuthResult> {
    const problem = passwordProblem(password);
    if (problem) return invalid(problem);
    const client = supabase;
    if (!client) return failWith('not_configured');
    return guarded(async () => {
      const { error } = await withTimeout(client.auth.updateUser({ password }));
      if (error) return fail(toAuthFailure(error));
      clearPasswordRecoverySession();
      // Someone who knew the old password should not stay signed in elsewhere.
      await client.auth.signOut({ scope: 'others' }).catch(() => undefined);
      return { success: true };
    });
  },

  // The sign-in email is owned by Supabase Auth, so it is not editable through the profile.
  async updateProfile(name: string, phone: string, extras?: { preferredArea?: string; emailAlerts?: boolean }): Promise<User | null> {
    if (!supabase) return null;
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return null;
    const { error } = await supabase
      .from('users')
      .update({
        full_name: name,
        phone,
        preferred_area: extras?.preferredArea,
        email_alerts: extras?.emailAlerts,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);
    if (error) throw error;
    return fetchProfile(userId);
  },

  async logout(): Promise<void> {
    cachedUser = null;
    clearPasswordRecoverySession();
    if (supabase) await endLocalSession();
  }
};
