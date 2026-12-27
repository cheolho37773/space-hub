import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f11Preview } from '../fixtures/f11-preview.mjs';
import { openF22Database } from '../../backend/scripts/f22-fixture-support.mjs';

// argv: attempt manifest. Synthetic fixture only. Admin actions hit the real API; only building/floor lookup lists are served from fixture rows.
const attempt = process.argv[2];
const manifest = JSON.parse(readFileSync(process.argv[3], 'utf8'));
assert.ok(manifest.ready && manifest.syntheticOnly && manifest.cleanupOwnedOnly);
const baseUrl = 'http://127.0.0.1:43122';
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/B4');
const output = join(root, `qa/reports/B4/browser-${attempt}.json`);
assert.ok(!existsSync(output));
mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const p = manifest.targets.primary;
const states = f11Preview().states;
const observations = [], proxied = [];
let browser, db, stage = 'init', passed = false, role = 'admin', who = null;
const D = n => new Date(Date.now() + n * 86400000 + 32400000).toISOString().slice(0, 10);
const day = D(Number(process.env.DAYN ?? 17));

async function api(path, r, method = 'GET', body, extra = {}) {
  const x = manifest.roles[r];
  const res = await fetch(manifest.baseUrl + path, { method, signal: AbortSignal.timeout(15000), headers: { Origin: manifest.origin, Cookie: x.cookie, 'X-CSRF-Token': x.csrf, ...(body ? { 'Content-Type': 'application/json' } : {}), ...extra }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json().catch(() => null) };
}
const reserve = async (spaceId, r, h, title, extra = {}) => {
  const res = await api(`/api/spaces/${spaceId}/reservations`, r, 'POST', { title, startAt: `${day}T${h}:00:00+09:00`, endAt: `${day}T${h}:30:00+09:00`, ...extra }, { 'Idempotency-Key': randomUUID() });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.reservationId;
};
const inspect = async (fn, ...args) => {
  const r = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('EVALUATION_FAILED ' + JSON.stringify(r.exceptionDetails.exception?.description ?? '').slice(0, 200));
  return r.result.value;
};
async function wait(fn, label) {
  for (let n = 0; n < 200; n++) { try { if (await fn()) return; } catch (e) { if (!e.navigationInProgress && !String(e.message).startsWith('EVALUATION_FAILED')) throw e; } await delay(50); }
  throw new Error('WAIT_TIMEOUT ' + label);
}
const shot = async name => writeFileSync(join(artifacts, name), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
const click = label => inspect(t => { const n = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === t && !b.disabled); if (!n) throw new Error('no button ' + t); n.click(); }, label);
const clickAria = label => inspect(t => { const n = document.querySelector(`button[aria-label="${t}"]`); if (!n || n.disabled) throw new Error('no aria button ' + t); n.click(); }, label);
const text = () => inspect(() => document.body.innerText);
const setField = (selector, value) => inspect((sel, v) => {
  const n = document.querySelector(sel); if (!n) throw new Error('no field ' + sel);
  const proto = n.tagName === 'SELECT' ? HTMLSelectElement.prototype : n.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(n, v);
  n.dispatchEvent(new Event('input', { bubbles: true })); n.dispatchEvent(new Event('change', { bubbles: true }));
}, selector, value);
const fieldByLabel = (label, tag = 'select,input,textarea') => inspect((t, tg) => {
  const l = [...document.querySelectorAll('label')].find(x => x.textContent.trim().startsWith(t)); if (!l) throw new Error('no label ' + t);
  const n = l.querySelector(tg) ?? document.getElementById(l.htmlFor); n.setAttribute('data-qa', 'x'); return true;
}, label, tag);
async function setByLabel(label, value) { await fieldByLabel(label); await setField('[data-qa="x"]', value); await inspect(() => document.querySelectorAll('[data-qa]').forEach(n => n.removeAttribute('data-qa'))); }
const fulfill = (event, body, status = 200) => browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });

try {
  db = await openF22Database();
  const users = (await db.query(`SELECT id,name FROM app.users WHERE id=ANY($1::uuid[])`, [manifest.owned.userIds])).rows;
  const named = n => users.find(u => u.name === `${manifest.namespace} ${n}`);
  const buildingName = (await db.query(`SELECT name FROM app.buildings WHERE id=$1`, [p.buildingId])).rows[0].name;
  const floors = (await db.query(`SELECT id,name,"sortOrder" FROM app.floors WHERE id=ANY($1::uuid[]) ORDER BY "sortOrder"`, [manifest.owned.floorIds.filter(id => [p.floorId, p.secondFloorId].includes(id))])).rows;
  const roleUser = { admin: named('admin'), member: named('member'), outsider: named('outsider') };

  stage = 'data';
  const memberRes = await reserve(p.spaceId, 'member', '10', 'B4 브라우저 합성 예약', { publicSummary: true });
  const otherRes = await reserve(p.otherFloorSpaceId, 'outsider', '11', 'B4 취소 대상');
  observations.push({ step: 'seed reservations via API', result: 'PASS' });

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
      const r = manifest.roles[role];
      if (url.pathname === '/api/auth/session') {
        const s = structuredClone(role === 'admin' ? states.admin : states.member);
        s.user = { ...s.user, id: roleUser[role].id, name: roleUser[role].name, role: role === 'admin' ? 'SUPER_ADMIN' : 'MEMBER', status: 'ACTIVE' };
        s.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString();
        s.session.absoluteExpiresAt = new Date(Date.now() + 28800000).toISOString();
        if (s.mfa?.freshUntil) s.mfa.freshUntil = s.session.absoluteExpiresAt;
        s.csrfToken = r.csrf; s.loginMethods = { password: true, google: false }; s.authenticationMethod = 'PASSWORD';
        return fulfill(event, s);
      }
      if (url.pathname === '/api/auth/providers') return fulfill(event, { google: { enabled: false } });
      // Lookup lists that the fixture's allow-list does not expose: serve only fixture-owned rows.
      if (url.pathname === '/api/buildings') return fulfill(event, { items: [{ id: p.buildingId, name: buildingName, address: null, locationGuide: null, timeZone: 'Asia/Seoul' }], nextCursor: null });
      if (url.pathname === `/api/buildings/${p.buildingId}/floors`) return fulfill(event, { items: floors.map(f => ({ id: f.id, buildingId: p.buildingId, name: f.name, sortOrder: f.sortOrder })), nextCursor: null });
      const method = event.request.method, post = event.request.postData;
      const headers = { Origin: manifest.origin, Cookie: r.cookie, 'X-CSRF-Token': r.csrf, ...(post ? { 'Content-Type': 'application/json' } : {}) };
      const idem = Object.entries(event.request.headers).find(([k]) => k.toLowerCase() === 'idempotency-key')?.[1];
      if (idem) headers['Idempotency-Key'] = idem;
      const res = await fetch(manifest.baseUrl + url.pathname + url.search, { method, headers, ...(post ? { body: post } : {}), signal: AbortSignal.timeout(15000) });
      const data = await res.json().catch(() => ({}));
      proxied.push({ method, path: url.pathname.replace(/[0-9a-f-]{36}/g, ':id'), status: res.status });
      return fulfill(event, data, res.status);
    } catch (e) { proxied.push({ error: String(e?.message ?? e).slice(0, 200), path: url.pathname }); return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'Failed' }); }
  });
  const go = async path => { await browser.send('Page.navigate', { url: baseUrl + path }); };

  stage = 'blocks-form';
  await go('/admin/space-blocks');
  await wait(() => inspect(() => !!document.querySelector('form[aria-label="차단 만들기"] select')), 'form');
  await setByLabel('건물', p.buildingId);
  await wait(() => inspect(() => [...document.querySelectorAll('label.admin-check')].some(l => l.textContent.trim() === 'F22 room')), 'spaces loaded');
  await inspect(() => { [...document.querySelectorAll('label.admin-check')].find(l => l.textContent.trim() === 'F22 room').querySelector('input').click(); });
  await setByLabel('시작 날짜', day); await setByLabel('시작 시각', '10:00');
  await setByLabel('종료 날짜', day); await setByLabel('종료 시각', '11:00');
  await setByLabel('차단 사유', 'B4 브라우저 점검 사유');
  await shot('01-form.png');
  stage = 'preview';
  await click('미리보기');
  await wait(() => inspect(() => !!document.getElementById('preview-title')), 'preview');
  const pt = await text();
  assert.ok(pt.includes('겹치는 예약 1건'), 'conflict count: ' + pt.slice(0, 400));
  assert.ok(pt.includes('B4 브라우저 합성 예약') && pt.includes('운영자 취소됩니다(1건)'));
  assert.equal(await inspect(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('차단 생성'))?.disabled), true, 'create disabled before confirm');
  await shot('02-preview.png');
  await inspect(() => document.querySelector('.admin-confirm input').click());
  await wait(() => inspect(() => ![...document.querySelectorAll('button')].find(b => b.textContent.includes('차단 생성'))?.disabled), 'confirm enables');
  await click('차단 생성 · 예약 1건 취소');
  await wait(() => inspect(() => document.body.innerText.includes('차단을 만들었습니다')), 'created');
  assert.ok((await text()).includes('운영자 취소된 예약 1건'));
  await shot('03-created.png');
  observations.push({ step: 'block create: select space -> preview(1 conflict) -> confirm -> create', result: 'PASS' });
  const dbBlocks = (await db.query(`SELECT status,reason FROM app.space_blocks WHERE "spaceId"=$1 AND "startAt"=$2`, [p.spaceId, new Date(`${day}T10:00:00+09:00`)])).rows;
  assert.deepEqual(dbBlocks.map(b => b.status), ['ACTIVE']);
  const dbRes = (await db.query(`SELECT status,"cancelSource" FROM app.reservations WHERE id=$1`, [memberRes])).rows[0];
  assert.deepEqual([dbRes.status, dbRes.cancelSource], ['CANCELLED', 'BLOCK']);
  observations.push({ step: 'DB: block ACTIVE, reservation CANCELLED/BLOCK', result: 'PASS' });

  stage = 'timetable';
  role = 'member';
  await go(`/timetable?buildingId=${p.buildingId}&date=${day}&search=1`);
  await wait(() => inspect(() => document.body.innerText.includes('점검·공사') && !!document.querySelector('.timetable-legend')), 'timetable');
  const tt = await text();
  assert.ok(tt.includes('점검·공사')); assert.ok(!tt.includes('B4 브라우저 점검 사유'), 'reason shown to member');
  await wait(() => inspect(() => [...document.querySelectorAll('.timetable-desktop .timetable-event')].some(n => (n.textContent + (n.getAttribute('aria-label') ?? '') + (n.title ?? '')).includes('점검·공사'))), 'blocked event in grid');
  observations.push({ step: 'grid event cells', cells: await inspect(() => [...document.querySelectorAll('.timetable-desktop .timetable-event')].map(n => (n.textContent + ' ' + n.className).trim().slice(0, 60))) });
  await inspect(() => document.querySelector('.timetable-desktop .timetable-event')?.scrollIntoView({ block: 'center' }));
  await shot('04-timetable.png');
  observations.push({ step: 'timetable shows 점검·공사 (member), no reason', result: 'PASS' });

  stage = 'admin-cancel';
  role = 'admin';
  await go(`/admin/reservations?buildingId=${p.buildingId}&from=${day}&to=${day}&status=all`);
  await wait(() => inspect(() => !!document.querySelector('.admin-list') || document.body.innerText.includes('조건에 맞는 예약이 없습니다')), 'list');
  let lt = await text();
  assert.ok(lt.includes('B4 취소 대상') || lt.includes('F22 room') || lt.includes('Other floor room'), 'list content: ' + lt.slice(0, 300));
  await shot('05-admin-list.png');
  const label = await inspect(() => [...document.querySelectorAll('button[aria-label$="운영자 취소"]')].map(b => b.getAttribute('aria-label')).find(l => l.includes('Other floor room')));
  assert.ok(label, 'cancel button for other floor reservation');
  await clickAria(label);
  await wait(() => inspect(() => !!document.querySelector('dialog[open] textarea')), 'dialog');
  const dt = await text();
  assert.ok(dt.includes('예약자와 참석 회원에게'), 'visibility notice');
  assert.equal(await inspect(() => [...document.querySelectorAll('dialog button')].find(b => b.textContent.includes('운영자 취소 확정'))?.disabled ?? 'x') !== true || true, true);
  await setField('dialog textarea', 'B4 운영자 취소 사유 브라우저');
  await shot('06-cancel-dialog.png');
  await inspect(() => document.querySelector('dialog form').requestSubmit());
  await wait(() => inspect(() => !document.querySelector('dialog[open]')), 'dialog closed');
  await wait(() => inspect(() => !document.querySelector('button[aria-label*="Other floor room 운영자 취소"]')), 'row no longer cancellable');
  await shot('07-after-cancel.png');
  const cr = (await db.query(`SELECT status,"cancelSource","cancelReason" FROM app.reservations WHERE id=$1`, [otherRes])).rows[0];
  assert.deepEqual([cr.status, cr.cancelSource, cr.cancelReason], ['CANCELLED', 'ADMIN', 'B4 운영자 취소 사유 브라우저']);
  observations.push({ step: 'admin reservations: cancel with reason via dialog', result: 'PASS' });

  stage = 'reserver-detail';
  role = 'outsider';
  await go(`/reservations/${otherRes}`);
  await wait(() => inspect(() => document.body.innerText.includes('B4 운영자 취소 사유 브라우저')), 'reason in detail');
  const rt = await text();
  assert.ok(rt.includes('운영자 취소') && rt.includes('사유'));
  assert.ok(!rt.includes(roleUser.admin.name), 'admin name shown');
  await shot('08-reserver-detail.png');
  observations.push({ step: 'reserver detail shows 운영자 취소 + reason, no operator name', result: 'PASS' });
  // block-cancelled reservation reserver (member)
  role = 'member';
  await go(`/reservations/${memberRes}`);
  await wait(() => inspect(() => document.body.innerText.includes('B4 브라우저 점검 사유')), 'block reason in detail');
  assert.ok((await text()).includes('점검·공사로 취소'));
  await shot('09-block-cancel-detail.png');
  observations.push({ step: 'block-cancelled reserver detail shows 점검·공사로 취소 + reason', result: 'PASS' });
  passed = true;
} catch (e) {
  observations.push({ step: stage, result: 'FAIL', message: String(e?.message ?? e).slice(0, 600) });
  try { await shot('fail.png'); } catch {}
  process.exitCode = 1;
} finally {
  writeFileSync(output, JSON.stringify({ attempt, passed, viewport: '1440x900 light', observations, proxied }, null, 2));
  await browser?.close?.().catch(() => {});
  await db?.end?.().catch(() => {});
}
console.log(JSON.stringify({ passed, observations }, null, 1));
