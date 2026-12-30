import { firebaseAuth } from './firebase.ts';

// Optional external backend origin for static hosting (e.g. Netlify frontend + Cloud Run API).
// Defaults to same-origin relative `/api/v1` when frontend and Express server are hosted together.
const API_ORIGIN = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';
const API_BASE = `${API_ORIGIN}/api/v1`;

// Keep non-Firebase opaque session tokens strictly in JS memory (never localStorage)
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null) {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export class ApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function resolveAuthHeader(): Promise<string | null> {
  if (memorySessionToken) {
    return `Bearer ${memorySessionToken}`;
  }
  const fbUser = firebaseAuth.currentUser;
  if (fbUser) {
    try {
      const idToken = await fbUser.getIdToken();
      return `Bearer ${idToken}`;
    } catch {
      return null;
    }
  }
  return null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'LifeHub');

  const authHeader = await resolveAuthHeader();
  if (authHeader && !headers.has('Authorization')) {
    headers.set('Authorization', authHeader);
  }

  const isFormData = options.body instanceof FormData;
  if (!isFormData && typeof options.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || (payload && payload.success === false)) {
    const message = payload?.error?.message || `Request failed (${res.status})`;
    const code = payload?.error?.code || 'ERROR';
    throw new ApiError(message, res.status, code);
  }

  return (payload?.data ?? payload) as T;
}

export async function apiDownloadBlob(path: string, fallbackName: string) {
  const headers = new Headers();
  headers.set('X-Requested-With', 'LifeHub');
  const authHeader = await resolveAuthHeader();
  if (authHeader) headers.set('Authorization', authHeader);
  const res = await fetch(`${API_BASE}${path}`, { headers, credentials: 'include' });
  if (!res.ok) throw new ApiError('Unable to download file.', res.status);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
