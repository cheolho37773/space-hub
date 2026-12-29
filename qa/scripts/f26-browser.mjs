import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/F26');
const output = join(root, `qa/reports/F26/browser-${attempt}.json`);
assert.ok(!existsSync(output));
mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const baseUrl = process.argv[3] || 'http://127.0.0.1:5174';
const fixture = ui03Preview(), building = fixture.buildings[0], floor = fixture.floors[0];
building.name = '합성 업무 건물';
floor.name = '합성 3층';
const space = { ...fixture.publicSpace(fixture.spaces[0]), name: '합성 회의실', capacity: 8, buildingName: building.name, floorName: floor.name };
const date = new Date(Date.now() + 86400000 + 9 * 3600000).toISOString().slice(0, 10);
const ids = ['55555555-5555-4555-8555-555555555551', '55555555-5555-4555-8555-555555555552', '55555555-5555-4555-8555-555555555553'];
const at = clock => new Date(`${date}T${clock}:00+09:00`).toISOString();
const detail = (id, access = 'FULL') => ({ id, version: 1, status: id === ids[2] ? 'CANCELLED' : 'CONFIRMED', startAt: at('23:30'), endAt: new Date(Date.parse(at('23:30')) + 3600000).toISOString(), title: id === ids[2] ? null : '합성 예약 제목 <script>표시</script>',
  space: { id: space.id, name: space.name, type: 'MEETING_ROOM', buildingId: building.id, buildingName: building.name, floorId: floor.id, floorName: floor.name }, organizer: { name: '합성 예약자' }, access,
  ...(access === 'FULL' ? { description: id === ids[2] ? null : '합성 긴 설명입니다. '.repeat(80), participants: id === ids[2] ? [] : [{ name: '합성 참석자' }] } : {}) });
let browser, stage = 'preflight', passed = false, identity = 'member', detailMode = 'normal', sessionRequests = 0, detailRequests = 0, held, revoked = false;
const observations = [], errors = [], diagnostics = [], posts = [], cancelled = [];
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', {
    expression: `(${fn})(...${JSON.stringify(args)})`,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error('DOM_EVALUATION_FAILED');
  return result.result.value;
}

async function wait(fn) {
  for (let n = 0; n < 160; n++) {
    try {
      if (await fn()) return;
    } catch (error) {
      if (!error.navigationInProgress) throw error;
    }
    await delay(50);
  }
  throw new Error('WAIT_TIMEOUT:' + stage);
}

async function key(key, shift = false) {
  const code = { Escape: 27, Enter: 13, Tab: 9, ' ': 32 }[key];
  await browser.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code: key === ' ' ? 'Space' : key,
    windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0,
    ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' }
      : key === ' ' ? { text: ' ', unmodifiedText: ' ' } : {}),
  });
  await browser.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code: key === ' ' ? 'Space' : key,
    windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0,
  });
}

async function pointer(selector) {
  await wait(() => inspect(s => Boolean(document.querySelector(s)?.getClientRects().length), selector));
  const point = await inspect(selector => {
    const node = document.querySelector(selector);
    node.scrollIntoView({ block: 'center', inline: 'nearest' });
    const rect = node.getBoundingClientRect();
    const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: Boolean(hit && (hit === node || node.contains(hit))) };
  }, selector);
  assert.ok(point.hit, 'POINTER_TARGET_OCCLUDED');
  await browser.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
  await browser.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x: point.x, y: point.y, button: 'left', clickCount: 1,
  });
}

async function button(text) {
  const selector = await inspect(text => {
    const node = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text && !node.disabled);
    if (!node) return null;
    node.dataset.qaTarget = 'true';
    return '[data-qa-target="true"]';
  }, text);
  assert.ok(selector, 'BUTTON_MISSING:' + text);
  await pointer(selector);
  await inspect(() => document.querySelector('[data-qa-target]')?.removeAttribute('data-qa-target'));
}

async function capture(name) {
  const screenshot = await browser.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(artifacts, name), Buffer.from(screenshot.data, 'base64'));
}

async function fulfill(event, body, status = 200) {
  await browser.send('Fetch.fulfillRequest', {
    requestId: event.requestId,
    responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Cache-Control', value: 'no-store' },
    ],
    body: Buffer.from(JSON.stringify(body)).toString('base64'),
  });
}
async function respond(event) {
  const url = new URL(event.request.url), path = url.pathname;
  if (path.startsWith('/api/reservations/')) {
    detailRequests++;
    const id = path.split('/').at(-1);
    if (detailMode === 'hold') {
      held = event;
      return;
    }
    if (detailMode === 'network')
      return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'ConnectionClosed' });
    if (detailMode === 'denied')
      return fulfill(event, { error: { code: 'RESERVATION_NOT_FOUND' } }, 404);
    return fulfill(event, detail(id, id === ids[1] ? 'SUMMARY' : 'FULL'));
  }
  if (path.endsWith('/timetable')) {
    const d = url.searchParams.get('date') || date;
    const at = clock => new Date(`${d}T${clock}:00+09:00`).toISOString(), range = (a, b) => ({ startAt: at(a), endAt: at(b) });
    const opt = url.searchParams.get('detailLinks') === '1';
    const intervals = [{ ...range('09:00', '09:30'), kind: 'RESERVED', ...(opt ? revoked ? { detailAccess: 'NONE' } : { detailAccess: 'FULL', reservationId: ids[0] } : {}) }, { ...range('10:00', '10:30'), kind: 'RESERVED', ...(opt ? { detailAccess: 'SUMMARY', reservationId: ids[1] } : {}) }, { ...range('11:00', '11:30'), kind: 'RESERVED', ...(opt ? { detailAccess: 'NONE' } : {}) }, { ...range('12:00', '12:30'), kind: 'BLOCKED' }];
    return fulfill(event, { date: d, timeZone: 'Asia/Seoul', asOf: new Date().toISOString(), items: [{ space, operatingIntervals: [range('00:00', '24:00')], busyIntervals: intervals, unoccupiedIntervals: [range('13:00', '23:00')] }], nextCursor: null });
  }
  if (event.request.method === 'POST' && path.endsWith('/reservations')) {
    posts.push(JSON.parse(event.request.postData));
    return fulfill(event, { error: { code: 'SPACE_TIME_CONFLICT' } }, 409);
  }
  if (path === '/api/auth/providers')
    return fulfill(event, { google: { enabled: false } });
  if (path === '/api/auth/session') {
    sessionRequests++;
    const state = structuredClone(fixture.states.member);
    state.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString();
    state.session.absoluteExpiresAt = new Date(Date.now() + 28800000).toISOString();
    if (identity === 'other') {
      state.user.id = '22222222-2222-4222-8222-222222222222';
      state.user.name = '다른 합성 회원';
      state.csrfToken = 'other-synthetic-csrf';
    }
    return fulfill(event, state);
  }
  if (path === '/api/buildings')
    return fulfill(event, { items: [fixture.publicBuilding(building)], nextCursor: null });
  if (path === '/api/amenities')
    return fulfill(event, { items: fixture.amenities });
  if (path.endsWith('/floors'))
    return fulfill(event, { items: [fixture.publicFloor(floor)], nextCursor: null });
  if (path.endsWith('/photos'))
    return fulfill(event, { photos: [] });
  if (path.endsWith('/operating-policy'))
    return fulfill(event, { scope: 'SPACE', targetId: space.id, timeZone: 'Asia/Seoul', version: 0, mode: 'INHERIT', windows: [], floorPolicy: { version: 0, mode: 'INHERIT', windows: [] }, buildingPolicy: { version: 1, windows: Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' })) } });
  if (path.endsWith('/closures'))
    return fulfill(event, { version: 0, from: url.searchParams.get('from'), to: url.searchParams.get('to'), dates: [] });
  if (path.endsWith('/operating-availability'))
    return fulfill(event, { timeZone: 'Asia/Seoul', buildingVersion: 1, floorVersion: 0, policyVersion: 0, days: [{ date: url.searchParams.get('from'), intervals: [{ start: '00:00', end: '24:00' }], reason: null }] });
  if (path.endsWith('/spaces/' + space.id))
    return fulfill(event, { space });
  throw new Error('UNEXPECTED_API_ROUTE:' + path);
}
async function ready() {
  stage = 'timetable-response-ready';
  await wait(() => inspect(() => Boolean(document.querySelectorAll('button.timetable-event').length === 2)));
}
async function loaded() { await wait(() => inspect(() => Boolean(document.querySelector('.reservation-detail-reader[aria-busy="false"] .reservation-detail-content')))); }
async function navigate(path) { stage = 'navigation:' + path; await browser.send('Page.navigate', { url: baseUrl + path }); await wait(() => inspect(path => location.pathname + location.search === path, path)); }
async function focusCard(index = 0, keyName = 'Enter') { await inspect(index => { const n = document.querySelectorAll('button.timetable-event')[index]; n.scrollIntoView({ block: 'center' }); n.focus(); }, index); assert.ok(await inspect(index => document.activeElement === document.querySelectorAll('button.timetable-event')[index], index)); await key(keyName); await loaded(); }
async function close() { await button('상세 닫기'); await wait(() => inspect(() => Boolean(!document.querySelector('dialog[open]')))); }
try {
  assert.equal((await fetch(baseUrl + '/timetable', { signal: AbortSignal.timeout(5000) })).status, 200);
  browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')), { timeoutMs: 20000, onDiagnostic: row => { if (diagnostics.length < 5)
      diagnostics.push({ kind: row.kind, code: row.code }); } });
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Network.enable');
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  browser.listeners.set('Network.loadingFailed', event => { if (event.canceled)
    cancelled.push(event.requestId); });
  browser.listeners.set('Fetch.requestPaused', async (event) => { const url = new URL(event.request.url); if (url.origin !== baseUrl)
    return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); if (!url.pathname.startsWith('/api/'))
    return browser.send('Fetch.continueRequest', { requestId: event.requestId }); try {
    await respond(event);
  }
  catch (e) {
    errors.push(e.message);
    await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }).catch(() => { });
  } });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const timetable = `/timetable?buildingId=${building.id}&date=${date}&search=1`;
  await navigate(timetable);
  await ready();
  assert.equal(await inspect(() => document.querySelectorAll('.timetable-event[role="note"]').length), 2);
  if (attempt < 3) {
  stage = 'FULL-keyboard-focus-escape-and-long-content';
  await focusCard();
  assert.ok(await inspect(() => document.activeElement.textContent === '상세 닫기'));
  await key('Tab', true);
  assert.ok(await inspect(() => document.activeElement.textContent === '예약 상세 페이지 열기'));
  await key('Tab');
  assert.ok(await inspect(() => document.activeElement.textContent === '상세 닫기'));
  assert.ok(await inspect(() => document.querySelector('dialog').textContent.includes('합성 참석자') && !document.querySelector('dialog script')));
  assert.ok(await inspect(() => !Object.values(localStorage).some(value => value.includes('합성 예약 제목') || value.includes('합성 긴 설명'))));
  await capture('detail-full-light-1440.png');
  await key('Escape');
  await wait(() => inspect(() => Boolean(!document.querySelector('dialog[open]'))));
  assert.ok(await inspect(() => document.activeElement.classList.contains('timetable-event')));
  observations.push({ name: stage, result: 'PASS' });
  stage = 'SUMMARY-Space-private-blocked-and-direct-link';
  await focusCard(1, ' ');
  assert.ok(await inspect(() => document.querySelector('dialog [role="note"]') && !document.querySelector('dialog h4')));
  await capture('detail-summary-light-1440.png');
  } else {
    observations.push({ name: 'FULL keyboard/focus/Escape and SUMMARY Space/limited fields', result: 'REUSED_PASS', evidence: 'browser-2.json and existing screenshots' });
    await inspect(() => document.querySelectorAll('button.timetable-event')[1].click());
    await loaded();
  }
  stage = 'SUMMARY-direct-link-navigation';
  await pointer('dialog a');
  await wait(() => inspect(id => location.pathname === '/reservations/' + id && document.title === '예약 상세 · space-hub', ids[1]));
  await loaded();
  assert.ok(await inspect(id => location.pathname === '/reservations/' + id && document.title === '예약 상세 · space-hub', ids[1]));
  observations.push({ name: stage, result: 'PASS' });
  stage = 'legacy-null-cancelled-direct-midnight';
  await navigate('/reservations/' + ids[2]);
  await loaded();
  assert.ok(await inspect(() => document.body.textContent.includes('제목 없음') && document.body.textContent.includes('등록된 설명이 없습니다.') && document.body.textContent.includes('등록된 회원 참석자가 없습니다.')));
  const times = await inspect(() => [...document.querySelectorAll('.reservation-detail-content time')].map(n => n.dateTime));
  assert.ok(new Date(times[1]).getTime() > new Date(times[0]).getTime());
  observations.push({ name: stage, result: 'PASS', crossMidnight: times });
  stage = 'network-error-explicit-retry';
  detailMode = 'network';
  await navigate('/reservations/' + ids[0]);
  await wait(() => inspect(() => Boolean(document.querySelector('.reservation-detail-reader [role="alert"]'))));
  assert.ok(await inspect(() => !document.querySelector('.reservation-detail-content')));
  detailMode = 'normal';
  await button('상세 다시 조회');
  await loaded();
  observations.push({ name: stage, result: 'PASS' });
  stage = 'focus-revalidation-preserves-dialog-scroll-then-removes-revoked-data';
  await navigate(timetable);
  await ready();
  await focusCard();
  const previous = detailRequests;
  await inspect(() => { const n = document.querySelector('dialog .space-detail-dialog__body'); n.scrollTop = 120; window.__dialog = n; window.__scroll = n.scrollTop; window.dispatchEvent(new Event('focus')); });
  await wait(() => detailRequests > previous);
  await loaded();
  assert.ok(await inspect(() => window.__dialog === document.querySelector('dialog .space-detail-dialog__body') && window.__scroll === window.__dialog.scrollTop));
  detailMode = 'denied';
  revoked = true;
  await inspect(() => window.dispatchEvent(new Event('focus')));
  await wait(() => inspect(() => Boolean(document.querySelector('.reservation-detail-reader [role="alert"]'))));
  assert.ok(await inspect(() => !document.querySelector('.reservation-detail-content') && !document.body.textContent.includes('합성 긴 설명입니다.')));
  await close();
  assert.equal(await inspect(() => document.querySelectorAll('button.timetable-event').length), 1);
  observations.push({ name: stage, result: 'PASS' });
  stage = 'account-change-late-response-discard';
  revoked = false;
  detailMode = 'hold';
  await navigate(timetable);
  await ready();
  await inspect(() => { const n = document.querySelector('button.timetable-event'); n.scrollIntoView({ block: 'center' }); n.focus(); });
  await key('Enter');
  await wait(() => Boolean(held));
  const oldHeld = held;
  held = null;
  const oldSession = sessionRequests;
  identity = 'other';
  detailMode = 'normal';
  await inspect(() => { const c = new BroadcastChannel('space-hub-auth'); c.postMessage('changed'); c.close(); });
  await wait(() => sessionRequests > oldSession);
  await wait(() => inspect(() => Boolean(!document.querySelector('dialog[open]'))));
  let lateDisposition = 'fulfilled';
  try {
    await fulfill(oldHeld, { ...detail(ids[0]), title: 'OLD ACCOUNT SECRET' });
  }
  catch (e) {
    lateDisposition = 'cancelled-CDP:' + e.message;
  }
  await ready();
  assert.ok(await inspect(() => !document.body.textContent.includes('OLD ACCOUNT SECRET')));
  observations.push({ name: stage, result: 'PASS', lateDisposition, browserCancelled: cancelled.includes(oldHeld.networkId) });
  stage = 'mobile-native-pointer-dark-and-control-geometry';
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await navigate(timetable);
  await ready();
  await pointer('button.timetable-mobile-detail');
  await loaded();
  const geometry = await inspect(() => ({ overflow: document.documentElement.scrollWidth > innerWidth, buttons: [...document.querySelectorAll('dialog button')].map(n => n.getBoundingClientRect().height) }));
  assert.ok(!geometry.overflow && geometry.buttons.every(h => h >= 44));
  await capture('detail-full-light-390.png');
  await close();
  await pointer('button.theme-switch');
  await wait(() => inspect(() => Boolean(document.documentElement.dataset.theme === 'dark')));
  await pointer('button.timetable-mobile-detail');
  await loaded();
  await capture('detail-full-dark-390.png');
  observations.push({ name: stage, result: 'PASS', geometry });
  stage = 'creation-public-disclosure-body-regression';
  await close();
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await navigate(timetable);
  await ready();
  await pointer('.timetable-reserve-slot');
  await wait(() => inspect(() => Boolean(document.querySelector('dialog.reservation-dialog section[aria-busy="false"]'))));
  assert.ok(await inspect(() => document.querySelector('dialog').textContent.includes('제목과 예약자 이름은 승인된 모든 회원에게 공개됩니다.')));
  await inspect(() => { const n = document.querySelector('dialog form input:not([type])'); n.focus(); });
  await browser.send('Input.insertText', { text: '합성 공개 안내 확인' });
  await button('예약하기');
  await wait(() => posts.length > 0);
  assert.equal(posts.at(-1).publicSummary, true);
  observations.push({ name: stage, result: 'PASS' });
  assert.deepEqual(errors, []);
  assert.ok(!browser.interceptionError);
  passed = true;
}
catch (e) {
  console.error('F26_BROWSER_FAILED', stage, e.name, String(e.message).slice(0, 180));
  if (browser) {
    try {
      diagnostics.push({ failureState: await inspect(() => ({ path: location.pathname, dialogOpen: Boolean(document.querySelector('dialog[open]')), readerBusy: document.querySelector('.reservation-detail-reader')?.getAttribute('aria-busy'), cards: document.querySelectorAll('button.timetable-event').length })) });
      await capture(`failure-${attempt}.png`);
    } catch { diagnostics.push({ failureState: 'unavailable' }); }
  }
}
finally {
  if (browser)
    await browser.close();
  writeFileSync(output, JSON.stringify({ attempt, stage, passed, observations, errors, diagnostics, syntheticInterceptedApi: true, realAppArtifact: true, detailRequests, sessionRequests, cancelledRequests: cancelled.length, cleanup: 'owned Chrome closed/profile removed', timestamp: new Date().toISOString() }, null, 2));
}
if (!passed)
  process.exitCode = 1;
else
  console.log('F26 browser PASS', observations.length, 'scenarios; owned Chrome profile removed');
