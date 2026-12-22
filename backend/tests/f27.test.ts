import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import test from 'node:test';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { memberParticipantIds, participantSearchInput, participantSearchPattern } from '../src/modules/reservations/participant-policy.js';
import { reservationFingerprint, reservationInput, validateReservation } from '../src/modules/reservations/reservation-policy.js';
import { AuthError } from '../src/modules/auth/auth-security.js';

const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const source = { title: 'Team', startAt: '2026-12-25T01:00:00Z', endAt: '2026-12-25T01:30:00Z' };
const invalid = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code;

test('F27 IDs normalize sets and reject duplicate/self-shape/invalid bounds', () => {
  assert.deepEqual(memberParticipantIds([b.toUpperCase(), a]), [a, b]);
  assert.deepEqual(memberParticipantIds(undefined), []);
  for (const value of [null, a, [a, a.toUpperCase()], ['bad'], Array(1000).fill(a)]) {
    assert.throws(() => memberParticipantIds(value), invalid('RESERVATION_PARTICIPANTS_INVALID'));
  }
  assert.equal(memberParticipantIds(Array.from({ length: 999 }, () => randomUUID())).length, 999);
});

test('F27 empty/omitted participant fingerprints retain stored legacy hashes and sorted sets replay', () => {
  const input = reservationInput(source);
  const old = createHash('sha256').update(JSON.stringify([a, 'Team', null, input.startAt.toISOString(), input.endAt.toISOString()])).digest('hex');
  assert.equal(reservationFingerprint(a, input), old);
  assert.equal(reservationFingerprint(a, reservationInput({ ...source, memberParticipantIds: [] })), old);
  const fingerprint = (ids: string[]) => reservationFingerprint(a, reservationInput({ ...source, memberParticipantIds: ids }));
  assert.equal(fingerprint([a, b]), fingerprint([b.toUpperCase(), a]));
  assert.notEqual(fingerprint([a]), fingerprint([b]));
  assert.notEqual(fingerprint([a]), old);
});

test('F27 search validates offset, empty/query-string/unknown-field input and literal wildcards', () => {
  assert.deepEqual(participantSearchInput({ query: ' Team ', offset: 999 }, {}), { query: 'Team', offset: 999 });
  assert.equal(participantSearchInput({ query: 'Team', offset: 1000 }, {}).offset, 1000);
  assert.equal(participantSearchPattern('%_\\'), '%\\%\\_\\\\%');
  for (const value of [{ query: ' ' }, { query: 'x', offset: 1001 }, { query: 'x', offset: 0.5 }, { query: 'x', extra: true }, { query: 'x'.repeat(101) }]) {
    assert.throws(() => participantSearchInput(value, {}), invalid('PARTICIPANT_SEARCH_INPUT_INVALID'));
  }
  assert.throws(() => participantSearchInput({ query: 'x' }, { q: 'x' }), invalid('PARTICIPANT_SEARCH_INPUT_INVALID'));
});

test('F27 capacity counts organizer plus all selected members before operating-policy evaluation', () => {
  const input = reservationInput({ ...source, memberParticipantIds: [a, b] });
  // Over-capacity is rejected before reading policy, so no policy fixture is required here.
  assert.throws(() => validateReservation(input, {} as Parameters<typeof validateReservation>[1], 2, Date.parse('2026-12-24T00:00:00Z')), invalid('RESERVATION_CAPACITY_EXCEEDED'));
});

test('F27 exact reservation JSON allowance accepts 999 IDs while other routes keep 32kb and strict JSON', async () => {
  const { Controller, Module, Post, Body } = await import('@nestjs/common');
  const { NestFactory } = await import('@nestjs/core');
  const { configureHttp } = await import('../src/common/http/configure.js');
  @Controller()
  class ParserController {
    @Post('spaces/:id/reservations')
    reservation(@Body() body: { memberParticipantIds: string[] }) {
      return { count: body.memberParticipantIds.length };
    }

    @Post('other')
    other() {
      return {};
    }
  }
  @Module({ controllers: [ParserController] })
  class ParserModule { }
  const app = await NestFactory.create<NestExpressApplication>(ParserModule, { logger: false, bodyParser: false });
  configureHttp(app, () => {});
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    const body = JSON.stringify({ memberParticipantIds: Array.from({ length: 999 }, () => randomUUID()) });
    const post = (path: string, value = body) => fetch(base + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: value
    });
    const accepted = await post('/api/spaces/' + a + '/reservations');
    assert.equal(accepted.status, 201);
    assert.deepEqual(await accepted.json(), { count: 999 });
    assert.equal((await post('/api/other')).status, 413);
    assert.equal((await post('/api/spaces/not-a-uuid/reservations')).status, 413);
    assert.equal((await post('/api/spaces/' + a + '/reservations', '"primitive"')).status, 400);
  } finally {
    await app.close();
  }
});
