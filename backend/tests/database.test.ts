import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import pg from 'pg';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { loadTargetEnv } from '../scripts/settings.mjs';
import { readRuntimeConfig } from '../src/common/config/runtime.js';
import { PrismaService } from '../src/common/prisma/prisma.service.js';
import { AppModule } from '../src/app.module.js';
import { configureHttp } from '../src/common/http/configure.js';
import { fetchClosed } from './fixtures.js';

test('actual dev/test PostgreSQL: Prisma CRUD, least privilege and distinct synthetic data', async () => {
  for (const target of ['dev', 'test'] as const) {
    const config = readRuntimeConfig(loadTargetEnv('app', target));
    const prisma = new PrismaService(config);
    const client = new pg.Client({
      connectionString: config.databaseUrl,
      connectionTimeoutMillis: 2000,
      statement_timeout: 2000
    });
    const id = `F02-test-${randomUUID()}`;
    try {
      await client.connect();
      const seeded = await prisma.foundationProbe.findUnique({ where: { id: 'F02' } });
      assert.equal(seeded?.marker === `F02-${target}`, true, 'Expected own target seed');
      await prisma.foundationProbe.create({ data: { id, marker: `created-${target}` } });
      await prisma.foundationProbe.update({ where: { id }, data: { marker: `updated-${target}` } });
      assert.equal((await prisma.foundationProbe.findUnique({ where: { id } }))?.marker === `updated-${target}`, true);
      await prisma.foundationProbe.delete({ where: { id } });
      assert.equal(await prisma.foundationProbe.findUnique({ where: { id } }), null);
      const roles = await client.query("SELECT rolname,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname IN ('space_hub_app','space_hub_migrator')");
      assert.equal(roles.rows.length, 2);
      assert.equal(roles.rows.every(row => !row.rolsuper && !row.rolcreatedb && !row.rolcreaterole && !row.rolreplication && !row.rolbypassrls), true);
      const member = await client.query("SELECT pg_has_role('space_hub_app','space_hub_migrator','MEMBER') AS member");
      assert.equal(member.rows[0].member, false);
      for (const sql of [
        'SELECT * FROM public.f01_probe',
        'SELECT * FROM app._prisma_migrations',
        'CREATE TABLE app.f02_denied_probe(id integer)',
        'CREATE SCHEMA f02_denied_schema'
      ]) {
        await client.query('BEGIN');
        let denied = false;
        try {
          await client.query(sql);
        } catch (error) {
          denied = (error as { code?: string }).code === '42501';
        }
        finally {
          await client.query('ROLLBACK');
        }
        assert.equal(denied, true, 'App operation must fail with insufficient privilege');
      }
      if (target === 'dev') {
        const shadowUrl = new URL(config.databaseUrl);
        shadowUrl.pathname = '/space_hub_shadow';
        const shadow = new pg.Client({ connectionString: shadowUrl.toString(), connectionTimeoutMillis: 2000 });
        let denied = false;
        try {
          await shadow.connect();
        } catch (error) {
          denied = (error as { code?: string }).code === '42501';
        }
        finally {
          await shadow.end().catch(() => { });
        }
        assert.equal(denied, true, 'App must not connect to dedicated shadow DB');
      }
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      throw new Error(`Actual ${target} DB verification failed; driver details hidden`);
    } finally {
      await prisma.foundationProbe.deleteMany({ where: { id } }).catch(() => { });
      await prisma.$disconnect();
      await client.end().catch(() => { });
    }
  }
});

test('actual Prisma connection failure: liveness stays 200, readiness returns sanitized 503 within five seconds', async () => {
  const values = loadTargetEnv('app', 'test');
  const wrong = new URL(readRuntimeConfig(values).databaseUrl);
  wrong.password = 'SYNTHETIC_wrong_password_for_readiness';
  const config = readRuntimeConfig({ ...values, DATABASE_URL: wrong.toString() });
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(config), {
    bodyParser: false,
    logger: false,
    forceCloseConnections: true
  });
  configureHttp(app, () => { });
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    const live = await fetchClosed(`${base}/api/health/live`);
    assert.equal(live.status, 200);
    const started = performance.now();
    const ready = await fetchClosed(`${base}/api/health/ready`);
    assert.equal(ready.status, 503);
    assert.equal(performance.now() - started < 5000, true);
    const body = await ready.json() as { error: { code: string }; requestId: string };
    assert.equal(body.error.code, 'SERVICE_NOT_READY');
    assert.equal(body.requestId, ready.headers.get('x-request-id'));
    assert.equal(/postgresql|password|space_hub|127\.0\.0\.1/.test(JSON.stringify(body)), false);
  } finally {
    await app.close();
  }
});
