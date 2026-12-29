import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SessionController } from '../src/features/auth/session.ts';
import { ResetController, parseResetRequest } from '../src/features/password/reset.ts';

const id = '11111111-1111-4111-8111-111111111111';
const actorId = '22222222-2222-4222-8222-222222222222';
const targetId = '33333333-3333-4333-8333-333333333333';
const request = {
  id, status: 'PENDING', version: 1,
  createdAt: '2030-01-01T00:00:00Z', decidedAt: null, issuedAt: null, expiresAt: null,
  target: { id: targetId, name: '합성 대상', email: 'target@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  reviewer: null, reason: null, allowedActions: ['APPROVE', 'REJECT'], restrictionCode: null,
};
const auth = {
  user: { id: actorId, name: '합성 운영자', email: 'actor@example.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' },
  session: { absoluteExpiresAt: '2030-01-01T08:00:00Z', idleExpiresAt: '2030-01-01T00:30:00Z' },
  access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false }, assurance: 'PASSWORD_TOTP', csrfToken: 'synthetic-csrf',
  mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: '2030-01-01T08:00:00Z', freshnessPolicy: 'DEV_SESSION' },
};
async function session() {
  const value = new SessionController(async () => Response.json(auth));
  await value.refresh();
  return value;
}

test('F11 reset decoder validates target/reviewer/actions/page-visible status without accepting unknown actions', () => {
  assert.equal(parseResetRequest(request).target.id, targetId);
  for (const patch of [
    { allowedActions: ['UNKNOWN'] }, { version: 0 }, { status: 'UNKNOWN' },
    { reviewer: { id: actorId } }, { expiresAt: 123 },
  ]) assert.throws(() => parseResetRequest({ ...request, ...patch }));
});

test('F11 reset approval uses explicit proof, fresh actor/version/operationId, then secret is discarded on close or account change', async () => {
  const state = await session();
  let posts = 0;
  const temporaryPassword = 'S'.repeat(32);
  const controller = new ResetController(state, async (path, init) => {
    if (path.endsWith('/history?limit=20')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/approve')) {
      ++posts;
      const body = JSON.parse(String(init.body));
      assert.deepEqual(Object.keys(body).sort(), ['expectedVersion', 'identityConfirmed', 'operationId', 'reason']);
      assert.equal(body.expectedVersion, 1);
      assert.equal(body.identityConfirmed, true);
      assert.match(body.operationId, /^[0-9a-f-]{36}$/);
      assert.equal(body.reason, '합성 신원 확인');
      assert.equal(new Headers(init.headers).get('X-CSRF-Token'), auth.csrfToken);
      return Response.json({ request: { ...request, status: 'ISSUED', version: 2, allowedActions: ['REISSUE'] }, temporaryPassword });
    }
    return Response.json({ request });
  });
  await controller.select(id);
  await controller.decide('APPROVE', '합성 신원 확인', false);
  assert.equal(posts, 0);
  await controller.decide('APPROVE', '합성 신원 확인', true);
  assert.equal(posts, 1);
  assert.equal(controller.getSnapshot().temporaryPassword === temporaryPassword, true);
  controller.clearSecret();
  assert.equal(controller.getSnapshot().temporaryPassword, null);
  await controller.select(id);
  await controller.decide('APPROVE', '합성 신원 확인', true);
  state.acceptAuth({ ...auth, user: { ...auth.user, id: targetId } });
  assert.equal(controller.getSnapshot().temporaryPassword, null);
  assert.equal(controller.getSnapshot().selected, null);
  controller.dispose();
});

test('F11 failed commit is never replayed, requires GET confirmation, then explicit reissue uses a new operationId', async () => {
  const state = await session();
  let issued = false;
  const operations: string[] = [];
  const controller = new ResetController(state, async (path, init) => {
    if (path.includes('/history?')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/approve') || path.endsWith('/reissue')) {
      operations.push(JSON.parse(String(init.body)).operationId);
      if (!issued) {
        issued = true;
        throw new Error('synthetic lost response');
      }
      return Response.json({ request: { ...request, version: 3, status: 'ISSUED', allowedActions: ['REISSUE'] }, temporaryPassword: 'T'.repeat(32) });
    }
    return Response.json({ request: issued ? { ...request, version: 2, status: 'ISSUED', allowedActions: ['REISSUE'] } : request });
  });
  await controller.select(id);
  await controller.decide('APPROVE', '합성 확인', true);
  assert.equal(controller.getSnapshot().uncertain, true);
  await controller.decide('APPROVE', '합성 확인', true);
  assert.equal(operations.length, 1);
  await controller.select(id);
  assert.equal(controller.getSnapshot().temporaryPassword, null);
  await controller.decide('REISSUE', '다시 신원 확인', true);
  assert.equal(operations.length, 2);
  assert.notEqual(operations[0], operations[1]);
  controller.dispose();
});

test('F11 self handling is blocked and late secret responses cannot cross an identity generation', async () => {
  const state = await session();
  let complete!: (value: Response) => void;
  let posts = 0;
  let self = true;
  const controller = new ResetController(state, async (path) => {
    if (path.includes('/history?')) return Response.json({ items: [], nextCursor: null });
    if (path.endsWith('/approve')) {
      ++posts;
      return new Promise<Response>((resolve) => { complete = resolve; });
    }
    return Response.json({ request: self ? { ...request, target: { ...request.target, id: actorId } } : request });
  });
  await controller.select(id);
  await controller.decide('APPROVE', '합성 확인', true);
  assert.equal(posts, 0);
  self = false;
  await controller.select(id);
  const pending = controller.decide('APPROVE', '합성 확인', true);
  state.acceptAuth({ ...auth, user: { ...auth.user, id: targetId } });
  complete(Response.json({ request: { ...request, version: 2 }, temporaryPassword: 'U'.repeat(32) }));
  await pending;
  assert.equal(controller.getSnapshot().temporaryPassword, null);
  assert.equal(controller.getSnapshot().selected, null);
  controller.dispose();
});
