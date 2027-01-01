import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { PAGE_TITLES, pageTitle } from '../src/app/page-title.ts';

const app = readFileSync(new URL('../src/app/App.tsx', import.meta.url), 'utf8');

test('every route has a tab title and every title has a route', () => {
  const routes = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map(match => match[1]!).filter(path => path !== '*').map(path => `/${path}`);

  assert.ok(routes.length > 25, 'the routes must be readable from App.tsx');
  assert.deepEqual(Object.keys(PAGE_TITLES).sort(), ['/', ...routes].sort());
});

test('menu pages show their own name in the tab', () => {
  assert.equal(pageTitle('/timetable'), '공간 예약 · space-hub');
  assert.equal(pageTitle('/spaces'), '공간 예약 · space-hub');
  assert.equal(pageTitle('/'), '홈 · space-hub');
  assert.equal(pageTitle('/reservations/90000000-0000-4000-8000-000000000001'), '예약 상세 · space-hub');
});

test('an unknown address says the page was not found', () => {
  assert.equal(pageTitle('/nowhere'), '페이지를 찾을 수 없음 · space-hub');
  assert.equal(pageTitle('/security/nowhere'), '페이지를 찾을 수 없음 · space-hub');
});
