import serverless from 'serverless-http';
import { createApiApp } from '../../src/server/app.ts';

const app = createApiApp();

const serverlessHandler = serverless(app, {
  binary: [
    'image/*',
    'application/pdf',
    'application/octet-stream',
    'application/vnd.openxmlformats-officedocument.*',
    'application/msword',
  ],
});

interface NetlifyEvent {
  path?: string;
  rawUrl?: string;
  httpMethod?: string;
  [key: string]: unknown;
}

function normalizeApiPath(rawPath: string): string {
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

export const handler = async (event: NetlifyEvent, context: Record<string, unknown>) => {
  const normalizedPath = normalizeApiPath(event.path || '');
  const normalizedEvent = {
    ...event,
    path: normalizedPath,
  };

  try {
    return await serverlessHandler(normalizedEvent as never, context as never);
  } catch (err) {
    console.error('Netlify API function error:', (err as Error)?.message || err);
    return {
      statusCode: 500,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify({
        success: false,
        error: {
          code: 'FUNCTION_ERROR',
          message: 'An unexpected server error occurred.',
        },
      }),
    };
  }
};
