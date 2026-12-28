/**
 * Where the signed-in session is kept. "Keep me signed in" uses localStorage; without it
 * the session lives in this tab only, which matters on shared and cybercafe computers.
 */
const TAB_ONLY_KEY = 'rentivo:tab-only-session';

function attempt<T>(work: () => T, fallback: T): T {
  try { return work(); } catch { return fallback; }
}

export function setKeepSignedIn(keep: boolean): void {
  attempt(() => {
    if (keep) window.sessionStorage.removeItem(TAB_ONLY_KEY);
    else window.sessionStorage.setItem(TAB_ONLY_KEY, 'true');
  }, undefined);
}

export const authStorage = {
  getItem: (key: string): string | null =>
    attempt(() => window.sessionStorage.getItem(key), null) ?? attempt(() => window.localStorage.getItem(key), null),
  setItem(key: string, value: string): void {
    // Email links open in a new tab, so the secret that completes them must be shared.
    const shared = key.endsWith('code-verifier');
    const tabOnly = !shared && attempt(() => window.sessionStorage.getItem(TAB_ONLY_KEY) === 'true', false);
    attempt(() => {
      (tabOnly ? window.sessionStorage : window.localStorage).setItem(key, value);
      (tabOnly ? window.localStorage : window.sessionStorage).removeItem(key);
    }, undefined);
  },
  removeItem(key: string): void {
    attempt(() => window.sessionStorage.removeItem(key), undefined);
    attempt(() => window.localStorage.removeItem(key), undefined);
  }
};

/** Signing out must work even when the server cannot be reached. */
export function forgetStoredSession(): void {
  for (const store of [() => window.localStorage, () => window.sessionStorage]) {
    attempt(() => {
      const s = store();
      Object.keys(s).filter((k) => /^sb-.*-auth-token/.test(k)).forEach((k) => s.removeItem(k));
    }, undefined);
  }
}
