import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f18Preview } from '../fixtures/f18-preview.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || only && !['workflow', 'errors', 'late', 'layout', 'remaining'].includes(only)) throw new Error('Explicit F18 UI scope required');
const fixture = f18Preview();
const check = value => assert.equal(Boolean(value), true);
const web = 'http://127.0.0.1:5174';
const api = '/api/admin/buildings';
const results = [];
const observations = [];
const captures = [];
const counts = new Map();
const canceled = new Set();
let browser;
let stage = 'browser';
let identity = 'admin';
let mode = 'normal';
let rows = structuredClone(fixture.buildings);
let holdPath;
let held;
let blocked = 0;
let fixtureFault = false;
let logout204 = 0;
let anonymousReads = 0;
let historyEmpty = false;
const current = () => fixture.states[identity];
const count = (path, method = 'GET') => counts.get(method + ' ' + path) ?? 0;
const error = code => ({ error: { code, message: '합성 오류' }, requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('SAFE_EVALUATION');
  return result.result.value;
}
async function wait(fn) {
  for (let index = 0; index < 180; index++) {
    try { if (await fn()) return; }
    catch (failure) { if (!failure.navigationInProgress) throw failure; }
    await delay(50);
  }
  throw new Error('SAFE_WAIT_TIMEOUT');
}
async function go(path = '/admin/buildings', as = 'admin', ready = true) {
  stage = 'navigate-' + path; identity = as;
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: web + path });
  await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), path));
  if (ready && path.endsWith('/buildings')) await listReady();
}
async function listReady() {
  stage = 'list-ready';
  await wait(() => inspect(() => !!document.querySelector('[aria-label="건물 목록"]')
    && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '목록 새로 확인')?.disabled === false));
}
async function pointer(selector, text = null) {
  stage = 'pointer-ready-' + (text ?? 'control');
  await wait(() => inspect((query, label) => [...document.querySelectorAll(query)].filter(node =>
    (label === null || node.textContent.trim() === label) && !node.disabled && node.getClientRects().length).length === 1, selector, text));
  const point = await inspect((query, label) => {
    const node = [...document.querySelectorAll(query)].find(node => label === null || node.textContent.trim() === label);
    node.scrollIntoView({ block: 'center' }); const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, selector, text);
  stage = 'pointer-click-' + (text ?? 'control');
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}
const button = text => pointer('button', text);
const tab = text => pointer('[role=tab]', text);
async function key(name, code, number, text) {
  const params = { key: name, code, windowsVirtualKeyCode: number };
  await browser.send('Input.dispatchKeyEvent', { ...params, type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text, unmodifiedText: text } : {}) });
  await browser.send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
}
async function fill(name, value) {
  stage = 'fill-ready-' + name;
  await wait(() => inspect(key => { const node = document.querySelector(`[name="${key}"]`);
    return node && !node.disabled && node.labels?.length === 1 && node.getClientRects().length; }, name));
  stage = 'fill-focus-' + name;
  check(await inspect(key => { const node = document.querySelector(`[name="${key}"]`);
    globalThis.__f18InputObservation = { target: node, events: 0 };
    node.addEventListener('input', () => { globalThis.__f18InputObservation.events++; }, { once: true });
    node.focus(); node.select();
    return document.activeElement === node && (node.selectionStart === null || node.selectionStart === 0 && node.selectionEnd === node.value.length); }, name));
  stage = 'fill-insert-' + name;
  await browser.send('Input.insertText', { text: value });
  const sample = () => inspect((key, expected) => {
    const node = document.querySelector(`[name="${key}"]`);
    return { exists: !!node, connected: !!node?.isConnected, enabled: node?.disabled === false,
      visible: !!node?.getClientRects().length, textType: node?.tagName === 'TEXTAREA' || ['text', 'email', 'password'].includes(node?.type),
      active: document.activeElement === node, sameElement: globalThis.__f18InputObservation.target === node,
      inputEvent: globalThis.__f18InputObservation.events > 0, empty: node?.value === '',
      valueLength: node?.value.length ?? -1, expectedLength: expected.length, valueMatches: node?.value === expected };
  }, name, value);
  const immediate = await sample();
  await inspect(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const afterFrame = await sample();
  stage = 'fill-value-settle-' + name;
  let settled = afterFrame;
  for (let index = 0; index < 20 && !settled.valueMatches; index++) { await delay(50); settled = await sample(); }
  observations.push({ input: name, immediate, afterFrame, settled, insertionCount: 1 });
  check(settled.valueMatches && settled.sameElement && settled.connected && settled.inputEvent);
  await inspect(() => { delete globalThis.__f18InputObservation; });
}
function body(request, expected) {
  const parsed = JSON.parse(request.postData ?? '{}');
  check(JSON.stringify(Object.keys(parsed).sort()) === JSON.stringify(Object.keys(expected).sort())
    && Object.entries(expected).every(([key, value]) => parsed[key] === value));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === current().csrfToken));
}
function response(request) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method;
  const key = method + ' ' + path; counts.set(key, (counts.get(key) ?? 0) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled: true } }];
  if (path === '/api/auth/session') { if (identity === 'anonymous') anonymousReads++; return [200, current()]; }
  if (path === '/api/auth/logout') { body(request, {}); identity = 'anonymous'; return [204, null]; }
  if (path === '/api/auth/login') {
    body(request, { email: fixture.states.other.user.email, password: fixture.newPassword });
    identity = 'other'; return [200, current()];
  }
  const admin = path.startsWith(api);
  const prefix = admin ? api : '/api/buildings';
  check(path.startsWith(prefix));
  if (method === 'GET') check(!request.postData);
  if (path === prefix && method === 'GET') {
    if (mode === 'read-error') return [503, error('SERVICE_NOT_READY')];
    if (mode === 'empty') return [200, { items: [], nextCursor: null }];
    check(url.searchParams.get('limit') === '20');
    check(admin ? ['ALL', 'ACTIVE', 'INACTIVE'].includes(url.searchParams.get('status')) : !url.searchParams.has('status'));
    const listed = rows.filter(row => admin || row.status === 'ACTIVE');
    return [200, { items: listed.map(row => admin ? row : fixture.publicBuilding(row)), nextCursor: null }];
  }
  if (path === prefix && method === 'POST') {
    body(request, { name: '새 합성 건물', address: null, locationGuide: null });
    if (mode === 'uncertain') return [503, error('SERVICE_NOT_READY')];
    const row = { ...fixture.buildings[0], id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', name: '새 합성 건물',
      address: null, locationGuide: null, status: 'ACTIVE', version: 1 };
    rows.push(row); return [201, { building: row }];
  }
  const row = rows.find(row => path.split('/').includes(row.id)); check(!!row);
  if (path.endsWith('/events')) {
    if (mode === 'history-error') return [503, error('SERVICE_NOT_READY')];
    return [200, { items: historyEmpty ? [] : fixture.events, nextCursor: null }];
  }
  if (method === 'GET') {
    if (mode === 'not-found') return [404, error('BUILDING_NOT_FOUND')];
    return [200, { building: admin ? row : fixture.publicBuilding(row), ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) }];
  }
  if (method === 'PATCH') {
    body(request, { name: row.name, address: null, locationGuide: row.locationGuide, expectedVersion: row.version });
    if (mode === 'conflict') { row.version++; return [409, error('BUILDING_VERSION_CONFLICT')]; }
    if (mode === 'uncertain') return [503, error('SERVICE_NOT_READY')];
    row.address = null; row.version++; return [200, { building: row }];
  }
  if (path.endsWith('/deactivate') && method === 'POST') {
    body(request, { expectedVersion: row.version, reason: fixture.reason.trim() });
    if (mode === 'uncertain') return [503, error('SERVICE_NOT_READY')];
    if (holdPath !== path) { row.status = 'INACTIVE'; row.version++; }
    return [200, { building: { ...row, status: 'INACTIVE', version: row.version + (holdPath === path ? 1 : 0) } }];
  }
  throw new Error('SAFE_UNREGISTERED_API');
}
async function reply(id, status, value) {
  await browser.send('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(value)).toString('base64') }) });
}
async function select(index = 0) {
  stage = 'select-building';
  await pointer(`.building-list-row:nth-of-type(${index + 1})`);
  await listReady();
  await wait(() => inspect(() => !!document.querySelector('.building-detail-heading h2')));
}
async function layout(width, capture = true) {
  stage = 'layout-' + width;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  const geometry = await inspect(() => {
    const [a, b] = [...document.querySelectorAll('.building-workspace > .auth-card')].map(node => node.getBoundingClientRect());
    return { width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth,
      topDifference: Math.abs(a.top - b.top), stacked: b.top >= a.bottom,
      fieldsUseDetailWidth: [...document.querySelectorAll('.building-fields > div')].every(node => node.clientWidth > b.width - 70) };
  });
  check(!geometry.overflow && geometry.fieldsUseDetailWidth && (width === 1440 ? geometry.topDifference <= 1 : geometry.stacked));
  observations.push({ layout: geometry });
  if (!capture) return;
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
    document.activeElement?.blur(); window.scrollTo(0, 0);
  }, current().user.email);
  check(await inspect(values => ![...document.querySelectorAll('input,textarea')].some(node => node.value)
    && !document.querySelector('.mfa-secret,.temporary-password,.recovery-code-list')
    && values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const metrics = await browser.send('Page.getLayoutMetrics');
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(2400, metrics.cssContentSize.height), scale: 1 } });
  const file = `building-${attempt}-${width}.png`;
  writeFileSync(new URL('../artifacts/F18/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticData: true, emailHidden: true, inputAndSecretValuesAbsent: true });
}
async function scenario(name, work) { if (only && only !== 'remaining' && only !== name) return; stage = name; await work(); results.push({ name, result: 'PASS' }); }
async function disposition() {
  stage = 'late-after-cancel'; check(held?.networkId && canceled.has(held.networkId)); let result;
  try { await reply(held.requestId, ...held.value); result = 'ACCEPTED_AFTER_CANCEL'; }
  catch (failure) { check(failure.message === 'CDP command failed: Fetch.fulfillRequest'); result = 'REJECTED_AFTER_CANCEL'; }
  observations.push({ actualCancel: true, lateDisposition: result }); held = null;
}
async function prepareTransition() {
  await tab('운영 상태'); await button('운영 중지 준비');
  check(await inspect(() => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '운영 중지 내용 확인')?.disabled === true));
  await fill('reason', fixture.reason); await button('운영 중지 내용 확인');
  check(await inspect(() => document.querySelector('[name=reason]')?.disabled === true));
}

async function createOnly() {
  stage = 'uncompleted-create';
  await button('새 건물 등록'); await fill('name', '새 합성 건물');
  check(await inspect(() => !document.querySelector('[aria-label="건물 등록"] [name=timeZone], [aria-label="건물 등록"] [name=status], [aria-label="건물 등록"] [name=version]')));
  const creates = count(api, 'POST'); await button('건물 등록 확정'); await listReady();
  await wait(() => inspect(() => document.body.innerText.includes('건물을 등록했습니다.') && !document.querySelector('[aria-label="건물 등록"]')));
  check(count(api, 'POST') === creates + 1);
}

async function badgeOnly(width) {
  stage = 'badge-only-' + width;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  const geometry = await inspect(() => [...document.querySelectorAll('.building-list-row > .badge,.building-detail-heading > .badge')].map(node => {
    const range = document.createRange(); range.selectNode(node.lastChild);
    return { textLines: range.getClientRects().length, noWrap: getComputedStyle(node).whiteSpace === 'nowrap',
      noShrink: getComputedStyle(node).flexShrink === '0', width: node.getBoundingClientRect().width };
  }));
  check(geometry.length === 3 && geometry.every(row => row.textLines === 1 && row.noWrap && row.noShrink));
  observations.push({ badgeWidth: width, geometry, previousCardGeometryReused: true });
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
  }, current().user.email);
  check(await inspect(values => ![...document.querySelectorAll('input,textarea')].some(node => node.value)
    && values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const clip = await inspect(() => { const rect = document.querySelector('.building-workspace').getBoundingClientRect();
    return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height, scale: 1 }; });
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  const file = `building-badge-${attempt}-${width}.png`;
  writeFileSync(new URL('../artifacts/F18/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticData: true, badgeImpactOnly: true, inputAndSecretValuesAbsent: true });
}

try {
  mkdirSync(new URL('../artifacts/F18/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F18/', import.meta.url).pathname, 'chrome-')));
  await browser.attach(); await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  browser.listeners.set('Network.loadingFailed', event => { if (event.canceled) canceled.add(event.requestId); });
  browser.listeners.set('Network.responseReceived', event => {
    if (new URL(event.response.url).pathname === '/api/auth/logout' && event.response.status === 204) logout204++;
  });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== web || !url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method)) {
      blocked++; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return;
    }
    if (!url.pathname.startsWith('/api/')) { await browser.send('Fetch.continueRequest', { requestId: event.requestId }); return; }
    let value;
    try { value = response(event.request); }
    catch { fixtureFault = true; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return; }
    if (holdPath === url.pathname) { held = { requestId: event.requestId, networkId: event.networkId, value }; holdPath = undefined; return; }
    await reply(event.requestId, ...value);
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  if (only === 'layout') await scenario('layout', async () => { await go(); await select(); await layout(1440); await layout(360); });
  await scenario('workflow', async () => {
    if (only === 'remaining') {
      await go(); await select(); await badgeOnly(1440); await badgeOnly(360);
      await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
      await createOnly();
      observations.push({ priorTabsEditTransitionAndCardGeometryReused: true, uncompletedCreateVerified: true });
      return;
    }
    holdPath = api; await go('/admin/buildings', 'admin', false); await wait(() => !!held);
    check(await inspect(() => document.body.innerText.includes('건물 정보를 확인하고 있습니다…') && !document.body.innerText.includes('검색 조건에 맞는 건물이 없습니다.')));
    await reply(held.requestId, ...held.value); held = null; await listReady(); await select();
    await layout(1440); await layout(360);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    check(await inspect(() => !document.querySelector('.building-detail input,.building-detail textarea')));
    await inspect(() => document.querySelector('[role=tab][aria-selected=true]').focus());
    await key('ArrowRight', 'ArrowRight', 39);
    check(await inspect(guide => document.querySelector('[role=tab][aria-selected=true]')?.textContent === '위치 안내'
      && document.querySelector('.building-tab-panel:not([hidden]) .building-plain-text')?.textContent === guide
      && !document.querySelector('.building-detail img'), rows[0].locationGuide));
    const eventPath = api + '/' + rows[0].id + '/events'; const before = count(eventPath);
    holdPath = eventPath; await key('End', 'End', 35); await wait(() => !!held);
    check(await inspect(() => document.body.innerText.includes('변경 이력을 불러오고 있습니다…')));
    await reply(held.requestId, ...held.value); held = null; await listReady();
    check(count(eventPath) === before + 1);
    check(await inspect(() => [...document.querySelectorAll('[role=tab]')].length === 4
      && [...document.querySelectorAll('[role=tab]')].filter(node => node.tabIndex === 0).length === 1
      && [...document.querySelectorAll('[role=tab]')].every(node => document.getElementById(node.getAttribute('aria-controls'))?.getAttribute('aria-labelledby') === node.id)));
    await inspect(() => document.querySelector('[role=tab][aria-selected=true]').focus());
    await key('Home', 'Home', 36);
    check(await inspect(() => document.activeElement?.textContent === '기본 정보' && document.activeElement.getAttribute('aria-selected') === 'true'));
    await key('End', 'End', 35);
    check(await inspect(() => document.activeElement?.textContent === '변경 이력' && document.activeElement.getAttribute('aria-selected') === 'true'));
    check(count(eventPath) === before + 1);
    await button('변경 이력 새로고침'); await listReady(); check(count(eventPath) === before + 2);
    check(await inspect(reason => [...document.querySelectorAll('.building-event .building-plain-text')].every(node => node.textContent === reason), fixture.reason));
    await tab('기본 정보'); await button('기본 정보 수정'); await fill('address', '');
    const patchBefore = count(api + '/' + rows[0].id, 'PATCH'); await button('건물 정보 저장'); await listReady();
    await wait(() => inspect(() => document.body.innerText.includes('건물 정보를 저장했습니다.')));
    check(count(api + '/' + rows[0].id, 'PATCH') === patchBefore + 1 && count(eventPath) === before + 2);
    await prepareTransition(); const transitionPath = api + '/' + rows[0].id + '/deactivate'; const changes = count(transitionPath, 'POST');
    await button('운영 중지 확정'); await listReady();
    await wait(() => inspect(() => document.body.innerText.includes('건물 운영을 중지했습니다.')));
    check(count(transitionPath, 'POST') === changes + 1);
    await createOnly();
    observations.push({ loadingDistinctFromEmpty: true, nativeFourTabsAndHomeEnd: true, firstHistoryGetAndCachedReentry: true,
      refreshExactlyOne: true, multilineMarkupPlainText: true, exactPatch201CreateAndTwoStepState: true, automaticWriteRetry: false });
  });
  await scenario('errors', async () => {
    rows = structuredClone(fixture.buildings); mode = 'empty'; await go();
    check(await inspect(() => document.body.innerText.includes('검색 조건에 맞는 건물이 없습니다.')));
    mode = 'read-error'; await button('목록 새로 확인'); await listReady();
    check(await inspect(() => document.body.innerText.includes('건물 서비스에 연결할 수 없습니다.') && !document.body.innerText.includes('검색 조건에 맞는 건물이 없습니다.')));
    mode = 'history-error'; await button('목록 새로 확인'); await listReady(); await select(); await tab('변경 이력'); await listReady();
    check(await inspect(() => !!document.querySelector('.building-tab-panel:not([hidden]) [role=alert]')));
    mode = 'normal'; historyEmpty = true; await button('변경 이력 새로고침'); await listReady();
    check(await inspect(() => document.body.innerText.includes('기록된 변경 이력이 없습니다.') && !document.querySelector('.building-tab-panel:not([hidden]) [role=alert]')));
    historyEmpty = false; await tab('기본 정보'); await button('기본 정보 수정'); await fill('address', '');
    mode = 'conflict'; const beforePatch = count(api + '/' + rows[0].id, 'PATCH'); await button('건물 정보 저장'); await listReady();
    check(await inspect(() => document.body.innerText.includes('다른 작업에서 건물이 변경되었습니다.')));
    check(count(api + '/' + rows[0].id, 'PATCH') === beforePatch + 1);
    mode = 'uncertain'; await button('기본 정보 수정'); await fill('address', '');
    const beforeUncertain = count(api + '/' + rows[0].id, 'PATCH'); await button('건물 정보 저장'); await listReady();
    check(await inspect(() => document.body.innerText.includes('처리 결과를 먼저 확인하세요')
      && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '새 건물 등록')?.disabled === true));
    check(count(api + '/' + rows[0].id, 'PATCH') === beforeUncertain + 1);
    mode = 'normal'; await go('/admin/buildings', 'stale'); await select();
    check(await inspect(() => document.body.innerText.includes('건물 변경 전 추가 인증이 필요합니다')
      && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '기본 정보 수정')?.disabled === true));
    await go('/buildings', 'member'); await select();
    check(await inspect(() => !document.querySelector('[role=tablist],select[name=status],.building-event')
      && ![...document.querySelectorAll('button')].some(node => node.textContent.trim() === '새 건물 등록')
      && document.body.innerText.includes('한국 표준시')));
    await fill('q', '%_\\'); await button('건물 검색'); await listReady();
    mode = 'not-found'; await pointer('.building-list-row:nth-of-type(1)'); await listReady();
    check(await inspect(() => document.body.innerText.includes('건물을 찾을 수 없습니다.')));
    observations.push({ emptyReadErrorAnd404Distinct: true, historyErrorRefreshEmpty: true, conflictAndUncertainNoRetry: true,
      staleMfaReadsButNoWrite: true, memberOnlyMinimalPublicView: true });
  });
  await scenario('late', async () => {
    mode = 'normal'; rows = structuredClone(fixture.buildings); await go();
    holdPath = api + '/' + rows[0].id; await pointer('.building-list-row:nth-of-type(1)'); await wait(() => !!held);
    const first = held.networkId; await pointer('a.brand'); await wait(() => canceled.has(first)); await disposition();
    await go(); await select(); await prepareTransition();
    holdPath = api + '/' + rows[0].id + '/deactivate'; await button('운영 중지 확정'); await wait(() => !!held);
    const second = held.networkId; const previousLogout = logout204; const previousAnon = anonymousReads;
    await button('로그아웃');
    await wait(() => inspect(() => !document.querySelector('.current-user') && !!document.querySelector('a[href="/login"]')));
    check(logout204 === previousLogout + 1 && anonymousReads > previousAnon); await wait(() => canceled.has(second));
    await go('/login', 'anonymous'); await fill('email', fixture.states.other.user.email); await fill('password', fixture.newPassword); await button('로그인');
    await wait(() => inspect(name => document.querySelector('.current-user')?.innerText.includes(name), fixture.states.other.user.name));
    await disposition(); await go('/buildings', 'other');
    check(await inspect(reason => !document.querySelector('[aria-label="건물 상태 변경 확인"],.building-event,[role=tablist]')
      && !document.body.innerText.includes(reason) && localStorage.length === 0 && sessionStorage.length === 0, fixture.reason));
    observations.push({ detailAndWriteActuallyCanceled: true, logout204AnonymousReadyThenOtherMember: true,
      oldAdminReasonEditorAndHistoryAbsent: true, storageEmpty: true });
  });
  check(!blocked && !fixtureFault && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): ([A-Za-z.]+)$/.exec(failure?.message ?? '');
  observations.push({ failureStage: stage, cdpMethod: cdp?.[2] ?? null, cdpTimeout: cdp?.[1] === 'timeout',
    classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT' : failure?.message === 'SAFE_EVALUATION'
      ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
  if (browser) try { observations.push({ readiness: await inspect(() => ({
    buildingPage: !!document.querySelector('.building-page'), listRows: document.querySelectorAll('.building-list-row').length,
    selected: !!document.querySelector('.building-detail-heading'), tabs: document.querySelectorAll('[role=tab]').length,
    transition: !!document.querySelector('[name=reason]'), currentUser: !!document.querySelector('.current-user'),
    storageEmpty: localStorage.length === 0 && sessionStorage.length === 0
  })) }); } catch {}
  results.push({ result: 'FAIL', stage });
} finally {
  if (browser) await browser.close();
  const report = { feature: 'F18', scope: only ?? 'all-ui', attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0,
    results, observations, captures, blocked, fixtureFault, realApiWrites: 0, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F18/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F18/browser-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized); console.log(serialized);
}
