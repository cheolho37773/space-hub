import assert from 'node:assert/strict';
import test from 'node:test';
import { IncomingMessage, ServerResponse, type IncomingHttpHeaders } from 'node:http';
import { createRequire } from 'node:module';
import { Socket } from 'node:net';
import type { Request, Response } from 'express';
import { AuthError, AuthSecurity, tokenHash } from '../src/modules/auth/auth-security.js';

const require = createRequire(import.meta.url);
const express = createRequire(require.resolve('@nestjs/platform-express'))('express');
const security = new AuthSecurity({
  target: 'test',
  secret: 'A'.repeat(43),
  origin: 'http://127.0.0.1:5174',
  secure: false
});
const now = 1800000000000;
const isCode = (code: string) => (error: unknown) => error instanceof AuthError && error.code === code;

function isRequest(value: IncomingMessage): value is Request {
  return Object.getPrototypeOf(value) === express.request;
}

function isResponse(value: ServerResponse): value is Response {
  return Object.getPrototypeOf(value) === express.response;
}

function request(headers: IncomingHttpHeaders = {}): Request {
  const value = new IncomingMessage(new Socket());
  Object.setPrototypeOf(value, express.request);
  value.headers = headers;
  assert.ok(isRequest(value), 'Initialized Node request has the installed Express prototype');
  return value;
}

function response(): Response {
  const value = new ServerResponse(request());
  Object.setPrototypeOf(value, express.response);
  assert.ok(isResponse(value), 'Initialized Node response has the installed Express prototype');
  return value;
}

function setCookies(value: Response): string[] {
  const header = value.getHeader('set-cookie');
  return Array.isArray(header) ? header : typeof header === 'string' ? [header] : [];
}

function cookie(value: string | undefined, header = value): Request {
  return request({
    origin: security.config.origin,
    ...(value === undefined ? {} : { cookie: security.csrfName + '=' + value }),
    ...(header === undefined ? {} : { 'x-csrf-token': header })
  });
}

function signed(issued: number | string, nonce = 'A'.repeat(43)): string {
  const value = `${issued}.${nonce}`;
  return value + '.' + security.hmac('anonymous-csrf', value);
}

test('CSRF01 valid-cookie refresh keeps one token across delayed/discarded bodies without extending expiry', () => {
  const initial = response();
  const token = security.anonymous(initial, now);
  assert.equal(setCookies(initial).length, 1);
  assert.ok(setCookies(initial).every(value => value.includes('Max-Age=900')
    && value.includes('Path=/api') && value.includes('HttpOnly') && value.includes('SameSite=Lax')));
  const first = response();
  const delayed = response();
  const header = security.anonymous(first, now + 1, security.cookie(cookie(token), security.csrfName));
  const laterBody = security.anonymous(delayed, now + 2, token);
  assert.ok(header === token && laterBody === token, 'Reordered response bodies retain the same memory-only token');
  assert.equal(setCookies(first).length + setCookies(delayed).length, 0);
  security.csrf(cookie(token, header), undefined, now + 2);
  const nearExpiry = response();
  assert.ok(security.anonymous(nearExpiry, now + 899999, token) === token);
  assert.equal(setCookies(nearExpiry).length, 0);
  security.csrf(cookie(token), undefined, now + 899999);
  assert.throws(() => security.csrf(cookie(token), undefined, now + 900000), isCode('CSRF_INVALID'));
  const expired = response();
  assert.ok(security.anonymous(expired, now + 900000, token) !== token);
  assert.equal(setCookies(expired).length, 1);
});

test('CSRF01 security-only login logout bootstrap permits the first subsequent matching POST', () => {
  const anonymous = security.anonymous(response(), now);
  security.origin(cookie(anonymous));
  security.csrf(cookie(anonymous), undefined, now);
  const session = response();
  const sessionToken = 'A'.repeat(43);
  const hash = tokenHash(sessionToken);
  security.setSession(session, sessionToken, new Date(now + 28800000));
  assert.equal(setCookies(session).length, 2);
  security.csrf(request({ 'x-csrf-token': security.sessionCsrf(hash) }), hash, now + 1);
  const loggedOut = response();
  security.clearSession(loggedOut);
  assert.ok(setCookies(loggedOut).every(value => value.startsWith(security.sessionName + '=;')));
  const bootstrap = response();
  const afterLogout = security.anonymous(bootstrap, now + 2);
  const refresh = response();
  const csrf = security.anonymous(refresh, now + 3, afterLogout);
  assert.ok(csrf === afterLogout);
  assert.equal(setCookies(refresh).length, 0);
  security.origin(cookie(afterLogout, csrf));
  security.csrf(cookie(afterLogout, csrf), undefined, now + 4);
});

test('CSRF01 missing malformed tampered expired future and other-target anonymous tokens are replaced and rejected by POST', () => {
  const dev = new AuthSecurity({ ...security.config, target: 'dev', origin: 'http://127.0.0.1:43122' });
  const otherTarget = dev.anonymous(response(), now);
  const candidates = [
    undefined,
    'invalid',
    signed('short'),
    signed(now, 'A'.repeat(42)),
    signed(now, '!'.repeat(43)),
    signed(now) + '.extra',
    signed(now).slice(0, -43) + '!'.repeat(43),
    signed(now - 900000),
    signed(now + 1),
    otherTarget
  ];
  for (const candidate of candidates) {
    const next = response();
    const token = security.anonymous(next, now, candidate);
    assert.ok(token !== candidate, 'Invalid existing value is never reused');
    assert.equal(setCookies(next).length, 1);
    security.csrf(cookie(token), undefined, now);
    assert.throws(() => security.csrf(cookie(candidate), undefined, now), isCode('CSRF_INVALID'));
  }
});

test('CSRF01 strict mismatch origin session binding and cookie ambiguity remain enforced', () => {
  const token = security.anonymous(response(), now);
  const different = security.anonymous(response(), now);
  assert.throws(() => security.csrf(cookie(token, different), undefined, now), isCode('CSRF_INVALID'));
  assert.throws(() => security.csrf(request({ cookie: security.csrfName + '=' + token, 'x-csrf-token': [token] }), undefined, now), isCode('CSRF_INVALID'));
  assert.throws(() => security.csrf(cookie(token), undefined, now - 1), isCode('CSRF_INVALID'));
  for (const origin of ['', 'null', 'http://localhost:5174', 'http://127.0.0.1:5173', security.config.origin + '/']) {
    assert.throws(() => security.origin(request({ origin })), isCode('ORIGIN_FORBIDDEN'));
  }
  const hash = tokenHash('synthetic-session');
  security.csrf(request({ 'x-csrf-token': security.sessionCsrf(hash) }), hash, now);
  assert.throws(() => security.csrf(request({ 'x-csrf-token': security.sessionCsrf(hash) }), tokenHash('other'), now), isCode('CSRF_INVALID'));
  assert.throws(() => security.csrf(cookie(token), hash, now), isCode('CSRF_INVALID'));
  assert.throws(() => security.cookie(request({ cookie: security.csrfName + '=' + token + '; ' + security.csrfName + '=' + token }), security.csrfName), isCode('SESSION_INVALID'));
});

test('CSRF01 diagnostic: simultaneous no-cookie issuance can still mismatch after one body is discarded', () => {
  const first = security.anonymous(response(), now);
  const lastCookie = security.anonymous(response(), now + 1);
  assert.ok(first !== lastCookie, 'No-cookie requests have no existing token to reuse');
  assert.throws(() => security.csrf(cookie(lastCookie, first), undefined, now + 2), isCode('CSRF_INVALID'));
  const recovered = response();
  assert.ok(security.anonymous(recovered, now + 3, lastCookie) === lastCookie);
  assert.equal(setCookies(recovered).length, 0);
  // This records a remaining diagnostic boundary, not a successful fix of it.
});
