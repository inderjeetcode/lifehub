import serverless from 'serverless-http';
import { createApiApp } from '../../src/server/app.ts';

type ServerlessFn = typeof serverless;
type LambdaHandler = (event: NetlifyEvent, context: NetlifyContext) => Promise<NetlifyResponse>;

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
  headers?: Record<string, string | undefined>;
  [key: string]: unknown;
}

interface NetlifyContext {
  callbackWaitsForEmptyEventLoop?: boolean;
  [key: string]: unknown;
}

interface NetlifyResponse {
  statusCode: number;
  headers?: Record<string, string | number | boolean>;
  multiValueHeaders?: Record<string, Array<string | number | boolean>>;
  body?: string;
  isBase64Encoded?: boolean;
}

let cachedHandler: LambdaHandler | null = null;

function resolveServerlessFactory(): ServerlessFn {
  if (typeof serverless === 'function') {
    return serverless;
  }
  const maybeDefault = (serverless as unknown as { default?: ServerlessFn }).default;
  if (typeof maybeDefault === 'function') {
    return maybeDefault;
  }
  throw new Error('serverless-http factory could not be resolved.');
}

function getOrCreateHandler(): LambdaHandler {
  if (!cachedHandler) {
    const app = createApiApp();
    const factory = resolveServerlessFactory();
    cachedHandler = factory(app, {
      binary: [
        'image/*',
        'application/pdf',
        'application/octet-stream',
        'application/vnd.openxmlformats-officedocument.*',
        'application/msword',
      ],
    }) as unknown as LambdaHandler;
  }
  return cachedHandler;
}

function normalizeApiPath(event: NetlifyEvent): string {
  let rawPath = event.path || '';
  if (!rawPath && event.rawUrl) {
    try {
      rawPath = new URL(event.rawUrl).pathname;
    } catch {
      rawPath = '';
    }
  }
  if (!rawPath) return '/api/v1/health';
  if (rawPath.startsWith('/.netlify/functions/api')) {
    const suffix = rawPath.slice('/.netlify/functions/api'.length);
    if (!suffix || suffix === '/') return '/api/v1/health';
    return suffix.startsWith('/api/') ? suffix : `/api${suffix.startsWith('/') ? '' : '/'}${suffix}`;
  }
  if (rawPath.startsWith('/api/')) return rawPath;
  if (rawPath === '/api') return '/api/v1/health';
  if (rawPath.startsWith('/v1/')) return `/api${rawPath}`;
  return `/api${rawPath.startsWith('/') ? '' : '/'}${rawPath}`;
}

function jsonErrorResponse(statusCode: number, code: string, message: string): NetlifyResponse {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
    body: JSON.stringify({
      success: false,
      error: { code, message },
    }),
  };
}

export const handler = async (
  event: NetlifyEvent,
  context: NetlifyContext = {},
): Promise<NetlifyResponse> => {
  // Prevent open pg.Pool TCP handles from keeping the Lambda event loop alive until timeout (502)
  context.callbackWaitsForEmptyEventLoop = false;

  try {
    const serverlessHandler = getOrCreateHandler();
    const normalizedEvent: NetlifyEvent = {
      ...event,
      httpMethod: event.httpMethod || 'GET',
      path: normalizeApiPath(event),
      headers: event.headers || {},
    };

    const result = await serverlessHandler(normalizedEvent, context);
    if (!result || typeof result.statusCode !== 'number') {
      return jsonErrorResponse(500, 'EMPTY_FUNCTION_RESPONSE', 'API function returned an empty response.');
    }
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const safeMsg = message.replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]').slice(0, 200);
    console.error('Netlify API function error:', safeMsg);
    return jsonErrorResponse(500, 'FUNCTION_ERROR', 'An unexpected server error occurred.');
  }
};
