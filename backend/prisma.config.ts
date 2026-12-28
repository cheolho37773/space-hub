import { defineConfig } from 'prisma/config';

// Production Jobs run without MIGRATION_DATABASE_URL: the owner DATABASE_URL (checked by prod-migrate) is used instead.
const url = process.env.MIGRATION_DATABASE_URL || (process.env.NODE_ENV === 'production' ? process.env.DATABASE_URL : undefined);
if (!url) throw new Error('Explicit migration environment required; use the db scripts');
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url, ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}) },
});
