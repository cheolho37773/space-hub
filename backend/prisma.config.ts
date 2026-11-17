import { defineConfig } from 'prisma/config';

if (!process.env.MIGRATION_DATABASE_URL) throw new Error('Explicit migration environment required; use the db scripts');
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env.MIGRATION_DATABASE_URL, ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}) },
});
