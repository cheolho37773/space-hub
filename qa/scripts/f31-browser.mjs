import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';

const attempt = process.argv[2];
const manifest = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(manifest.ready && manifest.syntheticOnly && manifest.cleanupOwnedOnly);
const baseUrl = 'http://127.0.0.1:43122';
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/B3');
const output = join(root, `qa/reports/B3/browser-${attempt}.json`);
assert.ok(!existsSync(output));
mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const p = manifest.targets.primary, member = manifest.roles.member;
const states = ui03Preview().states;
const observations = [], created = [], proxied = [];
let browser, stage = 'init', passed = false;

const api = async (path, method = 'GET', body, extra = {}) => {
  const r = await fetch(manifest.baseUrl + path, { method, signal: AbortSignal.timeout(15000), headers: { Origin: manifest.origin, Cookie: member.cookie, 'X-CSRF-Token': member.csrf, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const inspect = async (fn, ...args) => {
  const r = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('EVALUATION_FAILED ' + JSON.stringify(r.exceptionDetails.exception?.description ?? '').slice(0, 200));
  return r.result.value;
};
async function wait(fn, label) {
  for (let n = 0; n < 200; n++) { try { if (await fn()) return; } catch (e) { if (!e.navigationInProgress) throw e; } await delay(50); }
  throw new Error('WAIT_TIMEOUT ' + label);
}
const shot = async name => writeFileSync(join(artifacts, name), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const click = label => inspect(t => { const n = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === t && !b.disabled); if (!n) throw new Error('no button ' + t); n.click(); }, label);
const hasButton = t => inspect(t => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === t && !b.disabled), t);
const text = () => inspect(() => document.body.innerText);
const fulfill = (event, body, status = 200) => browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });

try {
  browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')), { timeoutMs: 20000 });
  await browser.attach();
  await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== baseUrl) return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    if (!url.pathname.startsWith('/api/')) return browser.send('Fetch.continueRequest', { requestId: event.requestId });
    try {
      if (url.pathname === '/api/auth/session') {
        const s = structuredClone(states.member);
        s.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString();
        s.session.absoluteExpiresAt = new Date(Date.now() + 28800000).toISOString();
        s.csrfToken = member.csrf;
        return fulfill(event, s);
      }
      if (url.pathname === '/api/auth/providers') return fulfill(event, { google: { enabled: false } });
      const method = event.request.method, post = event.request.postData;
      const headers = { Origin: manifest.origin, Cookie: member.cookie, 'X-CSRF-Token': member.csrf, ...(post ? { 'Content-Type': 'application/json' } : {}) };
      const idem = Object.entries(event.request.headers).find(([k]) => k.toLowerCase() === 'idempotency-key')?.[1];
      if (idem) headers['Idempotency-Key'] = idem;
      const r = await fetch(manifest.baseUrl + url.pathname + url.search, { method, headers, ...(post ? { body: post } : {}), signal: AbortSignal.timeout(15000) });
      const data = await r.json().catch(() => ({}));
      proxied.push({ method, path: url.pathname.replace(/[0-9a-f-]{36}/g, ':id'), status: r.status });
      return fulfill(event, data, r.status);
    } catch (e) { return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' }); }
  });

  stage = 'home';
  await browser.send('Page.navigate', { url: `${baseUrl}/` });
  await wait(() => inspect(() => !!document.querySelector('a[href="/my-reservations"]')), 'menu link');
  await shot('01-home-menu.png');
  await inspect(() => document.querySelector('a[href="/my-reservations"]').click());
  stage = 'list';
  await wait(() => inspect(() => document.querySelectorAll('.my-reservation').length > 0), 'list items');
  const n1 = await inspect(() => document.querySelectorAll('.my-reservation').length);
  assert.equal(n1, 20);
  assert.ok(await hasButton('더 보기'));
  const t1 = await text();
  assert.ok(t1.includes('내가 만든') && t1.includes('참석') && t1.includes('Asia/Seoul'));
  await shot('02-upcoming.png');
  await click('더 보기');
  await wait(() => inspect(() => document.querySelectorAll('.my-reservation').length > 20), 'more');
  const n2 = await inspect(() => document.querySelectorAll('.my-reservation').length);
  assert.ok(!(await hasButton('더 보기')));
  assert.ok((await text()).includes('진행 중'), 'in-progress badge missing');
  observations.push({ step: 'menu -> upcoming list 20 + more', result: 'PASS', first: n1, afterMore: n2 });
  stage = 'tabs';
  await click('지난');
  await wait(() => inspect(() => location.search.includes('scope=past') && document.querySelectorAll('.my-reservation').length > 0), 'past');
  const nPast = await inspect(() => document.querySelectorAll('.my-reservation').length);
  await shot('03-past.png');
  await click('취소');
  await wait(() => inspect(() => location.search.includes('scope=cancelled') && document.querySelectorAll('.my-reservation').length > 0), 'cancelled');
  assert.ok((await text()).includes('취소됨'));
  const nCan = await inspect(() => document.querySelectorAll('.my-reservation').length);
  await shot('04-cancelled.png');
  await click('예정');
  await wait(() => inspect(() => document.querySelectorAll('.my-reservation').length === 20), 'back to upcoming');
  await click('참석');
  await wait(() => inspect(() => location.search.includes('role=participant') && document.querySelectorAll('.my-reservation').length === 0 && document.body.innerText.includes('예정된 예약이 없습니다')), 'participant empty');
  await shot('04b-participant-empty.png');
  await click('내가 만든');
  await wait(() => inspect(() => location.search.includes('role=organizer') && document.querySelectorAll('.my-reservation').length === 20), 'organizer filter');
  const badge = await inspect(() => document.querySelector('.my-reservation').textContent);
  assert.ok(badge.includes('내가 만든'));
  observations.push({ step: 'tabs past/cancelled/upcoming + role filter', result: 'PASS', past: nPast, cancelled: nCan, url: await inspect(() => location.search) });
  stage = 'detail';
  const href = await inspect(() => document.querySelector('.my-reservation a').getAttribute('href'));
  await inspect(() => document.querySelector('.my-reservation a').click());
  await wait(() => inspect(() => location.pathname.startsWith('/reservations/')), 'detail url');
  await wait(() => inspect(() => document.querySelector('h1') && !document.body.innerText.includes('확인 중')), 'detail loaded');
  await shot('05-detail.png');
  assert.equal(await inspect(() => location.pathname), href);
  await inspect(() => history.back());
  await wait(() => inspect(() => location.pathname === '/my-reservations' && document.querySelectorAll('.my-reservation').length === 20), 'back to list');
  assert.ok((await inspect(() => location.search)).includes('role=organizer'));
  await shot('06-back.png');
  observations.push({ step: 'item -> detail -> back keeps tab/filter via URL', result: 'PASS', href: href.replace(/[0-9a-f-]{36}/, ':id') });
  passed = true;
} catch (e) {
  observations.push({ step: stage, result: 'FAIL', message: String(e?.message ?? e).slice(0, 500) });
  try { await shot('fail.png'); } catch {}
  process.exitCode = 1;
} finally {
  writeFileSync(output, JSON.stringify({ attempt, passed, viewport: '1440x900 light', observations, proxied }, null, 2));
  await browser?.close?.().catch(() => {});
}
console.log(JSON.stringify({ passed, observations }, null, 1));
