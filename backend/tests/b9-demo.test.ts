import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RequestMethod, type ExecutionContext, type Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { APP_GUARD } from '@nestjs/core';
import { AppModule } from '../src/app.module.js';
import type { RuntimeConfig } from '../src/common/config/runtime.js';
import type { PrismaService } from '../src/common/prisma/prisma.service.js';
import { AuthError, type AuthConfig } from '../src/modules/auth/auth-security.js';
import type { GoogleConfig } from '../src/modules/auth/google-provider.js';
import type { MfaConfig } from '../src/modules/auth/mfa-crypto.js';
import type { SlackConfig } from '../src/modules/slack/slack-config.js';
import { DemoController } from '../src/modules/demo/demo.controller.js';
import { DemoRouteGuard, routeKeys } from '../src/modules/demo/demo.guard.js';
import { guestRole, isProtectedDemoMember, nextResetAt, SAMPLE_ADMIN_EMAIL } from '../src/modules/demo/demo-policy.js';
import { readFileSync } from 'node:fs';
import { CLEARED_TABLES, KEPT_TABLES } from '../src/jobs/demo-reset-job.js';
import { DemoPhotoStorageService } from '../src/modules/demo/demo-photo-storage.service.js';
import { SAMPLE_PHOTO_IDS, samplePhoto } from '../src/modules/demo/demo-photos.js';
import { buildDemoSample } from '../src/modules/demo/demo-sample.js';
import { DEMO_ROUTES } from '../src/modules/demo/demo-routes.js';
import { DemoService } from '../src/modules/demo/demo.service.js';

const moduleFor = (profile: 'live' | 'demo') => AppModule.register(
  { target: 'prod', profile } as RuntimeConfig, {} as AuthConfig, {} as MfaConfig, {} as GoogleConfig, { enabled: false }, {} as SlackConfig
);
const handlers = (controller: Type<unknown>) => Object.getOwnPropertyNames(controller.prototype)
  .filter(name => name !== 'constructor').map(name => controller.prototype[name] as object).filter(value => typeof value === 'function');
const context = (controller: Type<unknown>, handler: object, params: Record<string, string> = {}) => ({
  getClass: () => controller, getHandler: () => handler, switchToHttp: () => ({ getRequest: () => ({ params }) })
}) as unknown as ExecutionContext;
const disabled = (error: unknown) => error instanceof AuthError && error.code === 'DEMO_DISABLED' && error.getStatus() === 403;

test('B9 every API route is classified for the demo, and the table holds no stale route', () => {
  const actual = (moduleFor('demo').controllers as Type<unknown>[]).flatMap(controller => handlers(controller).flatMap(handler => routeKeys(controller, handler)));
  assert.ok(actual.length > 140, `found ${actual.length}`);
  assert.equal(new Set(actual).size, actual.length);
  assert.deepEqual(actual.filter(key => !DEMO_ROUTES.has(key)), [], 'classify these routes in demo-routes.ts');
  assert.deepEqual([...DEMO_ROUTES.keys()].filter(key => !actual.includes(key)), [], 'remove these routes from demo-routes.ts');
});

test('B9 the live service has no guest entry and no demo guard', () => {
  const live = moduleFor('live'), demo = moduleFor('demo');
  const provides = (module: typeof live) => module.providers!.map(item => typeof item === 'function' ? item : (item as { provide: unknown }).provide);
  assert.equal(live.controllers!.includes(DemoController), false);
  assert.equal(provides(live).includes(DemoService) || provides(live).includes(APP_GUARD), false);
  assert.equal(demo.controllers!.includes(DemoController) && provides(demo).includes(DemoService) && provides(demo).includes(APP_GUARD), true);
});

test('B9 guard: blocks closed and unknown routes, allows open ones', async () => {
  const guard = new DemoRouteGuard({} as PrismaService);
  for (const controller of moduleFor('demo').controllers as Type<unknown>[]) for (const handler of handlers(controller)) {
    const rules = routeKeys(controller, handler).map(key => DEMO_ROUTES.get(key));
    if (!rules.length || rules.includes('SAMPLE_MEMBER')) continue;
    if (rules.includes('BLOCK')) await assert.rejects(guard.canActivate(context(controller, handler)), disabled);
    else assert.equal(await guard.canActivate(context(controller, handler)), true);
  }
  class Unknown { run() { /* a route nobody classified */ } }
  Reflect.defineMetadata(PATH_METADATA, 'something-new', Unknown);
  Reflect.defineMetadata(PATH_METADATA, '/', Unknown.prototype.run);
  Reflect.defineMetadata(METHOD_METADATA, RequestMethod.GET, Unknown.prototype.run);
  assert.deepEqual(routeKeys(Unknown, Unknown.prototype.run), ['GET something-new']);
  await assert.rejects(guard.canActivate(context(Unknown, Unknown.prototype.run)), disabled);
});

test('B9 guard: member actions reach sample members only', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const controllers = moduleFor('demo').controllers as Type<unknown>[];
  const targets = controllers.flatMap(controller => handlers(controller)
    .filter(handler => routeKeys(controller, handler).some(key => DEMO_ROUTES.get(key) === 'SAMPLE_MEMBER')).map(handler => ({ controller, handler })));
  assert.equal(targets.length, 3);
  const guard = (email: string | null) => new DemoRouteGuard({ user: { findUnique: async () => email && { email } } } as unknown as PrismaService);
  for (const { controller, handler } of targets) {
    const run = (email: string | null, target = id) => guard(email).canActivate(context(controller, handler, { id: target }));
    assert.equal(await run('member1@sample.example.invalid'), true);
    assert.equal(await run(null), true);
    assert.equal(await run('unused', 'not-a-uuid'), true);
    await assert.rejects(run('guest-1@guest.example.invalid'), disabled);
    await assert.rejects(run(SAMPLE_ADMIN_EMAIL), disabled);
    const broken = new DemoRouteGuard({ user: { findUnique: async () => { throw new Error('down'); } } } as unknown as PrismaService);
    await assert.rejects(broken.canActivate(context(controller, handler, { id })), { code: 'SERVICE_NOT_READY' });
  }
});

test('B9 policy: entry input and planned reset time', () => {
  assert.equal(guestRole({ role: 'MEMBER' }), 'MEMBER');
  assert.equal(guestRole({ role: 'OPERATOR' }), 'OPERATOR');
  for (const bad of [undefined, null, [], {}, { role: 'SUPER_ADMIN' }, { role: ['MEMBER'] }, { role: 'MEMBER', name: 'x' }]) {
    assert.throws(() => guestRole(bad), { code: 'VALIDATION_FAILED' });
  }
  assert.equal(nextResetAt(Date.parse('2026-12-30T05:59:59.999Z')), '2026-12-30T06:00:00.000Z');
  assert.equal(nextResetAt(Date.parse('2026-12-30T06:00:00.000Z')), '2026-12-30T07:00:00.000Z');
  assert.equal(isProtectedDemoMember('x@guest.example.invalid.example.com'), false);
});

test('B9 sample: synthetic addresses only, unique ids, dates follow the reset day, tables are cleared by the reset', async () => {
  const sizes = await Promise.all(SAMPLE_PHOTO_IDS.map(async id => (await samplePhoto(id))!.length));
  assert.ok(sizes.every(size => size > 500 && size < 500_000));
  for (const now of [new Date('2026-12-31T14:59:59Z'), new Date('2027-02-28T15:00:00Z')]) {
    const steps = buildDemoSample(now, sizes);
    const rows = (table: string) => steps.flatMap(step => 'table' in step && step.table === table ? step.rows : []);
    assert.ok(rows('users').every(row => /@sample\.example\.invalid$/.test(String(row.email))));
    assert.equal(rows('users').filter(row => row.role === 'SUPER_ADMIN').map(row => row.email).join(), SAMPLE_ADMIN_EMAIL);
    const ids = steps.flatMap(step => 'table' in step ? step.rows.map(row => row.id).filter(Boolean) : []);
    assert.equal(new Set(ids).size, ids.length);

    const seoulDay = (value: Date) => new Date(value.getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
    const days = rows('reservations').map(row => seoulDay(row.startAt as Date));
    assert.ok(days.filter(day => day === seoulDay(now)).length >= 5);
    assert.equal(days.includes(String(rows('operating_closures')[0]!.date)), false);
    assert.ok(rows('reservations').every(row => (row.createdAt as Date) < now));
    for (const step of steps) if ('table' in step) assert.ok((CLEARED_TABLES as readonly string[]).includes(step.table), step.table);
  }
});

test('B9 reset: every table of the schema is either kept or cleared', () => {
  const schema = readFileSync(new URL('../../prisma/schema.prisma', import.meta.url), 'utf8');
  const tables = [...schema.matchAll(/^\s*@@map\("([a-z_]+)"\)/gm)].map(match => match[1]!);
  const listed: string[] = [...KEPT_TABLES, ...CLEARED_TABLES];
  assert.equal(new Set(listed).size, listed.length);
  assert.deepEqual([...tables, '_prisma_migrations'].sort(), [...listed].sort(), 'classify new tables in demo-reset-job.ts');
});

test('B9 photos: bundled drawings are read-only and copied for every caller', async () => {
  const storage = new DemoPhotoStorageService({} as PrismaService);
  const row = { id: SAMPLE_PHOTO_IDS[0]! } as Parameters<typeof storage.read>[0];
  const first = await storage.read(row), size = first.length;
  first.fill(0);
  const second = await storage.read(row);
  assert.equal(second.length, size);
  assert.equal(second.subarray(8, 12).toString(), 'WEBP');
  await assert.rejects(storage.read({ ...row, id: '11111111-1111-4111-8111-111111111111' }), { code: 'PHOTO_STORAGE_UNAVAILABLE' });
  await assert.rejects(storage.stage(), { code: 'DEMO_DISABLED' });
  await assert.rejects(storage.write(), { code: 'DEMO_DISABLED' });
});
