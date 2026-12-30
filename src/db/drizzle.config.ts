import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();
const sqlHost = process.env['SQL_HOST'];
const sqlDbName = process.env['SQL_DB_NAME'];
const user = process.env['SQL_ADMIN_USER'] || process.env['SQL_USER'];
const password = process.env['SQL_ADMIN_PASSWORD'] || process.env['SQL_PASSWORD'];

const dbCredentials = databaseUrl
  ? { url: databaseUrl }
  : (() => {
      if (!sqlHost) throw new Error('Set DATABASE_URL (for Neon PostgreSQL) or SQL_HOST in environment variables.');
      if (!sqlDbName) throw new Error('SQL_DB_NAME must be set when DATABASE_URL is not provided.');
      if (!user) throw new Error('SQL_ADMIN_USER must be set when DATABASE_URL is not provided.');
      if (!password) throw new Error('SQL_ADMIN_PASSWORD must be set when DATABASE_URL is not provided.');
      return {
        host: sqlHost,
        user,
        password,
        database: sqlDbName,
        ssl: false,
      };
    })();

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials,
  verbose: true,
});

