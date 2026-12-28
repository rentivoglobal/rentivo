import { useCallback, useEffect, useState } from 'react';
import type { User } from '../types';
import { listerOnboardingService } from '../services/listerOnboardingService';

const AUTH_PATHS = ['/login', '/signup', '/verify', '/forgot-password', '/reset-password', '/auth'];

/** Only ever send people to a page on this site, and never back into the auth screens. */
export function safeNextPath(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith('/')) return null;
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    if (AUTH_PATHS.some((p) => url.pathname === p || url.pathname.startsWith(`${p}/`))) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}

export function destinationFor(user: User | null | undefined, options: { next?: string | null; isNew?: boolean } = {}): string {
  const next = safeNextPath(options.next);
  if (next) return next;
  if (user?.role === 'admin') return '/admin';
  if (user?.role === 'landlord' || user?.role === 'agent') {
    return listerOnboardingService.getOnboarding(user.id)?.completed ? '/lister' : '/onboarding/lister';
  }
  return options.isNew ? '/onboarding/renter' : '/account/search';
}

export function withNext(path: string, next: string | null | undefined): string {
  const safe = safeNextPath(next);
  if (!safe) return path;
  return `${path}${path.includes('?') ? '&' : '?'}next=${encodeURIComponent(safe)}`;
}

export const isValidEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

const DOMAIN_FIXES: Record<string, string> = {
  'gmail.con': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.cm': 'gmail.com', 'gmail.om': 'gmail.com',
  'gmail.comm': 'gmail.com', 'gmail.ng': 'gmail.com', 'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com',
  'gamil.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmaill.com': 'gmail.com',
  'gmsil.com': 'gmail.com', 'yahoo.con': 'yahoo.com', 'yahoo.co': 'yahoo.com', 'yaho.com': 'yahoo.com',
  'yahooo.com': 'yahoo.com', 'yhoo.com': 'yahoo.com', 'hotmail.con': 'hotmail.com', 'hotmial.com': 'hotmail.com',
  'hotmai.com': 'hotmail.com', 'outlook.con': 'outlook.com', 'outlok.com': 'outlook.com', 'icloud.con': 'icloud.com',
  'iclod.com': 'icloud.com'
};

/** A mistyped address means the code never arrives, so offer the likely spelling. */
export function suggestEmail(value: string): string | null {
  const [name, domain] = value.trim().toLowerCase().split('@');
  const fix = domain ? DOMAIN_FIXES[domain] : undefined;
  return name && fix ? `${name}@${fix}` : null;
}

export const MIN_PASSWORD = 8;

export function passwordProblem(password: string): string | null {
  if (!password) return 'Enter a password.';
  if (password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (!password.trim()) return 'Your password cannot be only spaces.';
  // The server ignores everything after 72 bytes, so a longer password would mislead.
  if (new TextEncoder().encode(password).length > 72) return 'Use 72 characters or fewer.';
  return null;
}

/* ---- Small bits of state that must survive a refresh or a trip to the inbox ---- */

function readSession(key: string): string | null {
  try { return window.sessionStorage.getItem(key); } catch { return null; }
}
function writeSession(key: string, value: string | null): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch { /* Private browsing: the flow still works, it just forgets on refresh. */ }
}

export interface SignupDraft {
  fullName: string;
  phone: string;
  email: string;
  agencyName: string;
  role: 'renter' | 'lister';
}
const DRAFT_KEY = 'rentivo:signup-draft';

/** The password is deliberately never stored. */
export const signupDraft = {
  load(): SignupDraft | null {
    try { return JSON.parse(readSession(DRAFT_KEY) || 'null') as SignupDraft | null; } catch { return null; }
  },
  save(draft: SignupDraft) { writeSession(DRAFT_KEY, JSON.stringify(draft)); },
  clear() { writeSession(DRAFT_KEY, null); }
};

const cooldownKey = (kind: string, email: string) => `rentivo:wait:${kind}:${email.trim().toLowerCase()}`;

export function startCooldown(kind: string, email: string, seconds: number): void {
  writeSession(cooldownKey(kind, email), String(Date.now() + seconds * 1000));
}
function cooldownLeft(kind: string, email: string): number {
  const until = Number(readSession(cooldownKey(kind, email))) || 0;
  return Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

/** Seconds left before another email may be requested. Clock-based, so it survives refreshes and sleeping phones. */
export function useCooldown(kind: string, email: string): [number, (seconds: number) => void] {
  const [left, setLeft] = useState(() => cooldownLeft(kind, email));
  useEffect(() => {
    const tick = () => setLeft(cooldownLeft(kind, email));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [kind, email]);
  const start = useCallback((seconds: number) => {
    startCooldown(kind, email, seconds);
    setLeft(seconds);
  }, [kind, email]);
  return [left, start];
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine !== false);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine !== false);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export const formatWait = (seconds: number) =>
  seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : `${seconds}s`;
