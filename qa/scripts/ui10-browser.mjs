import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]); assert.ok([1, 2, 3].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/UI10');
const output = join(root, `qa/reports/UI10/browser-${attempt}.json`);
assert.ok(!existsSync(output)); mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const fixture = ui03Preview(), building = fixture.buildings[0], floor = fixture.floors[0];
building.name = '합성 업무 건물'; floor.name = '합성 3층';
const space = { ...fixture.publicSpace(fixture.spaces[0]), name: '합성 회의실', capacity: 8,
  guide: '공간 이용 안내입니다. 사용 후 정리하고 다음 사용자를 배려해 주세요. '.repeat(20), buildingName: building.name, floorName: floor.name };
const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
let browser, stage = 'prepare', passed = false, requestCount = 0, mode = 'normal', held, identity = 'member';
let denySession = false;
const errors = [], observations = [], diagnostics = [];
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('EVALUATION_FAILED');
  return result.result.value;
}
async function wait(fn) {
  for (let n = 0; n < 150; n++) {
    try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
    await delay(50);
  }
  throw new Error('WAIT_TIMEOUT');
}
async function pointer(selector) {
  await wait(() => inspect(selector => !!document.querySelector(selector)?.getClientRects().length, selector));
  const point = await inspect(selector => {
    const node = document.querySelector(selector); node.scrollIntoView({ block: 'nearest' });
    const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, selector);
  await mouse(point.x, point.y);
}
async function mouse(x, y) {
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
async function key(key, shift = false) {
  const code = key === 'Escape' ? 27 : 9;
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
}
async function open() {
  await pointer('.discovery-results button[aria-haspopup="dialog"]');
  await wait(() => inspect(() => Boolean(document.querySelector('dialog[open] .operating-result'))
    && Boolean(document.querySelector('dialog[open] .space-photos')?.textContent.includes('등록된 사진이 없습니다.'))));
  assert.ok(await inspect(() => document.querySelector('dialog[open]').contains(document.activeElement)));
}
async function closed() {
  await wait(() => inspect(() => !document.querySelector('dialog[open]') && document.activeElement === document.querySelector('.discovery-results button[aria-haspopup="dialog"]')));
  assert.ok(await inspect(() => document.activeElement === document.querySelector('.discovery-results button[aria-haspopup="dialog"]')));
}
async function capture(name) { writeFileSync(join(artifacts, name), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
async function fulfill(event, body, status = 200) {
  await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
async function respond(event) {
  const url = new URL(event.request.url), path = url.pathname;
  assert.equal(event.request.method, 'GET');
  if (path === '/api/auth/providers') return fulfill(event, { google: { enabled: false } });
  if (path === '/api/auth/session') {
    if (denySession) return fulfill(event, { error: { code: 'SESSION_REQUIRED' } }, 401);
    const state = structuredClone(fixture.states[identity]);
    if (state.session) { state.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString(); state.session.absoluteExpiresAt = new Date(Date.now() + 28800000).toISOString(); }
    return fulfill(event, state);
  }
  if (path === '/api/buildings') return fulfill(event, { items: [fixture.publicBuilding(building)], nextCursor: null });
  if (path === '/api/amenities') return fulfill(event, { items: fixture.amenities });
  if (path === `/api/buildings/${building.id}/floors`) return fulfill(event, { items: [fixture.publicFloor(floor)], nextCursor: null });
  if (path.endsWith('/spaces/search')) {
    requestCount++;
    if (mode === 'hold') { held = event; return; }
    if (mode === 'error') return fulfill(event, { error: { code: 'SERVICE_NOT_READY' } }, 503);
    if (mode === 'empty') return fulfill(event, { items: [], nextCursor: null, date, availabilityScope: 'OPERATING_POLICY_ONLY' });
    if (mode === 'scan' && !url.searchParams.has('cursor')) return fulfill(event, { items: [], nextCursor: 'synthetic-next', date, availabilityScope: 'OPERATING_POLICY_ONLY' });
    const row = { ...space, name: url.searchParams.get('capacity') === '7' ? '최신 조건 회의실' : space.name };
    return fulfill(event, { items: [row], nextCursor: null, date, availabilityScope: 'OPERATING_POLICY_ONLY' });
  }
  if (path === `/api/buildings/${building.id}/floors/${space.floorId}/spaces/${space.id}`) return fulfill(event, { space: fixture.publicSpace(space) });
  if (path.endsWith('/photos')) return fulfill(event, { photos: [] });
  if (path.endsWith('/operating-policy')) return fulfill(event, { scope: 'SPACE', targetId: space.id, timeZone: 'Asia/Seoul', version: 0, mode: 'INHERIT', windows: [], floorPolicy: { version: 0, mode: 'INHERIT', windows: [] }, buildingPolicy: { version: 1, windows: Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' })) } });
  if (path.endsWith('/closures')) return fulfill(event, { version: 0, from: url.searchParams.get('from'), to: url.searchParams.get('to'), dates: [] });
  if (path.endsWith('/operating-availability')) return fulfill(event, { timeZone: 'Asia/Seoul', buildingVersion: 1, floorVersion: 0, policyVersion: 0, days: [{ date: url.searchParams.get('from'), intervals: [{ start: '00:00', end: '24:00' }], reason: null }] });
  throw new Error('UNEXPECTED_API_ROUTE:' + path);
}
try {
  stage = 'web-preflight';
  const response = await fetch('http://127.0.0.1:43122/spaces', { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200); assert.ok((await response.text()).includes('id="root"'));
  browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')), { timeoutMs: 20000, onDiagnostic: row => { if (diagnostics.length < 8) diagnostics.push(row); } });
  await browser.attach(); await browser.send('Page.enable'); await browser.send('Runtime.enable');
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== 'http://127.0.0.1:43122') return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    if (!url.pathname.startsWith('/api/')) return browser.send('Fetch.continueRequest', { requestId: event.requestId });
    try { await respond(event); } catch (error) { errors.push(error.message); await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }).catch(() => {}); }
  });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: `http://127.0.0.1:43122/spaces?buildingId=${building.id}&date=${date}&capacity=4&search=1` });
  stage = 'modal-open-and-readonly-detail';
  await wait(() => inspect(() => !!document.querySelector('.discovery-results button[aria-haspopup="dialog"]')));
  const originalUrl = await inspect(() => location.href);
  const beforeBody = await inspect(() => document.body.style.overflow);
  await open();
  assert.ok(await inspect(() => document.querySelector('dialog').matches(':modal') && document.body.style.overflow === 'hidden'));
  assert.ok(await inspect(() => document.querySelector('dialog').textContent.includes('최대 8명') && document.querySelector('dialog').textContent.includes('합성 3층')));
  await pointer('.space-detail-dialog h2'); assert.ok(await inspect(() => !!document.querySelector('dialog[open]')));
  await capture('detail-light-1440.png');
  observations.push('native modal, complete readonly detail, internal click retained');
  stage = 'focus-trap-and-internal-scroll';
  await inspect(() => document.querySelector('.space-detail-dialog__header button').focus());
  await key('Tab', true);
  assert.ok(await inspect(() => document.querySelector('dialog').contains(document.activeElement)));
  await key('Tab');
  assert.ok(await inspect(() => document.activeElement === document.querySelector('.space-detail-dialog__header button')));
  const backgroundScroll = await inspect(() => scrollY);
  await inspect(() => { const body = document.querySelector('.space-detail-dialog__body'); body.scrollTop = body.scrollHeight; });
  assert.ok(await inspect(() => document.querySelector('.space-detail-dialog__body').scrollTop > 0));
  assert.equal(await inspect(() => scrollY), backgroundScroll);
  const closeRect = await inspect(() => { const r = document.querySelector('.space-detail-dialog__header button').getBoundingClientRect(); return { top: r.top, bottom: r.bottom, height: innerHeight }; });
  assert.ok(closeRect.top >= 0 && closeRect.bottom <= closeRect.height);
  await pointer('.space-detail-dialog__header button'); await closed();
  assert.equal(await inspect(() => document.body.style.overflow), beforeBody);
  assert.equal(await inspect(() => location.href), originalUrl);
  assert.equal(requestCount, 1);
  observations.push('Tab/Shift+Tab contained, internal scroll, header visible, focus/filters/results restored');
  stage = 'escape-and-backdrop';
  await open(); await key('Escape'); await closed();
  await open(); await mouse(4, 4); await closed();
  assert.equal(requestCount, 1);
  observations.push('Escape and actual backdrop close, reopen, search not repeated');
  stage = 'actual-theme-and-mobile';
  if (await inspect(() => document.documentElement.dataset.theme !== 'dark')) await pointer('.theme-switch');
  assert.equal(await inspect(() => document.documentElement.dataset.theme), 'dark');
  assert.equal(await inspect(() => getComputedStyle(document.documentElement).backgroundColor), 'rgb(18, 21, 29)');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await open();
  assert.ok(await inspect(() => { const d = document.querySelector('dialog'), r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && d.scrollWidth <= d.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
  await capture('detail-dark-390.png');
  await pointer('.space-detail-dialog__header button'); await closed();
  observations.push('actual theme button + root background, 390px modal bounds/no overflow');
  stage = 'auth-change-clears-modal';
  await open(); denySession = true;
  await inspect(() => window.dispatchEvent(new Event('focus')));
  await wait(() => inspect(() => !document.querySelector('dialog[open]') && !document.querySelector('.discovery-results article')));
  assert.equal(await inspect(() => document.body.style.overflow), beforeBody);
  observations.push('real session rejection unmounts modal and restores body');
  assert.deepEqual(errors, []); assert.ok(!browser.interceptionError); passed = true;
} catch (error) {
  console.error('UI10_BROWSER_FAILED', stage, error.message, error.protocolMessage ?? '');
  observations.push({ failure: error.message, protocolMessage: error.protocolMessage ?? null });
  if (browser) await capture(`failure-${attempt}.png`).catch(() => {});
} finally {
  if (browser) await browser.close();
  writeFileSync(join(artifacts, `diagnostic-${attempt}.json`), JSON.stringify(diagnostics), { mode: 0o600 });
  writeFileSync(output, JSON.stringify({ attempt, stage, status: passed ? 'PASS' : 'FAIL', observations, errors, apiForwarded: 0, databaseWrites: 0, date: new Date().toISOString() }, null, 2));
}
if (!passed) process.exitCode = 1; else console.log('UI10 modal browser: PASS;', observations.length, 'scenarios');
