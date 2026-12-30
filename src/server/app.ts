import express, { type Request, type Response, type NextFunction } from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.ts';
import dashboardRoutes from './routes/dashboard.ts';
import productivityRoutes from './routes/productivity.ts';
import financeRoutes from './routes/finance.ts';
import healthStudyRoutes from './routes/health-study.ts';
import { checkDatabaseHealth, isDatabaseError, isDatabaseUnconfiguredError } from '../db/index.ts';
import { verifySameOriginForCookieMutation } from '../lib/security.ts';

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  const envCandidates = [
    process.env['APP_URL'],
    process.env['URL'],
    process.env['DEPLOY_PRIME_URL'],
    ...(process.env['CORS_ALLOWED_ORIGINS'] || '').split(','),
  ];
  for (const raw of envCandidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      origins.add(new URL(trimmed).origin);
    } catch {
      // ignore invalid origin strings
    }
  }
  return origins;
}

function isOriginAllowed(origin: string | undefined, allowedOrigins: Set<string>): boolean {
  if (!origin) return false;
  if (allowedOrigins.has(origin)) return true;
  try {
    const host = new URL(origin).hostname.toLowerCase();
    // Allow Netlify deploy previews & production subdomains for this app + local dev
    if (host === 'localhost' || host === '127.0.0.1') return true;
    if (host.endsWith('.netlify.app')) return true;
  } catch {
    return false;
  }
  return false;
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Security headers (no X-Frame-Options so AI Studio iframe preview works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // CORS + guaranteed JSON Content-Type for API routes
  const allowedOrigins = getAllowedOrigins();
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin;
    if (origin && isOriginAllowed(origin, allowedOrigins)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    }

    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }

    // Default JSON content-type; export/download routes override this header explicitly
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  // CSRF check for cookie-authenticated mutations
  app.use('/api/v1', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const publicPaths = [
        '/auth/login',
        '/auth/register',
        '/auth/forgot-password',
        '/auth/reset-password',
        '/auth/verify-email',
        '/auth/demo',
      ];
      if (!publicPaths.includes(req.path) && !verifySameOriginForCookieMutation(req)) {
        res.status(403).json({
          success: false,
          error: { code: 'CSRF_REJECTED', message: 'Invalid request origin.' },
        });
        return;
      }
    }
    next();
  });

  // Lightweight API liveness endpoint (always valid JSON)
  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({
      success: true,
      data: {
        status: 'ok',
        runtime: process.env['NETLIFY'] || process.env['AWS_LAMBDA_FUNCTION_NAME'] ? 'netlify_function' : 'node_server',
        timestamp: new Date().toISOString(),
      },
    });
  });

  // Safe database health-check endpoint (never exposes connection strings, credentials, or user data)
  app.get('/api/v1/health/db', async (_req, res) => {
    const status = await checkDatabaseHealth();
    res.status(status.connected ? 200 : 503).json({
      success: status.connected,
      data: status,
    });
  });

  // API v1 routers
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1', dashboardRoutes);
  app.use('/api/v1', productivityRoutes);
  app.use('/api/v1/finance', financeRoutes);
  app.use('/api/v1', healthStudyRoutes);

  // Unknown API endpoint handler (always JSON, never HTML)
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
    });
  });

  // Multer & uncaught API error handler (always JSON, never leaks secrets)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', (err?.message || String(err)).replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]'));
    if (res.headersSent) return;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (isDatabaseError(err)) {
      const isUnconfigured = isDatabaseUnconfiguredError(err);
      res.status(503).json({
        success: false,
        error: {
          code: isUnconfigured ? 'DATABASE_NOT_CONFIGURED' : 'DATABASE_UNAVAILABLE',
          message: isUnconfigured
            ? 'Database is not configured. Set a valid Neon PostgreSQL DATABASE_URL in server environment variables.'
            : 'Database connection timed out. Please verify your database settings and try again.',
        },
      });
      return;
    }
    if (err.message?.includes('Unsupported file type') || err.message?.includes('File too large')) {
      res.status(422).json({ success: false, error: { code: 'UPLOAD_ERROR', message: err.message } });
      return;
    }
    res.status(500).json({
      success: false,
      error: { code: 'SERVER_ERROR', message: 'An unexpected server error occurred.' },
    });
  });

  return app;
}
