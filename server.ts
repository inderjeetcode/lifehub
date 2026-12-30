import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import authRoutes from './src/server/routes/auth.ts';
import dashboardRoutes from './src/server/routes/dashboard.ts';
import productivityRoutes from './src/server/routes/productivity.ts';
import financeRoutes from './src/server/routes/finance.ts';
import healthStudyRoutes from './src/server/routes/health-study.ts';
import { checkDatabaseHealth } from './src/db/index.ts';
import { verifySameOriginForCookieMutation } from './src/lib/security.ts';

const PORT = Number(process.env['PORT'] || 3000);
const isProduction = process.env['NODE_ENV'] === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true, limit: '2mb' }));
  app.use(cookieParser());

  // Basic security headers (no X-Frame-Options so AI Studio iframe preview works)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // CSRF check for cookie-authenticated mutations
  app.use('/api/v1', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const publicPaths = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/reset-password', '/auth/verify-email', '/auth/demo'];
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

  // Unknown API endpoint handler
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      error: { code: 'NOT_FOUND', message: 'API endpoint not found.' },
    });
  });

  // Multer & uncaught Express error handler
  app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Unhandled server error:', err);
    if (err.message?.includes('Unsupported file type') || err.message?.includes('File too large')) {
      res.status(422).json({ success: false, error: { code: 'UPLOAD_ERROR', message: err.message } });
      return;
    }
    res.status(500).json({ success: false, error: { code: 'SERVER_ERROR', message: 'An unexpected server error occurred.' } });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Life Hub server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Life Hub server:', err);
  process.exit(1);
});
