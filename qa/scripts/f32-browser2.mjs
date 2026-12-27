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
let browser, db, closureOpen = false, stage = 'init', passed = false, role = 'admin', who = null;
const D = n => new Date(Date.now() + n * 86400000 + 32400000).toISOString().slice(0, 10);
const day = D(Number(process.env.DAYN ?? 18));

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
  const spaceRows = (await db.query(`SELECT s.id,s."floorId",s.name,s.type,s.capacity,s.guide,s.status,s.version,s."createdAt",s."updatedAt" FROM app.spaces s WHERE s.id=ANY($1::uuid[])`, [[p.spaceId, p.secondSpaceId, p.otherFloorSpaceId]])).rows;
  const spaceName = Object.fromEntries(spaceRows.map(r => [r.id, r.name]));
  const bRow = (await db.query(`SELECT id,name,address,"locationGuide","timeZone",status,version,"createdAt","updatedAt" FROM app.buildings WHERE id=$1`, [p.buildingId])).rows[0];
  const fRows = (await db.query(`SELECT id,"buildingId",name,"sortOrder",status,version,"createdAt","updatedAt" FROM app.floors WHERE id=ANY($1::uuid[]) ORDER BY "sortOrder"`, [[p.floorId, p.secondFloorId]])).rows;
  const iso = r => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() });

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
      if (url.pathname === '/api/admin/buildings') return fulfill(event, { items: [iso(bRow)], nextCursor: null });
      if (url.pathname === `/api/admin/buildings/${p.buildingId}/floors`) return fulfill(event, { items: fRows.map(iso), nextCursor: null });
      const sm = /^\/api\/admin\/buildings\/[^/]+\/floors\/([^/]+)\/spaces$/.exec(url.pathname);
      if (sm) return fulfill(event, { items: spaceRows.filter(r => r.floorId === sm[1]).map(r => ({ ...iso(r), buildingId: p.buildingId, amenities: [] })), nextCursor: null });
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


  // closure today on otherFloorSpace through the real operating API (fixture allow-list permits closures)
  const spBase = `/api/admin/buildings/${p.buildingId}/floors/${p.secondFloorId}/spaces/${p.otherFloorSpaceId}`;
  const pol = await api(`${spBase}/operating-policy`, 'admin'); assert.equal(pol.status, 200, JSON.stringify(pol.body));
  const polVer = pol.body.version ?? pol.body.policy?.version;
  const closeToday = await api(`${spBase}/closures/${D(0)}`, 'admin', 'PUT', { expectedVersion: polVer }); assert.equal(closeToday.status, 200, JSON.stringify(closeToday.body));
  closureOpen = true;

  stage = 'blocks-closed-today-group';
  await go('/admin/space-blocks');
  await wait(() => inspect(() => !!document.querySelector('form[aria-label="차단 만들기"] select')), 'form');
  await setByLabel('건물', p.buildingId);
  await wait(() => inspect(() => document.querySelectorAll('label.admin-check').length >= 3), 'spaces loaded');
  const labels = await inspect(() => [...document.querySelectorAll('label.admin-check')].map(l => l.textContent.trim()));
  observations.push({ step: 'space choices', labels });
  for (const id of [p.spaceId, p.secondSpaceId, p.otherFloorSpaceId]) assert.ok(labels.some(l => l.includes(spaceName[id])), 'space missing from choices: ' + spaceName[id] + (id === p.otherFloorSpaceId ? ' (closed today)' : ''));
  observations.push({ step: 'closed-today space is in the choice list', space: spaceName[p.otherFloorSpaceId], result: 'PASS' });
  await inspect(() => document.querySelectorAll('label.admin-check input').forEach(i => { if (!i.checked) i.click(); }));
  await setByLabel('시작 날짜', day); await setByLabel('시작 시각', '14:00');
  await setByLabel('종료 날짜', day); await setByLabel('종료 시각', '15:00');
  await setByLabel('차단 사유', 'B4 그룹 차단 사유');
  await click('미리보기');
  await wait(() => inspect(() => !!document.getElementById('preview-title')), 'preview');
  await shot('r2-01-preview.png');
  if (await inspect(() => !!document.querySelector('.admin-confirm input'))) {
    await inspect(() => document.querySelector('.admin-confirm input').click());
    await wait(() => inspect(() => ![...document.querySelectorAll('button')].find(b => b.textContent.includes('차단 생성'))?.disabled), 'create enabled');
  }
  await inspect(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('차단 생성') && !b.disabled).click());
  await wait(() => inspect(() => document.body.innerText.includes('차단을 만들었습니다')), 'created');
  const grp = (await db.query(`SELECT id,"groupId",status,"spaceId" FROM app.space_blocks WHERE "spaceId"=ANY($1::uuid[]) AND "startAt"=$2`, [[p.spaceId, p.secondSpaceId, p.otherFloorSpaceId], new Date(`${day}T14:00:00+09:00`)])).rows;
  assert.equal(grp.length, 3); assert.equal(new Set(grp.map(r => r.groupId)).size, 1); assert.ok(grp.every(r => r.status === 'ACTIVE'));
  observations.push({ step: '3-space group block created (DB: 3 ACTIVE, one groupId)', result: 'PASS' });
  await shot('r2-02-created.png');
  // release: the list shows the group; two-step confirm
  await wait(() => inspect(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === '그룹 전체 해제' && !b.disabled)), 'group release button');
  await shot('r2-03-list.png');
  await click('그룹 전체 해제');
  await wait(() => inspect(() => [...document.querySelectorAll('button')].some(b => b.textContent.includes('그룹 전체 해제 확인'))), 'confirm step');
  await click(await inspect(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('그룹 전체 해제 확인')).textContent.trim()));
  await wait(async () => (await db.query(`SELECT count(*)::int n FROM app.space_blocks WHERE "groupId"=$1 AND status='RELEASED'`, [grp[0].groupId])).rows[0].n === 3, 'all released in DB');
  await delay(500);
  await shot('r2-04-released.png');
  const txt = await text();
  observations.push({ step: 'group release -> 3 RELEASED', summaryText: txt.split('\n').filter(l => /해제/.test(l)).slice(0, 6), result: 'PASS' });

  // reopen the closed-today space for cleanup of the closure
  const pol2 = await api(`${spBase}/operating-policy`, 'admin');
  const reopen = await api(`${spBase}/closures/${D(0)}`, 'admin', 'DELETE', { expectedVersion: pol2.body.version ?? pol2.body.policy?.version });
  closureOpen = reopen.status !== 200;
  observations.push({ step: 'reopen closure', status: reopen.status });

  stage = 'seed-32';
  const days = [26, 27, 28, 29], slots = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30'];
  const from = D(26), to = D(29);
  let n = 0;
  for (const dn of days) for (const s of slots) {
    const [h, mm] = s.split(':'), end = mm === '00' ? `${h}:30` : `${String(Number(h) + 1).padStart(2, '0')}:00`;
    const r = await api(`/api/spaces/${p.spaceId}/reservations`, 'member', 'POST', { title: `B4R2-${String(++n).padStart(2, '0')}`, publicSummary: true, startAt: `${D(dn)}T${s}:00+09:00`, endAt: `${D(dn)}T${end}:00+09:00` }, { 'Idempotency-Key': randomUUID() });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  }
  const q = `/api/admin/reservations?buildingId=${p.buildingId}&from=${from}&to=${to}&status=all`;
  const pg1 = await api(q, 'admin'); assert.equal(pg1.body.items.length, 30); assert.ok(pg1.body.nextCursor);
  const pg2 = await api(`${q}&cursor=${encodeURIComponent(pg1.body.nextCursor)}`, 'admin'); assert.ok(pg2.body.items.length >= 2);
  const target = pg2.body.items.at(-1); assert.equal(target.title?.startsWith('B4R2-'), true, 'target title ' + target.title);
  observations.push({ step: 'seeded; target on page 2', title: target.title, page1: pg1.body.items.length, page2: pg2.body.items.length });

  stage = 'version-conflict';
  role = 'admin';
  await go(`/admin/reservations?buildingId=${p.buildingId}&from=${from}&to=${to}&status=all`);
  await wait(() => inspect(() => !!document.querySelector('.admin-list')), 'list');
  const moreBtn = () => inspect(() => [...document.querySelectorAll('button')].some(b => b.textContent.trim() === '더 보기' && !b.disabled));
  await wait(moreBtn, 'more button');
  assert.equal(await inspect(t => !document.querySelector(`button[aria-label*="${t}"]`), target.title), true, 'target must not be on page 1');
  await click('더 보기');
  await wait(() => inspect(t => !!document.querySelector(`button[aria-label*="${t}"][aria-label$="운영자 취소"]`), target.title), 'target on page 2');
  const lab = await inspect(t => document.querySelector(`button[aria-label*="${t}"][aria-label$="운영자 취소"]`).getAttribute('aria-label'), target.title);
  await clickAria(lab);
  await wait(() => inspect(() => !!document.querySelector('dialog[open] textarea')), 'dialog');
  const REASON = 'B4 사유 복원 확인 문구';
  await setField('dialog textarea', REASON);
  // another tab/API changes the version (organizer edits the title)
  const bump = await api(`/api/reservations/${target.id}`, 'member', 'PATCH', { version: target.version, title: target.title + '-edited' });
  assert.equal(bump.status, 200, JSON.stringify(bump.body));
  await shot('r2-05-dialog.png');
  await inspect(() => document.querySelector('dialog form').requestSubmit());
  await wait(() => inspect(() => !!document.querySelector('dialog[open] [role="alert"]')), 'conflict alert');
  const alertText = await inspect(() => document.querySelector('dialog[open] [role="alert"]').textContent);
  assert.ok(alertText.includes('다른 곳에서 예약이 변경되었습니다'), alertText);
  assert.ok(!/RESERVATION_VERSION_CONFLICT|409|version/i.test(alertText), 'neutral message must not leak codes: ' + alertText);
  assert.equal(await inspect(() => document.querySelector('dialog[open] textarea').value), REASON, 'reason kept while open');
  await shot('r2-06-conflict.png');
  observations.push({ step: 'version conflict -> neutral message', alertText, result: 'PASS' });
  await click('목록 새로 불러오기');
  await wait(() => inspect(() => !document.querySelector('dialog[open]')), 'dialog closed after reload');
  await wait(() => inspect(() => document.body.innerText.includes('더 보기로 찾아 다시 열면 입력한 사유가 복원됩니다')), 'missing notice');
  await shot('r2-07-notice.png');
  await wait(moreBtn, 'more again');
  await click('더 보기');
  await wait(() => inspect(t => !!document.querySelector(`button[aria-label*="${t}"][aria-label$="운영자 취소"]`), target.title), 'target again');
  const lab2 = await inspect(t => document.querySelector(`button[aria-label*="${t}"][aria-label$="운영자 취소"]`).getAttribute('aria-label'), target.title);
  await clickAria(lab2);
  await wait(() => inspect(() => !!document.querySelector('dialog[open] textarea')), 'dialog again');
  const restored = await inspect(() => document.querySelector('dialog[open] textarea').value);
  assert.equal(restored, REASON, 'reason restored on reopen');
  await shot('r2-08-restored.png');
  observations.push({ step: 'reopen same reservation -> reason restored', restored, result: 'PASS' });
  await click('닫기');
  const after = (await db.query(`SELECT status,version FROM app.reservations WHERE id=$1`, [target.id])).rows[0];
  assert.deepEqual([after.status, after.version], ['CONFIRMED', target.version + 1], 'no cancel happened');
  passed = true;
} catch (e) {
  observations.push({ step: stage, result: 'FAIL', message: String(e?.message ?? e).slice(0, 600) });
  try { await shot('r2-fail.png'); } catch {}
  process.exitCode = 1;
} finally {
  if (closureOpen) { try { const sp = `/api/admin/buildings/${p.buildingId}/floors/${p.secondFloorId}/spaces/${p.otherFloorSpaceId}`; const pl = await api(`${sp}/operating-policy`, 'admin'); await api(`${sp}/closures/${D(0)}`, 'admin', 'DELETE', { expectedVersion: pl.body.version ?? pl.body.policy?.version }); } catch {} }
  writeFileSync(output, JSON.stringify({ attempt, passed, viewport: '1440x900 light', observations, proxied }, null, 2));
  await browser?.close?.().catch(() => {});
  await db?.end?.().catch(() => {});
}
console.log(JSON.stringify({ passed, observations }, null, 1));
