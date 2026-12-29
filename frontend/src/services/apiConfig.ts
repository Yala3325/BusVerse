const rawBase =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) || (import.meta.env.DEV ? 'http://localhost:8000' : '');

export const API_BASE_URL = rawBase.replace(/\/$/, '');
