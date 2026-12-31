import 'dotenv/config';
import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { validateDatabaseUrl } from '../src/db/index.ts';

async function listPublicTables(pool: Pool): Promise<string[]> {
  const res = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
     ORDER BY table_name ASC`,
  );
  return res.rows.map((r) => r.table_name);
}

async function run() {
  const rawUrl = process.env['DATABASE_URL']?.trim() || '';
  if (!rawUrl) {
    console.error('ERROR: DATABASE_URL is not set. Export your Neon PostgreSQL DATABASE_URL and re-run:');
    console.error('  DATABASE_URL="postgresql://..." npm run db:migrate:safe');
    process.exit(1);
  }

  const info = validateDatabaseUrl(rawUrl);
  if (!info.valid) {
    console.error(`ERROR: DATABASE_URL is invalid (${info.reason || 'unknown format'}).`);
    process.exit(1);
  }

  const useSsl =
    info.sslmode !== 'disable' &&
    !info.connectionString.includes('localhost') &&
    !info.connectionString.includes('127.0.0.1');

  console.log('Neon PostgreSQL migration starting...');
  console.log(
    JSON.stringify({
      isNeonHost: info.isNeonHost,
      isPooledEndpoint: info.isPooledEndpoint,
      strippedChannelBinding: info.hadChannelBinding,
      sslEnabled: useSsl,
    }),
  );
  if (info.isPooledEndpoint) {
    console.log(
      'NOTE: Using a pooled Neon endpoint (-pooler.). For DDL migrations, Neon recommends the direct/unpooled URL if you encounter lock issues.',
    );
  }

  const pool = new Pool({
    connectionString: info.connectionString,
    ssl: useSsl ? { rejectUnauthorized: true } : false,
    max: 1,
    connectionTimeoutMillis: 15000,
    idleTimeoutMillis: 10000,
  });

  try {
    await pool.query('SELECT 1 AS ok');

    const beforeTables = await listPublicTables(pool);
    console.log(`Tables already existing (${beforeTables.length}): ${beforeTables.length ? beforeTables.join(', ') : 'none'}`);

    const migrationsFolder = path.resolve(process.cwd(), 'drizzle');
    const db = drizzle(pool);
    await migrate(db, { migrationsFolder });

    const afterTables = await listPublicTables(pool);
    const beforeSet = new Set(beforeTables);
    const createdTables = afterTables.filter((t) => !beforeSet.has(t));

    console.log(`Tables created (${createdTables.length}): ${createdTables.length ? createdTables.join(', ') : 'none'}`);
    console.log(`Total public tables after migration: ${afterTables.length}`);

    // Verify real read/write capability inside a rolled-back transaction (leaves zero test data)
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const probeEmail = `verify-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@probe.invalid`;
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO "users" ("email", "full_name", "is_demo") VALUES ($1, $2, false) RETURNING "id"`,
        [probeEmail, 'Migration Probe'],
      );
      const id = inserted.rows[0]?.id;
      if (!id) throw new Error('Probe INSERT did not return a row ID.');
      const readBack = await client.query<{ id: string }>(`SELECT "id" FROM "users" WHERE "id" = $1`, [id]);
      if (readBack.rows.length !== 1) throw new Error('Probe SELECT did not find the inserted row.');
      await client.query('ROLLBACK');
      console.log('Read/write verification: PASSED (rolled back cleanly; zero rows retained).');
    } catch (rwErr) {
      await client.query('ROLLBACK').catch(() => {});
      throw rwErr;
    } finally {
      client.release();
    }

    const migrationCount = await pool
      .query<{ count: number }>(`SELECT COUNT(*)::int AS count FROM "drizzle"."__drizzle_migrations"`)
      .then((r) => Number(r.rows[0]?.count ?? 0))
      .catch(() => 0);
    console.log(`Applied Drizzle migration records: ${migrationCount}`);
    console.log('Migration complete.');
  } catch (err) {
    const e = err as { code?: string; message?: string; cause?: { code?: string; message?: string } };
    const safeMsg = (e.cause?.message || e.message || String(err)).replace(
      /postgres(?:ql)?:\/\/\S+/gi,
      '[REDACTED_URL]',
    );
    console.error(`Migration failed (${e.code || e.cause?.code || 'ERROR'}): ${safeMsg}`);
    process.exitCode = 1;
  } finally {
    await pool.end().catch(() => {});
  }
}

void run();
