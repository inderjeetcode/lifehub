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
  const fbUser = firebaseAuth?.currentUser ?? null;
  if (fbUser) {
    try {
      const idToken = await fbUser.getIdToken();
      return idToken ? `Bearer ${idToken}` : null;
    } catch {
      return null;
    }
  }
  return null;
}

export interface ApiRequestOptions extends RequestInit {
  bearerToken?: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { bearerToken, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);
  headers.set('X-Requested-With', 'LifeHub');

  if (!headers.has('Authorization')) {
    if (bearerToken) {
      headers.set('Authorization', `Bearer ${bearerToken}`);
    } else {
      const authHeader = await resolveAuthHeader();
      if (authHeader) {
        headers.set('Authorization', authHeader);
      }
    }
  }

  const isFormData = fetchOptions.body instanceof FormData;
  if (!isFormData && typeof fetchOptions.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...fetchOptions,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const payload = isJson ? await res.json().catch(() => null) : null;

  if (!res.ok || (payload && payload.success === false)) {
    const message = payload?.error?.message || `Request failed (${res.status})`;
    const code = payload?.error?.code || 'ERROR';
    throw new ApiError(message, res.status, code);
  }

  if (payload === null || payload === undefined) {
    throw new ApiError(
      'Unable to reach the Life Hub API (received an empty or non-JSON response).',
      res.status || 502,
      'INVALID_RESPONSE',
    );
  }

  const unwrapped = Object.prototype.hasOwnProperty.call(payload, 'data') ? payload.data : payload;
  if (unwrapped === null || unwrapped === undefined) {
    throw new ApiError('Server returned an unexpected empty payload.', res.status || 502, 'INVALID_RESPONSE');
  }

  return unwrapped as T;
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

