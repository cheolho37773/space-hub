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
const artifacts = join(root, 'qa/artifacts/B2');
const output = join(root, `qa/reports/B2/browser-${attempt}.json`);
assert.ok(!existsSync(output));
mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const p = manifest.targets.primary, member = manifest.roles.member;
const d = new Date(Date.now() + 20 * 86400000 + 32400000).toISOString().slice(0, 10);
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
  stage = 'create';
  const c = await api(`/api/spaces/${p.spaceId}/reservations`, 'POST', { title: 'B2 브라우저 합성', startAt: `${d}T10:00:00+09:00`, endAt: `${d}T10:30:00+09:00` }, { 'Idempotency-Key': randomUUID() });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const id = c.body.reservationId; created.push(id);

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

  stage = 'detail';
  await browser.send('Page.navigate', { url: `${baseUrl}/reservations/${id}` });
  await wait(() => hasButton('예약 변경'), 'edit button');
  assert.ok(await hasButton('예약 취소'));
  await shot('01-detail.png');
  observations.push({ step: 'detail shows 변경/취소 buttons', result: 'PASS' });

  stage = 'edit';
  await click('예약 변경');
  await wait(() => inspect(() => !!document.querySelector('dialog[open] form[aria-label="예약 변경"]') && !document.querySelector('dialog[open]').textContent.includes('공간 정보 조회 중')), 'edit dialog loaded');
  await wait(() => inspect(() => [...document.querySelectorAll('dialog[open] select')].some(s => [...s.options].some(o => o.textContent.startsWith('11:30')))), 'start options');
  await inspect(() => {
    const label = [...document.querySelectorAll('dialog label')].find(n => n.textContent === '시작 시간');
    const s = document.getElementById(label.htmlFor);
    const o = [...s.options].find(o => o.textContent.startsWith('11:30'));
    s.value = o.value; s.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(() => inspect(() => !document.querySelector('dialog[open] button[type=submit]').disabled), 'save enabled');
  await shot('02-edit-dialog.png');
  await click('변경 저장');
  await wait(() => inspect(() => document.body.innerText.includes('예약을 변경했습니다')), 'edit success notice');
  const afterEdit = await api(`/api/reservations/${id}`);
  assert.equal(new Date(afterEdit.body.startAt).toISOString(), new Date(`${d}T11:30:00+09:00`).toISOString());
  assert.equal(afterEdit.body.version, 2);
  await shot('03-after-edit.png');
  observations.push({ step: 'edit: start 10:00->11:30 saved via real PATCH, version 2, notice shown', result: 'PASS' });

  stage = 'cancel';
  await click('예약 취소');
  await wait(() => inspect(() => !!document.querySelector('dialog[open] form[aria-label="예약 취소"]')), 'cancel dialog');
  await inspect(() => document.querySelector('dialog[open] textarea').focus());
  await browser.send('Input.insertText', { text: '브라우저 QA 사유' });
  await wait(() => inspect(() => document.querySelector('dialog[open] textarea').value === '브라우저 QA 사유'), 'reason typed');
  await shot('04-cancel-dialog.png');
  await click('예약 취소 확정');
  await wait(() => inspect(() => document.body.innerText.includes('예약을 취소했습니다')), 'cancel success notice');
  await wait(async () => !(await hasButton('예약 변경')) && !(await hasButton('예약 취소')), 'buttons hidden');
  const t = await text();
  await shot('05-cancelled.png');
  const after = await api(`/api/reservations/${id}`);
  assert.equal(after.body.status, 'CANCELLED'); assert.equal(after.body.cancelReason, '브라우저 QA 사유'); assert.equal(after.body.editable, false);
  observations.push({ step: 'cancel with reason via real API; buttons hidden; status text shown', result: 'PASS', cancelledTextVisible: /취소/.test(t), reasonVisible: t.includes('브라우저 QA 사유') });
  assert.ok(/취소/.test(t));
  passed = true;
} catch (e) {
  observations.push({ step: stage, result: 'FAIL', message: String(e?.message ?? e).slice(0, 500) });
  try { await shot('fail.png'); } catch {}
  process.exitCode = 1;
} finally {
  writeFileSync(output, JSON.stringify({ attempt, passed, viewport: '1440x900 light', createdReservationIds: created, observations, proxied }, null, 2));
  await browser?.close?.().catch(() => {});
}
console.log(JSON.stringify({ passed, observations }, null, 1));
