import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f19Preview } from '../fixtures/f19-preview.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || only && !['workflow', 'errors', 'late'].includes(only)) throw new Error('Explicit F19 UI scope required');
const fixture = f19Preview();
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
let floorRows = structuredClone(fixture.floors);
let paginated = true;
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
  stage = 'input-ready-' + name;
  await wait(() => inspect(key => {
    const nodes = [...document.querySelectorAll(`[name="${key}"]`)];
    return nodes.length === 1 && !nodes[0].disabled && nodes[0].labels?.length === 1 && nodes[0].getClientRects().length;
  }, name));
  const type = await inspect(key => {
    const node = document.querySelector(`[name="${key}"]`);
    node.focus();
    window.__floorInput = { node, events: 0 };
    node.addEventListener('input', () => window.__floorInput.events++, { once: true });
    if (node.type !== 'number') node.select();
    return node.type;
  }, name);
  if (type === 'number') {
    await key('End', 'End', 35);
    const length = await inspect(key => document.querySelector(`[name="${key}"]`).value.length, name);
    for (let index = 0; index < length; index++) await key('Backspace', 'Backspace', 8);
  }
  check(await inspect(key => document.activeElement === document.querySelector(`[name="${key}"]`), name));
  stage = 'input-insert-' + name;
  await browser.send('Input.insertText', { text: value });
  stage = 'input-value-' + name;
  await wait(() => inspect((key, expected) => document.querySelector(`[name="${key}"]`)?.value === expected, name, value));
  check(await inspect(key => window.__floorInput.node === document.querySelector(`[name="${key}"]`) && window.__floorInput.events > 0, name));
  await inspect(() => { delete window.__floorInput; });
}
function body(request, expected) {
  const parsed = JSON.parse(request.postData ?? '{}');
  check(JSON.stringify(Object.keys(parsed).sort()) === JSON.stringify(Object.keys(expected).sort())
    && Object.entries(expected).every(([key, value]) => parsed[key] === value));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === current().csrfToken));
}
function response(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  counts.set(method + ' ' + path, count(path, method) + 1);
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
  if (path === prefix) return [200, { items: rows.filter(row => admin || row.status === 'ACTIVE')
    .map(row => admin ? row : fixture.publicBuilding(row)), nextCursor: null }];
  const building = rows.find(row => path.split('/').includes(row.id));
  check(!!building);
  if (!path.includes('/floors')) return [200, { building: admin ? building : fixture.publicBuilding(building),
    ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) }];
  if (method === 'GET') {
    if (mode === 'read-error') return [503, error('SERVICE_NOT_READY')];
    if (mode === 'empty' || building.id !== rows[0].id) return [200, { items: [], nextCursor: null }];
    check(url.searchParams.get('limit') === '20');
    const cursor = url.searchParams.get('cursor');
    check(!cursor || cursor === 'synthetic-floor-cursor');
    const page = paginated ? (cursor ? floorRows.slice(2) : floorRows.slice(0, 2)) : floorRows;
    return [200, { items: page.map(row => admin ? row : fixture.publicFloor(row)),
      nextCursor: paginated && !cursor && floorRows.length > 2 ? 'synthetic-floor-cursor' : null }];
  }
  check(admin && ['POST', 'PATCH'].includes(method));
  const parsed = JSON.parse(request.postData);
  if (method === 'POST') body(request, { name: parsed.name, sortOrder: parsed.sortOrder });
  else {
    const selected = floorRows.find(row => path.endsWith('/' + row.id));
    check(!!selected);
    body(request, { name: parsed.name, sortOrder: parsed.sortOrder, expectedVersion: selected.version });
  }
  if (mode === 'conflict') return [409, error('FLOOR_VERSION_CONFLICT')];
  if (mode === 'uncertain') return [503, error('SERVICE_NOT_READY')];
  if (mode === 'parent-change') return [409, error('BUILDING_STATE_CONFLICT')];
  paginated = false;
  let row;
  if (method === 'POST') {
    check(parsed.name === '새 합성 층' && parsed.sortOrder === 0);
    row = { ...fixture.floors[0], id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4', name: parsed.name, sortOrder: 0, version: 1 };
    floorRows.push(row);
  } else {
    row = floorRows.find(item => path.endsWith('/' + item.id));
    row.name = parsed.name; row.sortOrder = parsed.sortOrder; row.version++;
  }
  floorRows.sort((a, b) => a.sortOrder - b.sortOrder || a.id.localeCompare(b.id));
  return [method === 'POST' ? 201 : 200, { floor: { ...row } }];
}
async function reply(id, status, value) {
  await browser.send('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(value)).toString('base64') }) });
}
async function select(index = 1) {
  await pointer(`.building-list-row:nth-of-type(${index})`);
  await wait(() => inspect(name => document.querySelector('.building-detail-heading')?.textContent.includes(name), rows[index - 1].name));
}
const floorPath = (index = 0, admin = true) => (admin ? api : '/api/buildings') + '/' + rows[index].id + '/floors';
async function floorReady() {
  stage = 'floor-list-ready';
  await wait(() => inspect(() => !!document.querySelector('.floor-section')
    && [...document.querySelectorAll('.floor-section button')].find(node => node.textContent.trim() === '층 목록 새로고침')?.disabled === false));
}
async function floorsTab() { await tab('층'); await floorReady(); }
async function scenario(name, work) {
  if (only && only !== name) return;
  stage = name;
  await work();
  results.push({ scope: name, result: 'PASS' });
}
async function disposition() {
  const response = held;
  held = null;
  let accepted = true;
  try { await reply(response.requestId, ...response.value); } catch { accepted = false; }
  observations.push({ lateFulfillAccepted: accepted, actualCancellationAlreadyObserved: canceled.has(response.networkId),
    rejectedLateFulfillDoesNotProveDomDelivery: !accepted });
}
async function capture(width, selectedTheme, form = false) {
  stage = `geometry-${width}-${selectedTheme}`;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  if (await inspect(() => document.documentElement.dataset.theme) !== selectedTheme) await pointer('.theme-switch');
  const geometry = await inspect(() => {
    const section = document.querySelector('.floor-section');
    const list = document.querySelector('[aria-label="층 목록"]');
    const parent = section.getBoundingClientRect();
    return { viewport: innerWidth, noOverflow: document.documentElement.scrollWidth <= innerWidth,
      listInside: list.getBoundingClientRect().left >= parent.left && list.getBoundingClientRect().right <= parent.right + 1,
      rowsInside: [...list.children].every(node => node.scrollWidth <= node.clientWidth),
      controlsVisible: [...section.querySelectorAll('button')].filter(node => !node.disabled).every(node => node.getBoundingClientRect().width > 0),
      longPlainName: [...list.querySelectorAll('strong')].some(node => node.textContent.includes('<img')) && !list.querySelector('img'),
      theme: document.documentElement.dataset.theme };
  });
  observations.push({ geometry, form });
  check(geometry.viewport === width && geometry.noOverflow && geometry.listInside && geometry.rowsInside && geometry.controlsVisible
    && geometry.longPlainName && geometry.theme === selectedTheme);
  await inspect(async () => {
    await document.fonts.ready;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (node.textContent.includes('@')) node.parentElement.style.visibility = 'hidden';
  });
  check(await inspect(values => values.every(value => !document.body.innerText.includes(value))
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password')
    && [...document.querySelectorAll('input,textarea')].every(node => !node.value || ['floorName', 'sortOrder'].includes(node.name)), fixture.privateValues));
  const clip = await inspect(() => { const rect = document.querySelector('.building-workspace').getBoundingClientRect();
    return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height, scale: 1 }; });
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip });
  const file = `floors-${attempt}-${width}-${selectedTheme}.png`;
  writeFileSync(new URL('../artifacts/F19/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticOnly: true, emailMasked: true, secretsAbsent: true, form });
}
try {
  mkdirSync(new URL('../artifacts/F19/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F19/', import.meta.url).pathname, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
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
  await scenario('workflow', async () => {
    await go(); await select();
    check(count(floorPath()) === 0);
    holdPath = floorPath();
    await inspect(() => document.querySelector('[role=tab][aria-selected=true]').focus());
    await key('ArrowRight', 'ArrowRight', 39); await key('ArrowRight', 'ArrowRight', 39);
    await wait(() => !!held);
    check(await inspect(() => document.activeElement?.textContent === '층'
      && document.querySelector('[role=tablist]').querySelectorAll('[role=tab]').length === 5
      && document.querySelectorAll('[role=tab][tabindex="0"]').length === 1
      && document.body.innerText.includes('층 목록을 불러오고 있습니다…')
      && !document.body.innerText.includes('등록된 층이 없습니다.')));
    await reply(held.requestId, ...held.value); held = null; await floorReady();
    check(count(floorPath()) === 1 && await inspect(() => document.querySelectorAll('.floor-list-item').length === 2));
    await button('층 더 보기'); await floorReady();
    check(await inspect(() => document.querySelectorAll('.floor-list-item').length === 3));
    const before = count(floorPath());
    await tab('기본 정보'); await floorsTab();
    check(count(floorPath()) === before + 1);
    await button('층 목록 새로고침'); await floorReady();
    check(count(floorPath()) === before + 2);
    await pointer('.floor-list-item:first-child button');
    check(await inspect(() => document.querySelectorAll('.floor-form').length === 1
      && document.activeElement?.name === 'floorName' && !document.querySelector('.floor-form [name=id],.floor-form [name=buildingId],.floor-form [name=version]')
      && document.querySelector('[name=floorName]').maxLength === -1));
    await fill('sortOrder', '30');
    const target = floorPath() + '/' + fixture.floors[0].id;
    const patches = count(target, 'PATCH');
    await button('층 정보 저장'); await floorReady();
    await wait(() => inspect(() => document.body.innerText.includes('층 정보를 저장했습니다.')));
    check(count(target, 'PATCH') === patches + 1 && await inspect(names =>
      [...document.querySelectorAll('.floor-list-item strong')].every((node, index) => node.textContent === names[index]), floorRows.map(row => row.name)));
    await button('층 등록');
    const posts = count(floorPath(), 'POST');
    await button('층 등록 확정');
    check(count(floorPath(), 'POST') === posts && await inspect(() => !document.querySelector('[name=floorName]').checkValidity()));
    await fill('floorName', '새 합성 층');
    await button('층 등록 확정'); await floorReady();
    await wait(() => inspect(() => document.body.innerText.includes('층을 등록했습니다.') && !document.querySelector('.floor-form')));
    check(count(floorPath(), 'POST') === posts + 1);
    await capture(1440, 'light');
    await pointer('.floor-list-item:first-child button');
    await capture(1440, 'dark', true); await capture(360, 'light', true);
    await button('층 입력 취소'); await capture(360, 'dark');
    observations.push({ nativeFloorTabKeyboard: true, firstGetOnceAndReentryGet: true, opaqueCursorAndServerOrder: true,
      exactPatchAndCreateOnce: true, emptyNameNativeValidationNoPost: true, singleFormAndCancel: true });
  });
  await scenario('errors', async () => {
    mode = 'empty'; await go(); await select(); await floorsTab();
    check(await inspect(() => document.body.innerText.includes('등록된 층이 없습니다.')));
    mode = 'read-error'; await button('층 목록 새로고침'); await floorReady();
    check(await inspect(() => !!document.querySelector('.floor-section [role=status]')
      && document.body.innerText.includes('층 정보를 확인할 수 없습니다.') && !document.body.innerText.includes('등록된 층이 없습니다.')));
    for (const failure of ['conflict', 'uncertain', 'parent-change']) {
      mode = 'normal'; await button('층 목록 새로고침'); await floorReady();
      await pointer('.floor-list-item:first-child button');
      mode = failure;
      const selected = floorRows[0]; const path = floorPath() + '/' + selected.id;
      const before = count(path, 'PATCH');
      await button('층 정보 저장'); await floorReady();
      check(count(path, 'PATCH') === before + 1 && await inspect(() =>
        !!document.querySelector('.floor-section [role=alert]') && document.body.innerText.includes('자동으로 다시 제출하지 않습니다.')
        && [...document.querySelectorAll('.floor-section button')].find(node => node.textContent.trim() === '층 등록')?.disabled));
      mode = 'normal'; await button('층 목록 새로고침'); await floorReady();
      check(count(path, 'PATCH') === before + 1);
      if (failure === 'parent-change') check(await inspect(() =>
        document.body.innerText.includes('층 목록만 새로고쳐서는 변경할 수 없습니다.')
        && [...document.querySelectorAll('.floor-section button')].find(node => node.textContent.trim() === '층 등록')?.disabled));
    }
    mode = 'normal'; await go(); await select(2); await floorsTab();
    check(await inspect(() => document.body.innerText.includes('운영 중지된 건물의 층은 조회만 가능합니다.')
      && [...document.querySelectorAll('.floor-section button')].find(node => node.textContent.trim() === '층 등록')?.disabled));
    await go('/admin/buildings', 'stale'); await select(); await floorsTab();
    check(await inspect(() => document.body.innerText.includes('층 변경 전 계정 보안에서')
      && [...document.querySelectorAll('.floor-section button')].find(node => node.textContent.trim() === '층 등록')?.disabled));
    await go('/buildings', 'member'); await select(); await floorsTab();
    check(await inspect(() => document.querySelector('[aria-label="건물 안내 영역"]').querySelectorAll('[role=tab]').length === 2
      && !document.querySelector('.floor-section button[aria-label$="층 수정"],.floor-section small,.floor-form')
      && ![...document.querySelectorAll('.floor-section button')].some(node => node.textContent.trim() === '층 등록')));
    observations.push({ emptyErrorDistinct: true, conflictAnd503NoAutomaticRetry: true,
      parentChangedSurvivesFloorReload: true, inactiveAndStaleReadOnly: true, publicTwoTabsReadOnly: true });
  });
  await scenario('late', async () => {
    mode = 'normal'; await go(); await select();
    holdPath = floorPath(); await tab('층'); await wait(() => !!held);
    const first = held.networkId;
    await select(3); await wait(() => canceled.has(first));
    await floorsTab();
    check(await inspect(() => document.body.innerText.includes('등록된 층이 없습니다.') && !document.querySelector('.floor-form')));
    await disposition();
    await select(); await floorsTab(); await button('층 등록'); await fill('floorName', '새 합성 층');
    holdPath = floorPath(); await button('층 등록 확정'); await wait(() => !!held);
    const second = held.networkId; const previousLogout = logout204; const previousAnon = anonymousReads;
    await pointer('.account-trigger'); await pointer('.account-menu-logout');
    await wait(() => logout204 === previousLogout + 1 && anonymousReads > previousAnon);
    await wait(() => inspect(() => !document.querySelector('.account-trigger') && !!document.querySelector('a[href="/login"]')));
    await wait(() => canceled.has(second));
    await go('/login', 'anonymous'); await fill('email', fixture.states.other.user.email);
    await fill('password', fixture.newPassword); await button('로그인');
    await wait(() => inspect(name => document.querySelector('.account-trigger')?.textContent.includes(name), fixture.states.other.user.name));
    await disposition();
    check(await inspect(() => !document.querySelector('.floor-form,.floor-section,[name=floorName]')
      && localStorage.length <= 1 && Object.keys(localStorage).every(key => key === 'space-hub.theme') && sessionStorage.length === 0));
    observations.push({ actualBuildingGetAndAccountWriteCancellation: true, logout204AndAnonymousReady: true,
      otherAccountNoPriorFloorEditor: true, onlyThemeEnumPersisted: true });
  });
  check(!blocked && !fixtureFault && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): ([A-Za-z.]+)$/.exec(failure?.message ?? '');
  observations.push({ failureStage: stage, cdpMethod: cdp?.[2] ?? null, cdpTimeout: cdp?.[1] === 'timeout',
    classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT' : failure?.message === 'SAFE_EVALUATION'
      ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
  if (browser) try { observations.push({ readiness: await inspect(() => ({
    floorSection: !!document.querySelector('.floor-section'), rows: document.querySelectorAll('.floor-list-item').length,
    form: !!document.querySelector('.floor-form'), inputEnabled: document.querySelector('[name=floorName]')?.disabled === false,
    account: !!document.querySelector('.account-trigger'), tabs: document.querySelectorAll('[role=tab]').length
  })) }); } catch {}
  results.push({ result: 'FAIL', stage });
} finally {
  if (browser) await browser.close();
  const report = { feature: 'F19', scope: only ?? 'all-ui', attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0,
    result: process.exitCode ? 'FAIL' : 'PASS', results, observations, captures, blocked, fixtureFault, realApiWrites: 0, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F19/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F19/browser-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
