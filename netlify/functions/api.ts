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

type LambdaHandler = (event: NetlifyEvent, context: NetlifyContext) => Promise<NetlifyResponse>;
type ServerlessFactory = (
  app: unknown,
  options?: { binary?: string[] },
) => LambdaHandler;

let cachedHandler: LambdaHandler | null = null;
let initPromise: Promise<LambdaHandler> | null = null;

function redactSensitiveText(input: string): string {
  return input
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]')
    .replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 240);
}

function resolveServerlessFactory(mod: unknown): ServerlessFactory {
  if (typeof mod === 'function') {
    return mod as ServerlessFactory;
  }
  const obj = mod as { default?: unknown; serverless?: unknown } | null;
  if (typeof obj?.default === 'function') {
    return obj.default as ServerlessFactory;
  }
  if (typeof obj?.serverless === 'function') {
    return obj.serverless as ServerlessFactory;
  }
  throw new Error('serverless-http factory could not be resolved.');
}

async function initializeHandler(): Promise<LambdaHandler> {
  const [serverlessMod, appMod] = await Promise.all([
    import('serverless-http'),
    import('../../src/server/app.ts'),
  ]);

  const factory = resolveServerlessFactory(serverlessMod);
  if (typeof appMod.createApiApp !== 'function') {
    throw new Error('createApiApp export could not be resolved from server app.');
  }

  const app = appMod.createApiApp();
  return factory(app, {
    binary: [
      'image/*',
      'application/pdf',
      'application/octet-stream',
      'application/vnd.openxmlformats-officedocument.*',
      'application/msword',
    ],
  });
}

async function getOrCreateHandler(): Promise<LambdaHandler> {
  if (cachedHandler) {
    return cachedHandler;
  }
  if (!initPromise) {
    initPromise = initializeHandler()
      .then((built) => {
        cachedHandler = built;
        return built;
      })
      .catch((err) => {
        // Clear failed promise so subsequent invocations can retry cleanly
        initPromise = null;
        throw err;
      });
  }
  return initPromise;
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
  event: NetlifyEvent = {},
  context: NetlifyContext = {},
): Promise<NetlifyResponse> => {
  // Prevent open pg.Pool TCP handles from keeping the Lambda event loop alive until timeout (502)
  context.callbackWaitsForEmptyEventLoop = false;

  let phase: 'INIT' | 'HANDLER' = 'INIT';
  try {
    const serverlessHandler = await getOrCreateHandler();
    phase = 'HANDLER';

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
    const rawMsg = err instanceof Error ? err.message : String(err);
    const errCode = (err as { code?: string })?.code;
    const safeMsg = redactSensitiveText(rawMsg);
    console.error(`Netlify API function error [${phase}]${errCode ? ` (${errCode})` : ''}:`, safeMsg);

    if (phase === 'INIT') {
      return jsonErrorResponse(
        500,
        'FUNCTION_INIT_ERROR',
        'Life Hub API failed to initialize. Check Netlify Function logs for details.',
      );
    }
    return jsonErrorResponse(
      500,
      'FUNCTION_ERROR',
      'An unexpected server error occurred.',
    );
  }
};
