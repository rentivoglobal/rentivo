export const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'info@rentivos.com.ng';
// The address the person is on. A build setting once put localhost into live invitation and visit links.
export const APP_URL = typeof window !== 'undefined' ? window.location.origin : 'https://www.rentivos.com.ng';

export const isLiveBackend = Boolean(
  import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY
);

export const isDemoSimulator =
  import.meta.env.VITE_DEMO_SIMULATOR === 'true' ||
  (Boolean(import.meta.env.DEV) && import.meta.env.VITE_DEMO_SIMULATOR !== 'false');

export const imagekitPublicKey = import.meta.env.VITE_IMAGEKIT_PUBLIC_KEY || '';
export const imagekitUrlEndpoint = import.meta.env.VITE_IMAGEKIT_URL_ENDPOINT || '';
