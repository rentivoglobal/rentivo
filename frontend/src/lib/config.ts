export const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'info@rentivos.com.ng';
export const APP_URL = (import.meta.env.VITE_APP_URL || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173')).replace(/\/+$/, '');

export const isLiveBackend = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);

export const isDemoSimulator =
  import.meta.env.VITE_DEMO_SIMULATOR === 'true' ||
  (Boolean(import.meta.env.DEV) && import.meta.env.VITE_DEMO_SIMULATOR !== 'false');

export const imagekitPublicKey = import.meta.env.VITE_IMAGEKIT_PUBLIC_KEY || '';
export const imagekitUrlEndpoint = import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT || '';
