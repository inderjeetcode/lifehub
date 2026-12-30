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

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text().catch(() => '');
  const trimmed = rawText.trim();
  const looksLikeHtml =
    contentType.includes('text/html') ||
    trimmed.toLowerCase().startsWith('<!doctype') ||
    trimmed.toLowerCase().startsWith('<html');

  let payload: Record<string, unknown> | null = null;
  if (trimmed && !looksLikeHtml) {
    try {
      payload = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      payload = null;
    }
  }

  const errorObj = payload?.error as { message?: string; code?: string } | undefined;

  if (!res.ok || (payload && payload.success === false)) {
    const fallbackMessage = looksLikeHtml
      ? `API endpoint returned HTML instead of JSON (HTTP ${res.status}). Verify your backend deployment or VITE_API_BASE_URL.`
      : res.status === 502 || res.status === 504
        ? `Life Hub API gateway error (HTTP ${res.status}). Check Netlify Function logs and DATABASE_URL configuration.`
        : `Request failed (HTTP ${res.status})`;
    const message = errorObj?.message || fallbackMessage;
    const code = errorObj?.code || (looksLikeHtml ? 'HTML_RESPONSE' : res.status === 502 || res.status === 504 ? 'BAD_GATEWAY' : 'ERROR');
    throw new ApiError(message, res.status, code);
  }

  if (looksLikeHtml) {
    throw new ApiError(
      'Unable to reach the Life Hub API: received an HTML page instead of JSON. Ensure Netlify Functions are deployed or set VITE_API_BASE_URL.',
      res.status || 502,
      'HTML_RESPONSE',
    );
  }

  if (!trimmed) {
    throw new ApiError(
      'Unable to reach the Life Hub API: received an empty response.',
      res.status || 502,
      'EMPTY_RESPONSE',
    );
  }

  if (payload === null) {
    throw new ApiError(
      'Unable to reach the Life Hub API: received invalid JSON.',
      res.status || 502,
      'INVALID_JSON',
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

