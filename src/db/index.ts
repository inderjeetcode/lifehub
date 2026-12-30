import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

export type DatabaseProvider = 'neon' | 'cloud_sql_fallback' | 'unconfigured';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresProvider: DatabaseProvider | undefined;
}

function normalizeConnectionString(raw: string): {
  valid: boolean;
  connectionString: string;
  protocol: string | null;
  isNeonHost: boolean;
  hadChannelBinding: boolean;
  sslmode: string | null;
  isPlaceholder: boolean;
} {
  const trimmed = raw.trim().replace(/^["']|["']$/g, '');
  if (!trimmed || trimmed.startsWith('MY_') || trimmed.includes('user:password@host')) {
    return {
      valid: false,
      connectionString: trimmed,
      protocol: null,
      isNeonHost: false,
      hadChannelBinding: false,
      sslmode: null,
      isPlaceholder: true,
    };
  }
  try {
    const parsed = new URL(trimmed);
    const isPgProto = parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
    const isNeonHost = parsed.hostname.toLowerCase().includes('neon.tech');
    const hadChannelBinding = parsed.searchParams.has('channel_binding');
    const sslmode = parsed.searchParams.get('sslmode');
    if (hadChannelBinding) {
      // node-postgres (pg) hangs or fails on Neon's default channel_binding=require param
      parsed.searchParams.delete('channel_binding');
    }
    return {
      valid: isPgProto && Boolean(parsed.hostname),
      connectionString: parsed.toString(),
      protocol: parsed.protocol,
      isNeonHost,
      hadChannelBinding,
      sslmode,
      isPlaceholder: false,
    };
  } catch {
    return {
      valid: false,
      connectionString: trimmed,
      protocol: null,
      isNeonHost: false,
      hadChannelBinding: false,
      sslmode: null,
      isPlaceholder: false,
    };
  }
}

function shouldUseSsl(connectionString: string): boolean {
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
    const info = normalizeConnectionString(databaseUrl);
    if (info.valid) return 'neon';
  }
  if (hasCloudSqlConfig()) {
    return 'cloud_sql_fallback';
  }
  return 'unconfigured';
}

export const createPool = () => {
  if (!global._postgresPool) {
    const provider = resolveProvider();
    global._postgresProvider = provider;

    if (provider === 'neon') {
      const info = normalizeConnectionString(process.env['DATABASE_URL']!);
      const useSsl = shouldUseSsl(info.connectionString);
      global._postgresPool = new Pool({
        connectionString: info.connectionString,
        ssl: useSsl ? { rejectUnauthorized: true } : false,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
        keepAlive: true,
      });
    } else {
      global._postgresPool = new Pool({
        host: process.env['SQL_HOST'],
        user: process.env['SQL_USER'],
        password: process.env['SQL_PASSWORD'],
        database: process.env['SQL_DB_NAME'],
        ssl: false,
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 15000,
        keepAlive: true,
      });
    }

    global._postgresPool.on('error', (err) => {
      // Log message code only; never print credentials or connection strings
      console.error('Unexpected error on idle PostgreSQL pool client:', (err as { code?: string })?.code ?? err.message);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });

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
    hadChannelBinding: boolean;
    sslmode: string | null;
    causeMessage: string | null;
  };
}> {
  const provider = getDatabaseProvider();
  const rawDbUrl = process.env['DATABASE_URL']?.trim();
  const neonConfigured = Boolean(rawDbUrl);
  const urlInfo = rawDbUrl ? normalizeConnectionString(rawDbUrl) : null;
  const startedAt = Date.now();

  if (provider === 'unconfigured') {
    return {
      connected: false,
      provider,
      neonConfigured,
      latencyMs: 0,
      tableCount: null,
      errorCode: 'DATABASE_NOT_CONFIGURED',
    };
  }

  try {
    await pool.query('SELECT 1 AS ok');
    const tablesRes = await pool.query(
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
            hadChannelBinding: urlInfo.hadChannelBinding,
            sslmode: urlInfo.sslmode,
            causeMessage: safeMsg || null,
          }
        : undefined,
    };
  }
}
