import { User, UserRole } from '../types';
import { isLiveBackend } from '../lib/config';
import { supabase } from '../lib/supabase';
import { APP_URL } from '../lib/config';
import { localStore, roleFromSignup } from './localStore';
import { renterProfileService } from './renterProfileService';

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
  if (error || !data) return null;
  const profile = mapProfile(data as never);
  cachedUser = profile;
  return profile;
}

export const authService = {
  getCurrentUser(): User | null {
    if (!isLiveBackend) return localStore.getSession();
    return cachedUser;
  },

  async getSessionUser(): Promise<User | null> {
    if (!isLiveBackend) return localStore.getSession();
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

  async login(email: string, password: string): Promise<{ success: boolean; user?: User; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      return { success: false, error: 'Please enter your registered email address.' };
    }
    if (!password) {
      return { success: false, error: 'Please enter your password.' };
    }

    if (!isLiveBackend) {
      const users = localStore.getUsers();
      const matched = Object.values(users).find((u) => u.email.toLowerCase() === cleanEmail);
      if (!matched) {
        return { success: false, error: 'Invalid email or password.' };
      }
      localStore.setSession(matched);
      return { success: true, user: matched };
    }
    if (!supabase) return { success: false, error: 'Authentication is not configured.' };
    const { data, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
    if (error || !data.user) return { success: false, error: error?.message || 'Failed to sign in.' };
    const profile = await fetchProfile(data.user.id);
    if (profile && (profile.role === 'tenant' || profile.role === 'business_renter')) {
      void renterProfileService.syncGuestProfile(profile.id);
    }
    return { success: true, user: profile || undefined };
  },

  async signup(input: {
    fullName: string;
    email: string;
    phone: string;
    role: UserRole;
    agencyName?: string;
    password?: string;
  }): Promise<{ success: boolean; user?: User; error?: string; needsConfirmation?: boolean }> {
    // Whitelist allowed public signup roles (strictly prevent admin role escalation)
    const ALLOWED_SIGNUP_ROLES: UserRole[] = ['tenant', 'landlord', 'agent', 'business_renter'];
    const role: UserRole = ALLOWED_SIGNUP_ROLES.includes(input.role) ? roleFromSignup(input.role) : 'tenant';
    const cleanEmail = input.email.trim().toLowerCase();
    const cleanName = input.fullName.trim();
    const cleanPhone = input.phone.trim();

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!input.password || input.password.length < 8) {
      return { success: false, error: 'Password must be at least 8 characters long.' };
    }

    if (!isLiveBackend) {
      const users = localStore.getUsers();
      if (Object.values(users).some((u) => u.email.toLowerCase() === cleanEmail)) {
        return { success: false, error: 'An account with this email already exists. Sign in instead.' };
      }
      const user: User = {
        id: localStore.createId('usr'),
        name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        role,
        agencyName: input.agencyName?.trim(),
        favorites: [],
        createdAt: new Date().toISOString()
      };
      users[user.id] = user;
      localStore.saveUsers(users);
      localStore.setSession(user);
      return { success: true, user };
    }
    if (!supabase) return { success: false, error: 'Authentication is not configured.' };

    const { data: signUpData, error: signUpErr } = await supabase.auth.signUp({
      email: cleanEmail,
      password: input.password || '',
      options: {
        data: {
          full_name: cleanName,
          phone: cleanPhone,
          role,
          agency_name: input.agencyName?.trim() || ''
        }
      }
    });

    if (signUpErr) {
      const msg = signUpErr.message || '';
      if (
        msg.toLowerCase().includes('already registered') ||
        msg.toLowerCase().includes('already exists') ||
        msg.toLowerCase().includes('user already exists') ||
        (signUpErr as any).status === 422
      ) {
        return { success: false, error: 'An account with this email already exists. Please sign in instead.' };
      }

      return { success: false, error: signUpErr.message || 'Failed to create account.' };
    }

    if (signUpData?.user && !signUpData.session) {
      // With confirmation on, Supabase hides existing accounts: it returns a user with no
      // identities and sends no email, so waiting for a code would leave the person stuck.
      if (signUpData.user.identities?.length === 0) {
        return { success: false, error: 'An account with this email already exists. Please sign in instead.' };
      }
      return { success: true, needsConfirmation: true };
    }

    if (signUpData?.session?.user) {
      const profile = await fetchProfile(signUpData.session.user.id);
      if (profile && (profile.role === 'tenant' || profile.role === 'business_renter')) {
        void renterProfileService.syncGuestProfile(profile.id);
      }
      return { success: true, user: profile || undefined };
    }

    return { success: false, error: 'Account creation did not start a session. Please try again.' };
  },

  async verifySignupCode(email: string, token: string): Promise<{ success: boolean; user?: User; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = token.replace(/\D/g, '').trim();

    // 1. Strict 6-digit validation
    if (cleanToken.length !== 6) {
      return { success: false, error: 'Verification code must be exactly 6 digits.' };
    }

    if (!isLiveBackend || !supabase) {
      // In local demo mode, only accept demo code '123456'
      if (cleanToken !== '123456') {
        return { success: false, error: 'Invalid verification code. (Demo code is 123456)' };
      }
      const users = localStore.getUsers();
      const matched = Object.values(users).find(u => u.email.toLowerCase() === cleanEmail);
      const user: User = matched ? {
        id: matched.id,
        name: matched.name,
        email: matched.email,
        phone: matched.phone,
        role: matched.role,
        agencyName: matched.agencyName,
        favorites: matched.favorites || [],
        createdAt: matched.createdAt
      } : {
        id: localStore.createId('usr'),
        name: 'Rentivo Member',
        email: cleanEmail,
        phone: '',
        role: 'tenant',
        favorites: [],
        createdAt: new Date().toISOString()
      };
      localStore.setSession(user);
      return { success: true, user };
    }

    // 2. Real Supabase verification (type: 'signup')
    let { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'signup'
    });

    // If 'signup' fails, fallback try 'email' (some Supabase email configs use 'email' OTP)
    if (error) {
      const retry = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'email'
      });
      if (!retry.error && retry.data?.user) {
        data = retry.data;
        error = null;
      }
    }

    if (error || !data?.user) {
      return {
        success: false,
        error: error?.message || 'Invalid or expired verification code. Please check your email or request a new code.'
      };
    }

    const profile = await fetchProfile(data.user.id);
    if (profile && (profile.role === 'tenant' || profile.role === 'business_renter')) {
      void renterProfileService.syncGuestProfile(profile.id);
    }

    return { success: true, user: profile || undefined };
  },

  async verifyLoginCode(email: string, token: string): Promise<{ success: boolean; user?: User; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    const cleanToken = token.replace(/\D/g, '').trim();

    // 1. Strict 6-digit validation
    if (cleanToken.length !== 6) {
      return { success: false, error: 'Login code must be exactly 6 digits.' };
    }

    if (!isLiveBackend || !supabase) {
      // In local demo mode, only accept demo code '123456'
      if (cleanToken !== '123456') {
        return { success: false, error: 'Invalid login code. (Demo code is 123456)' };
      }
      const users = localStore.getUsers();
      const matched = Object.values(users).find(u => u.email.toLowerCase() === cleanEmail);
      const user: User = matched ? {
        id: matched.id,
        name: matched.name,
        email: matched.email,
        phone: matched.phone,
        role: matched.role,
        agencyName: matched.agencyName,
        favorites: matched.favorites || [],
        createdAt: matched.createdAt
      } : {
        id: localStore.createId('usr'),
        name: 'Rentivo Member',
        email: cleanEmail,
        phone: '',
        role: 'tenant',
        favorites: [],
        createdAt: new Date().toISOString()
      };
      localStore.setSession(user);
      return { success: true, user };
    }

    // 2. Real Supabase verification (type: 'email')
    let { data, error } = await supabase.auth.verifyOtp({
      email: cleanEmail,
      token: cleanToken,
      type: 'email'
    });

    // Fallback try type: 'magiclink'
    if (error) {
      const retry = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'magiclink'
      });
      if (!retry.error && retry.data?.user) {
        data = retry.data;
        error = null;
      }
    }

    if (error || !data?.user) {
      return {
        success: false,
        error: error?.message || 'Invalid or expired login code. Please request a new code.'
      };
    }

    const profile = await fetchProfile(data.user.id);
    if (profile && (profile.role === 'tenant' || profile.role === 'business_renter')) {
      void renterProfileService.syncGuestProfile(profile.id);
    }

    return { success: true, user: profile || undefined };
  },

  async sendLoginCode(email: string): Promise<{ success: boolean; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!isLiveBackend || !supabase) {
      return { success: true };
    }
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        emailRedirectTo: `${APP_URL}/auth/callback`,
        shouldCreateUser: false
      }
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async resendVerificationCode(email: string, type: 'signup' | 'login'): Promise<{ success: boolean; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!isLiveBackend || !supabase) {
      return { success: true };
    }
    if (type === 'signup') {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: cleanEmail
      });
      if (error) return { success: false, error: error.message };
      return { success: true };
    } else {
      const { error } = await supabase.auth.signInWithOtp({
        email: cleanEmail,
        options: {
          emailRedirectTo: `${APP_URL}/auth/callback`,
          shouldCreateUser: false
        }
      });
      if (error) return { success: false, error: error.message };
      return { success: true };
    }
  },

  async sendMagicLink(email: string): Promise<{ success: boolean; error?: string }> {
    if (!isLiveBackend || !supabase) {
      return { success: false, error: 'Magic links require Supabase Auth. Use email and password locally.' };
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        emailRedirectTo: `${APP_URL}/auth/callback`,
        shouldCreateUser: false
      }
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async requestPasswordReset(email: string): Promise<{ success: boolean; error?: string }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return { success: false, error: 'Please enter a valid email address.' };
    }
    if (!isLiveBackend || !supabase) {
      return { success: true };
    }
    clearPasswordRecoverySession();
    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: `${APP_URL}/reset-password`
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  },

  async hasActiveRecoverySession(): Promise<boolean> {
    if (!isLiveBackend || !supabase) {
      return Boolean(localStore.getSession());
    }
    if (typeof window === 'undefined') return false;
    const recoveryRedirect = isPasswordRecoveryRedirect();
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    if (recoveryRedirect && data.session?.user) markPasswordRecoverySession();
    let hasRecoveryMarker = false;
    try {
      hasRecoveryMarker = window.sessionStorage.getItem(PASSWORD_RECOVERY_SESSION_KEY) === 'true';
    } catch (error) {
      console.warn('Could not read password recovery state:', error);
    }
    if (!hasRecoveryMarker) return false;
    return Boolean(data.session?.user);
  },

  async updatePassword(password: string): Promise<{ success: boolean; error?: string }> {
    if (!password || password.length < 8) {
      return { success: false, error: 'New password must be at least 8 characters long.' };
    }

    if (!isLiveBackend || !supabase) {
      const session = localStore.getSession();
      if (!session) return { success: false, error: 'No active reset session. Please request a new reset link.' };
      return { success: true };
    }

    const { error } = await supabase.auth.updateUser({ password });
    if (error) return { success: false, error: error.message || 'Failed to update password. Reset link may have expired.' };
    clearPasswordRecoverySession();
    return { success: true };
  },

  async updateProfile(name: string, phone: string, email: string, extras?: { preferredArea?: string; emailAlerts?: boolean }): Promise<User | null> {
    if (!isLiveBackend) {
      const user = localStore.getSession();
      if (!user) return null;
      const updated = { ...user, name, phone, email };
      localStore.setSession(updated);
      const users = localStore.getUsers();
      if (users[user.id]) {
        users[user.id] = { ...users[user.id], ...updated };
        localStore.saveUsers(users);
      }
      return updated;
    }
    if (!supabase) return null;
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId) return null;
    const { error } = await supabase
      .from('users')
      .update({
        full_name: name,
        phone,
        email,
        preferred_area: extras?.preferredArea,
        email_alerts: extras?.emailAlerts,
        updated_at: new Date().toISOString()
      })
      .eq('id', userId);
    if (error) throw error;
    return fetchProfile(userId);
  },

  async listUsers(): Promise<User[]> {
    if (!isLiveBackend || !supabase) return Object.values(localStore.getUsers());
    const { data, error } = await supabase.from('users').select('*').order('created_at', { ascending: false });
    if (error) {
      console.warn('Failed to list users from Supabase:', error);
      return [];
    }
    return (data || []).map((row) => mapProfile(row as never));
  },

  async logout(): Promise<void> {
    cachedUser = null;
    clearPasswordRecoverySession();
    if (isLiveBackend && supabase) {
      await supabase.auth.signOut();
    }
    localStore.setSession(null);
  },

  async adminLogin(_passcode: string): Promise<boolean> {
    return false;
  },

  switchRole(_role: UserRole): User {
    throw new Error('Role switching is disabled. Sign in with the correct account.');
  }
};
