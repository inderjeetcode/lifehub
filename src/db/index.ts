import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export type DatabaseProvider = 'neon' | 'cloud_sql_fallback' | 'unconfigured';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresDb: NodePgDatabase<typeof schema> | undefined;
  var _postgresProvider: DatabaseProvider | undefined;
}

function isServerlessRuntime(): boolean {
  return Boolean(process.env['NETLIFY'] || process.env['AWS_LAMBDA_FUNCTION_NAME']);
}

export class DatabaseUnavailableError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'DatabaseUnavailableError';
    this.code = code;
  }
}

export interface DatabaseUrlValidation {
  valid: boolean;
  connectionString: string;
  protocol: string | null;
  isNeonHost: boolean;
  isPooledEndpoint: boolean;
  hadChannelBinding: boolean;
  sslmode: string | null;
  isPlaceholder: boolean;
  reason: string | null;
}

export function validateDatabaseUrl(raw: string): DatabaseUrlValidation {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed) {
    return {
      valid: false,
      connectionString: '',
      protocol: null,
      isNeonHost: false,
      isPooledEndpoint: false,
      hadChannelBinding: false,
      sslmode: null,
      isPlaceholder: false,
      reason: 'DATABASE_URL is empty.',
    };
  }

  if (trimmed.startsWith('MY_') || trimmed.includes('user:password@host')) {
    return {
      valid: false,
      connectionString: '',
      protocol: null,
      isNeonHost: false,
      isPooledEndpoint: false,
      hadChannelBinding: false,
      sslmode: null,
      isPlaceholder: true,
      reason: 'DATABASE_URL is still a placeholder value.',
    };
  }

  try {
    const parsed = new URL(trimmed);
    const isPgProto = parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
    const hostLower = parsed.hostname.toLowerCase();
    const isNeonHost = hostLower.includes('neon.tech');
    const isPooledEndpoint = hostLower.includes('-pooler.');
    const hadChannelBinding = parsed.searchParams.has('channel_binding');
    const sslmode = parsed.searchParams.get('sslmode');

    if (!isPgProto || !parsed.hostname) {
      return {
        valid: false,
        connectionString: '',
        protocol: parsed.protocol,
        isNeonHost,
        isPooledEndpoint,
        hadChannelBinding,
        sslmode,
        isPlaceholder: false,
        reason: 'DATABASE_URL must use the postgres:// or postgresql:// protocol and include a hostname.',
      };
    }

    if (hadChannelBinding) {
      // node-postgres (pg) can hang or fail on Neon's default channel_binding=require param
      parsed.searchParams.delete('channel_binding');
    }
    if (sslmode && sslmode !== 'disable') {
      // Strip sslmode from URI so explicit Pool ssl config governs TLS without pg-connection-string warnings
      parsed.searchParams.delete('sslmode');
    }

    return {
      valid: true,
      connectionString: parsed.toString(),
      protocol: parsed.protocol,
      isNeonHost,
      isPooledEndpoint,
      hadChannelBinding,
      sslmode,
      isPlaceholder: false,
      reason: null,
    };
  } catch {
    return {
      valid: false,
      connectionString: '',
      protocol: null,
      isNeonHost: false,
      isPooledEndpoint: false,
      hadChannelBinding: false,
      sslmode: null,
      isPlaceholder: false,
      reason: 'DATABASE_URL is not a valid URL.',
    };
  }
}

function shouldUseSsl(connectionString: string, sslmode: string | null): boolean {
  if (sslmode === 'disable') return false;
  const lower = connectionString.toLowerCase();
  if (lower.includes('sslmode=disable')) return false;
  if (lower.includes('localhost') || lower.includes('127.0.0.1')) return false;
  return true;
}

function hasCloudSqlConfig(): boolean {
  return Boolean(process.env['SQL_HOST'] && process.env['SQL_DB_NAME'] && process.env['SQL_USER']);
}

function resolveProvider(): DatabaseProvider {
  const databaseUrl = process.env['DATABASE_URL']?.trim();
  if (databaseUrl) {
    const info = validateDatabaseUrl(databaseUrl);
    if (info.valid) return 'neon';
  }
  // Strictly forbid falling back to AI Studio Cloud SQL inside Netlify / serverless production
  if (!isServerlessRuntime() && hasCloudSqlConfig()) {
    return 'cloud_sql_fallback';
  }
  return 'unconfigured';
}

export function isDatabaseConfigured(): boolean {
  return getDatabaseProvider() !== 'unconfigured';
}

export function isDatabaseUnconfiguredError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof DatabaseUnavailableError && err.code === 'DATABASE_NOT_CONFIGURED') return true;
  const e = err as { code?: string; message?: string; cause?: unknown };
  if (e.code === 'DATABASE_NOT_CONFIGURED') return true;
  if (e.message?.includes('DATABASE_NOT_CONFIGURED') || e.message?.includes('DATABASE_URL is not configured')) {
    return true;
  }
  if (e.cause && e.cause !== err) {
    return isDatabaseUnconfiguredError(e.cause);
  }
  return false;
}

export function isDatabaseError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof DatabaseUnavailableError) return true;
  const e = err as { name?: string; code?: string; message?: string; cause?: { code?: string; message?: string } };
  const code = e.code || e.cause?.code || '';
  const msg = (e.message || e.cause?.message || '').toLowerCase();
  if (
    [
      'DATABASE_NOT_CONFIGURED',
      'DATABASE_UNAVAILABLE',
      'ETIMEDOUT',
      'ECONNREFUSED',
      'ECONNRESET',
      'ENOTFOUND',
      'EHOSTUNREACH',
      '57P01',
      '57P03',
      '08001',
      '08006',
      '08003',
      '28P01',
      '3D000',
    ].includes(code)
  ) {
    return true;
  }
  if (
    e.name === 'DrizzleQueryError' ||
    msg.includes('connection terminated') ||
    msg.includes('connection timeout') ||
    msg.includes('query read timeout') ||
    msg.includes('connect econnrefused') ||
    msg.includes('database_not_configured') ||
    (msg.includes('ssl') && msg.includes('handshake'))
  ) {
    return true;
  }
  return false;
}

export function createPool(): Pool {
  if (!global._postgresPool) {
    const serverless = isServerlessRuntime();
    const provider = resolveProvider();
    global._postgresProvider = provider;

    // On Netlify serverless functions, keep timeouts well under the 10s default Lambda limit
    // so DB issues return clean JSON 503 instead of HTTP 502 Bad Gateway.
    const poolBaseConfig = {
      max: serverless ? 3 : 10,
      idleTimeoutMillis: serverless ? 10000 : 30000,
      connectionTimeoutMillis: serverless ? 5000 : 12000,
      query_timeout: serverless ? 8000 : 20000,
      keepAlive: !serverless,
      allowExitOnIdle: serverless,
    };

    if (provider === 'neon') {
      const info = validateDatabaseUrl(process.env['DATABASE_URL']!);
      const useSsl = shouldUseSsl(info.connectionString, info.sslmode);
      global._postgresPool = new Pool({
        connectionString: info.connectionString,
        ssl: useSsl ? { rejectUnauthorized: true } : false,
        ...poolBaseConfig,
      });
    } else if (provider === 'cloud_sql_fallback') {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        ssl: false,
        ...poolBaseConfig,
      });
    } else {
      // Fail immediately on query instead of attempting a doomed localhost:5432 connection
      const rawDbUrl = process.env['DATABASE_URL']?.trim();
      const validation = rawDbUrl ? validateDatabaseUrl(rawDbUrl) : null;
      const reason = validation?.reason || 'DATABASE_URL is not configured. Set a valid Neon PostgreSQL URL in environment variables.';
      const unconfiguredPool = new Pool({
        max: 0,
        connectionTimeoutMillis: 1000,
        allowExitOnIdle: true,
      });
      const failFast = () =>
        Promise.reject(new DatabaseUnavailableError('DATABASE_NOT_CONFIGURED', reason));
      unconfiguredPool.query = failFast as typeof unconfiguredPool.query;
      unconfiguredPool.connect = failFast as typeof unconfiguredPool.connect;
      global._postgresPool = unconfiguredPool;
    }

    global._postgresPool.on('error', (err) => {
      // Log message code only; never print credentials or connection strings
      console.error('Unexpected error on idle PostgreSQL pool client:', (err as { code?: string })?.code ?? err.message);
    });
  }
  return global._postgresPool;
}

export function getDb(): NodePgDatabase<typeof schema> {
  if (!global._postgresDb) {
    global._postgresDb = drizzle(createPool(), { schema });
  }
  return global._postgresDb;
}

// Lazy proxies ensure importing db/pool never opens sockets or fails at module load time
export const pool: Pool = new Proxy({} as Pool, {
  get(_target, prop) {
    if (prop === 'then') return undefined;
    const instance = createPool();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export const db: NodePgDatabase<typeof schema> = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop) {
    if (prop === 'then') return undefined;
    const instance = getDb();
    const value = Reflect.get(instance, prop, instance);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export function getDatabaseProvider(): DatabaseProvider {
  return global._postgresProvider ?? resolveProvider();
}

export async function checkDatabaseHealth(): Promise<{
  connected: boolean;
  provider: DatabaseProvider;
  neonConfigured: boolean;
  latencyMs: number;
  tableCount: number | null;
  errorCode: string | null;
  diagnostics?: {
    isValidUrl: boolean;
    isPlaceholder: boolean;
    protocol: string | null;
    isNeonHost: boolean;
    isPooledEndpoint: boolean;
    hadChannelBinding: boolean;
    sslmode: string | null;
    causeMessage: string | null;
  };
}> {
  const provider = getDatabaseProvider();
  const rawDbUrl = process.env['DATABASE_URL']?.trim();
  const neonConfigured = Boolean(rawDbUrl);
  const urlInfo = rawDbUrl ? validateDatabaseUrl(rawDbUrl) : null;
  const startedAt = Date.now();

  if (provider === 'unconfigured') {
    return {
      connected: false,
      provider,
      neonConfigured,
      latencyMs: 0,
      tableCount: null,
      errorCode: 'DATABASE_NOT_CONFIGURED',
      diagnostics: urlInfo
        ? {
            isValidUrl: urlInfo.valid,
            isPlaceholder: urlInfo.isPlaceholder,
            protocol: urlInfo.protocol,
            isNeonHost: urlInfo.isNeonHost,
            isPooledEndpoint: urlInfo.isPooledEndpoint,
            hadChannelBinding: urlInfo.hadChannelBinding,
            sslmode: urlInfo.sslmode,
            causeMessage: urlInfo.reason,
          }
        : {
            isValidUrl: false,
            isPlaceholder: false,
            protocol: null,
            isNeonHost: false,
            isPooledEndpoint: false,
            hadChannelBinding: false,
            sslmode: null,
            causeMessage: 'DATABASE_URL is not set.',
          },
    };
  }

  try {
    await createPool().query('SELECT 1 AS ok');
    const tablesRes = await createPool().query(
      "SELECT COUNT(*)::int AS count FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
    );
    const tableCount = Number(tablesRes.rows[0]?.count ?? 0);
    return {
      connected: true,
      provider,
      neonConfigured,
      latencyMs: Date.now() - startedAt,
      tableCount,
      errorCode: null,
    };
  } catch (err) {
    const pgErr = err as { code?: string; message?: string; cause?: { message?: string; code?: string } };
    const safeMsg = (pgErr.cause?.message || pgErr.message || '')
      .replace(/postgres(?:ql)?:\/\/\S+/gi, '[REDACTED_URL]')
      .slice(0, 140);
    return {
      connected: false,
      provider,
      neonConfigured,
      latencyMs: Date.now() - startedAt,
      tableCount: null,
      errorCode: pgErr.code ?? pgErr.cause?.code ?? 'DB_CONNECTION_ERROR',
      diagnostics: urlInfo
        ? {
            isValidUrl: urlInfo.valid,
            isPlaceholder: urlInfo.isPlaceholder,
            protocol: urlInfo.protocol,
            isNeonHost: urlInfo.isNeonHost,
            isPooledEndpoint: urlInfo.isPooledEndpoint,
            hadChannelBinding: urlInfo.hadChannelBinding,
            sslmode: urlInfo.sslmode,
            causeMessage: safeMsg || null,
          }
        : undefined,
    };
  }
}
