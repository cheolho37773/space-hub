import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f20Preview } from '../fixtures/f20-preview.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
const approvedFourth = attempt === '4' && only === 'remaining';
const approvedFifth = attempt === '5' && only === 'capture-mobile-dialog';
if ((!/^[123]$/.test(attempt ?? '') && !approvedFourth && !approvedFifth) || only && !['workflow', 'deletion', 'errors', 'late', 'remaining', 'capture-mobile-dialog'].includes(only)) throw new Error('Explicit F20 UI scope required');
const fixture = f20Preview();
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
let spaceRows = structuredClone(fixture.spaces);
const tokens = new Map();
let tokenIndex = 0;
let lastPreview;
const current = () => fixture.states[identity];
const count = (path, method = 'GET') => counts.get(method + ' ' + path) ?? 0;
const error = code => ({ error: { code, message: '합성 오류' }, requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) {
    const kind = result.exceptionDetails.exception?.className;
    observations.push({ evaluationException: ['TypeError', 'ReferenceError', 'DOMException', 'Error'].includes(kind) ? kind : 'OTHER' });
    throw new Error('SAFE_EVALUATION');
  }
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
async function key(name, code, number, text, modifiers = 0) {
  const params = { key: name, code, windowsVirtualKeyCode: number, modifiers };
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
    && Object.entries(expected).every(([key, value]) => JSON.stringify(parsed[key]) === JSON.stringify(value)));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === current().csrfToken));
}
function previewValue(building, floor) {
  const selectedSpaces = spaceRows.filter(row => row.buildingId === building.id && (!floor || row.floorId === floor.id));
  const impact = { buildings: floor ? 0 : 1, floors: floor ? 1 : floorRows.length,
    spaces: selectedSpaces.length, spaceAmenityLinks: selectedSpaces.reduce((sum, row) => sum + row.amenities.length, 0),
    buildingEvents: floor ? 0 : 1, floorEvents: floor ? 1 : floorRows.length,
    spaceEvents: selectedSpaces.length, hasRelatedData: true };
  const target = floor ?? building;
  const confirmationToken = fixture.remember('qa-only-deletion-confirmation-' + (++tokenIndex));
  const value = { target: { kind: floor ? 'FLOOR' : 'BUILDING', id: target.id, name: target.name, version: target.version },
    impact, confirmationToken, expiresAt: new Date(Date.now() + 300000).toISOString() };
  tokens.set(confirmationToken, { buildingId: building.id, floorId: floor?.id });
  lastPreview = value;
  return value;
}
function response(request) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method;
  counts.set(method + ' ' + path, count(path, method) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled: true } }];
  if (path === '/api/auth/session') { if (identity === 'anonymous') anonymousReads++; return [200, current()]; }
  if (path === '/api/auth/logout') { body(request, {}); identity = 'anonymous'; return [204, null]; }
  if (path === '/api/auth/login') {
    body(request, { email: fixture.states.other.user.email, password: fixture.newPassword });
    identity = 'other'; return [200, current()];
  }
  if (path === '/api/amenities') return [200, { items: fixture.amenities }];
  const admin = path.startsWith(api); const prefix = admin ? api : '/api/buildings';
  check(path.startsWith(prefix));
  if (method === 'GET') check(!request.postData);
  if (path === prefix) return [200, { items: rows.filter(row => admin || row.status === 'ACTIVE')
    .map(row => admin ? row : fixture.publicBuilding(row)), nextCursor: null }];
  const building = rows.find(row => path.split('/').includes(row.id)); check(!!building);
  const floor = floorRows.find(row => path.split('/').includes(row.id));
  if (path.endsWith('/deletion-preview')) return mode === 'preview-error' ? [503, error('SERVICE_NOT_READY')] : [200, previewValue(building, floor)];
  if (method === 'DELETE') {
    const input = JSON.parse(request.postData); body(request, { confirmationToken: input.confirmationToken });
    const token = tokens.get(input.confirmationToken);
    check(token?.buildingId === building.id && token.floorId === floor?.id);
    if (mode === 'delete-stale') return [409, error('DELETE_PREVIEW_STALE')];
    if (mode === 'delete-lost') return [503, error('SERVICE_NOT_READY')];
    if (floor) {
      floorRows = floorRows.filter(row => row.id !== floor.id);
      spaceRows = spaceRows.filter(row => row.floorId !== floor.id);
    } else {
      rows = rows.filter(row => row.id !== building.id);
      floorRows = []; spaceRows = [];
    }
    return [204, null];
  }
  if (path.endsWith('/floors')) return [200, { items: floorRows.map(row => ({ ...row, buildingId: building.id }))
    .map(row => admin ? row : fixture.publicFloor(row)), nextCursor: null }];
  if (!path.includes('/spaces')) return [200, { building: admin ? building : fixture.publicBuilding(building),
    ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) }];
  check(!!floor);
  const selected = spaceRows.find(row => path.split('/').includes(row.id));
  if (method === 'GET') {
    if (mode === 'space-read-error') return [503, error('SERVICE_NOT_READY')];
    if (selected) return [200, { space: admin ? selected : fixture.publicSpace(selected) }];
    const status = url.searchParams.get('status');
    check(admin ? ['ALL', 'ACTIVE', 'INACTIVE'].includes(status) : !status);
    let list = spaceRows.filter(row => row.buildingId === building.id && row.floorId === floor.id
      && (admin ? status === 'ALL' || row.status === status : row.status === 'ACTIVE'));
    if (mode === 'space-empty') list = [];
    return [200, { items: list.map(row => admin ? row : fixture.publicSpace(row)), nextCursor: null }];
  }
  check(admin && ['POST', 'PATCH'].includes(method));
  if (mode === 'space-conflict') return [409, error('SPACE_VERSION_CONFLICT')];
  if (mode === 'space-lost') return [503, error('SERVICE_NOT_READY')];
  if (mode === 'parent-change') return [409, error('BUILDING_STATE_CONFLICT')];
  const input = JSON.parse(request.postData);
  if (path.endsWith('/deactivate') || path.endsWith('/reactivate')) {
    body(request, { expectedVersion: selected.version, reason: fixture.reason.trim() });
    selected.status = path.endsWith('/deactivate') ? 'INACTIVE' : 'ACTIVE'; selected.version++;
    return [200, { space: { ...selected } }];
  }
  body(request, { name: input.name, type: input.type, capacity: input.capacity, guide: input.guide, amenityIds: input.amenityIds,
    ...(selected ? { expectedVersion: selected.version } : {}) });
  check(input.amenityIds.every(id => fixture.amenities.some(row => row.id === id)));
  let changed = selected;
  if (!changed) {
    changed = { ...fixture.spaces[0], id: 'ffffffff-ffff-4fff-8fff-fffffffffff3', buildingId: building.id,
      floorId: floor.id, status: 'ACTIVE', version: 1 };
    spaceRows.push(changed);
  } else changed.version++;
  Object.assign(changed, { name: input.name, type: input.type, capacity: input.capacity, guide: input.guide,
    amenities: input.amenityIds.map(id => fixture.shortAmenity(fixture.amenities.find(row => row.id === id))) });
  return [selected ? 200 : 201, { space: { ...changed } }];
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
const spacePath = () => api + '/' + rows[0].id + '/floors/' + floorRows[0].id + '/spaces';
async function selectValue(name, value) {
  stage = 'select-options-' + name;
  const expected = await inspect((name, value) => {
    const node = document.querySelector(`select[name="${name}"]`);
    return { ready: !!node && !node.disabled, index: [...node.options].findIndex(row => row.value === value),
      count: node.options.length };
  }, name, value);
  check(expected.ready && expected.index >= 0);
  stage = 'select-synthetic-change-' + name;
  const applied = await inspect((name, value) => {
    const node = document.querySelector(`select[name="${name}"]`);
    let changed = 0;
    node.addEventListener('change', () => changed++, { once: true });
    node.focus();
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, value);
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return { changedOnce: changed === 1, valueMatched: node.value === value,
      selectedIndex: node.selectedIndex, enabled: !node.disabled, focused: document.activeElement === node,
      parentScope: name === 'spaceFloorId' ? !!node.closest('.space-section') : !!node.closest('.space-form') };
  }, name, value);
  observations.push({ syntheticSelect: name, expectedIndex: expected.index, optionCount: expected.count, applied, nativeSelectKeyboardClaimed: false });
  check(applied.changedOnce && applied.valueMatched && applied.selectedIndex === expected.index && applied.enabled && applied.focused && applied.parentScope);
  await wait(() => inspect((name, value) => document.querySelector(`select[name="${name}"]`)?.value === value, name, value));
}
async function spaceReady() {
  stage = 'space-ready';
  await wait(() => inspect(() => !!document.querySelector('.space-scope')
    && [...document.querySelectorAll('.space-scope button')].find(node => node.textContent.trim() === '공간 목록 새로고침')?.disabled === false));
}
async function enterSpaces(as = 'admin', index = 1) {
  await go(as === 'admin' || as === 'stale' ? '/admin/buildings' : '/buildings', as);
  await select(index); await tab('공간');
  await wait(() => inspect(() => !document.querySelector('select[name=spaceFloorId]').disabled
    && document.querySelector('select[name=spaceFloorId]').options.length > 1));
  await selectValue('spaceFloorId', floorRows[0].id); await spaceReady();
}
async function selectedSpace(index = 1) {
  await pointer(`[aria-label="공간 목록"] li:nth-of-type(${index}) button`);
  await wait(() => inspect(() => !!document.querySelector('[aria-label="선택한 공간 상세"]')));
}
async function dialogReady() {
  stage = 'dialog-preview-ready';
  await wait(() => inspect(() => !!document.querySelector('dialog.deletion-dialog[open] .deletion-impact')));
}
async function openBuildingDelete(index = 1) {
  await go(); await select(index); await tab('운영 상태'); await button('건물 삭제'); await dialogReady();
}
async function capture(name, width, selectedTheme, modal = false) {
  stage = 'capture-' + name;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
  if (!modal && await inspect(() => document.documentElement.dataset.theme) !== selectedTheme) await pointer('.theme-switch');
  check(await inspect((width, theme) => innerWidth === width && document.documentElement.dataset.theme === theme
    && document.documentElement.scrollWidth <= innerWidth, width, selectedTheme));
  await inspect(async () => {
    await document.fonts.ready;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes('@')) node.parentElement.style.visibility = 'hidden';
  });
  check(await inspect(values => values.every(value => !document.body.innerText.includes(value))
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password')
    && [...document.querySelectorAll('input[type=password]')].every(node => !node.value), fixture.privateValues));
  const clip = modal ? undefined : await inspect(() => {
    const rect = document.querySelector('.building-workspace').getBoundingClientRect();
    return { x: rect.left + scrollX, y: rect.top + scrollY, width: rect.width, height: rect.height, scale: 1 };
  });
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !modal, ...(clip ? { clip } : {}) });
  const file = `${name}-${attempt}-${width}-${selectedTheme}.png`;
  writeFileSync(new URL('../artifacts/F20/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticData: true, emailMasked: true, tokenAndSecretsAbsent: true });
}
async function scenario(name, work) {
  if (only === 'remaining' ? name === 'workflow' : only && only !== name) return;
  stage = name; await work(); results.push({ scope: name, result: 'PASS' });
}
async function resetRows() {
  rows = structuredClone(fixture.buildings); floorRows = structuredClone(fixture.floors); spaceRows = structuredClone(fixture.spaces);
}
try {
  mkdirSync(new URL('../artifacts/F20/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F20/', import.meta.url).pathname, 'chrome-')));
  await browser.attach(); await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__f20Focus = { focus: 0, blur: 0, visibility: 0 };
    window.addEventListener('focus', () => window.__f20Focus.focus++);
    window.addEventListener('blur', () => window.__f20Focus.blur++);
    document.addEventListener('visibilitychange', () => window.__f20Focus.visibility++);
  ` });
  browser.listeners.set('Runtime.exceptionThrown', event => {
    const kind = event.exceptionDetails.exception?.className;
    observations.push({ uncaughtBrowserException: ['TypeError', 'ReferenceError', 'DOMException', 'Error'].includes(kind) ? kind : 'OTHER' });
  });
  browser.listeners.set('Page.frameNavigated', event => {
    if (!event.frame.parentId) {
      const url = new URL(event.frame.url);
      observations.push({ frameNavigation: { sameOrigin: url.origin === web, adminRoute: url.pathname === '/admin/buildings', loginRoute: url.pathname === '/login' } });
    }
  });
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
  await scenario('capture-mobile-dialog', async () => {
    await go();
    stage = 'mobile-photo-viewport-theme-before-modal';
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 1000, deviceScaleFactor: 1, mobile: false });
    if (await inspect(() => document.documentElement.dataset.theme) !== 'dark') await pointer('.theme-switch');
    await select(); await tab('운영 상태'); await button('건물 삭제'); await dialogReady();
    await inspect(async () => { await document.fonts.ready; });
    stage = 'mobile-photo-preflight';
    const preflight = await inspect(preview => {
      const dialog = document.querySelector('dialog[open]');
      const rect = dialog.getBoundingClientRect();
      const inside = node => {
        const bounds = node.getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0 && bounds.left >= 0 && bounds.top >= 0
          && bounds.right <= innerWidth && bounds.bottom <= innerHeight;
      };
      const counts = [...dialog.querySelectorAll('.deletion-impact dd')];
      const buttons = [...dialog.querySelectorAll('button')].filter(node => !node.disabled);
      return { width: innerWidth, height: innerHeight, scrollX, scrollY,
        modalRect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
        modalInside: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
        sevenCountsVisible: counts.length === 7 && counts.every(inside),
        countsMatch: counts.every((node, index) => Number(node.textContent.replace('건', '')) === Object.values(preview.impact)[index]),
        buttonsVisible: buttons.length === 2 && buttons.every(inside),
        cancelFocused: document.activeElement?.textContent === '취소', modal: dialog.matches(':modal'),
        noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth && dialog.scrollWidth <= dialog.clientWidth,
        themeDark: document.documentElement.dataset.theme === 'dark',
        tokenAbsent: !document.documentElement.outerHTML.includes(preview.confirmationToken)
          && !location.href.includes(preview.confirmationToken)
          && !JSON.stringify(localStorage).includes(preview.confirmationToken) && sessionStorage.length === 0 };
    }, lastPreview);
    observations.push({ mobilePhotoPreflight: preflight });
    check(preflight.width === 360 && preflight.height === 1000 && preflight.modalInside
      && preflight.sevenCountsVisible && preflight.countsMatch && preflight.buttonsVisible
      && preflight.cancelFocused && preflight.modal && preflight.noHorizontalOverflow && preflight.themeDark && preflight.tokenAbsent);
    await capture('delete-dialog-viewport', 360, 'dark', true);
    check(captures.length === 1 && [...counts.keys()].every(key => key.startsWith('GET ')));
    observations.push({ screenshotOnly: true, clipOmitted: true, captureBeyondViewport: false,
      previousApiAndNativeWorkflowErrorsLateReused: true, realAndSyntheticWrites: 0 });
  });
  await scenario('workflow', async () => {
    await go(); await select(); await tab('공간');
    await wait(() => inspect(() => document.querySelector('select[name=spaceFloorId]')?.options.length > 1));
    check(count(spacePath()) === 0);
    check(await inspect(() => document.querySelector('[aria-label="건물 상세 영역"]').querySelectorAll('[role=tab]').length === 6));
    await selectValue('spaceFloorId', floorRows[0].id); await spaceReady();
    await selectedSpace();
    check(await inspect(guide => document.querySelector('.space-information .building-plain-text').textContent === guide
      && !document.querySelector('.space-information img'), fixture.spaces[0].guide));
    await capture('spaces-detail', 1440, 'light');
    await button('공간 정보 수정');
    check(await inspect(() => document.querySelectorAll('.space-form').length === 1 && document.activeElement?.name === 'spaceName'
      && document.querySelectorAll('[name=amenityIds]').length === 4 && !document.querySelector('.space-form [name=floorId]')));
    await capture('spaces-form', 1440, 'dark');
    await fill('capacity', '12');
    const target = spacePath() + '/' + spaceRows[0].id;
    const patches = count(target, 'PATCH');
    await button('공간 정보 저장'); await spaceReady();
    await wait(() => inspect(() => document.body.innerText.includes('공간 정보를 저장했습니다.')));
    check(count(target, 'PATCH') === patches + 1);
    await selectedSpace(); await button('공간 운영 중지 준비'); await fill('spaceReason', fixture.reason);
    const transition = target + '/deactivate'; const before = count(transition, 'POST');
    await button('공간 운영 중지 내용 확인'); check(count(transition, 'POST') === before);
    await button('공간 운영 중지 확정'); await spaceReady();
    await wait(() => inspect(() => document.body.innerText.includes('공간 운영을 중지했습니다.')));
    check(count(transition, 'POST') === before + 1);
    await button('공간 등록');
    const creates = count(spacePath(), 'POST');
    await button('공간 등록 확정'); check(count(spacePath(), 'POST') === creates);
    await fill('spaceName', '새 합성 상담실'); await selectValue('type', 'CONSULTATION_ROOM');
    await fill('capacity', '4'); await fill('guide', '합성 안내\n개인정보 입력 없음');
    await pointer('.space-amenities label:first-of-type input');
    await capture('spaces-form', 360, 'dark');
    await button('공간 등록 확정'); await spaceReady();
    await wait(() => inspect(() => document.body.innerText.includes('공간을 등록했습니다.')));
    check(count(spacePath(), 'POST') === creates + 1);
    await selectedSpace(3); await capture('spaces-detail', 360, 'light');
    observations.push({ sixTabsFloorSelectionBeforeSpaceRead: true, syntheticSelectValuesObserved: true, exactPatchAnd201Create: true,
      amenitiesAndCapacityAndPlainGuide: true, twoStageStateWriteOne: true, emptyFormWriteZero: true });
  });
  await scenario('deletion', async () => {
    await resetRows(); mode = 'normal';
    await go(); if (await inspect(() => document.documentElement.dataset.theme) !== 'light') await pointer('.theme-switch');
    await select(); await tab('운영 상태');
    const target = api + '/' + rows[0].id; const deletes = count(target, 'DELETE');
    await button('건물 삭제'); await dialogReady();
    const summary = await inspect(preview => {
      const node = document.querySelector('dialog[open]');
      const values = [...node.querySelectorAll('.deletion-impact dd')].map(row => Number(row.textContent.replace('건', '')));
      return { modal: node.matches(':modal'), cancelFocused: document.activeElement?.textContent === '취소',
        titleLinked: !!document.getElementById(node.getAttribute('aria-labelledby')),
        descriptionLinked: !!document.getElementById(node.getAttribute('aria-describedby')),
        targetMatches: node.querySelector('.deletion-target strong').textContent === preview.target.name,
        exactSevenCounts: values.length === 7 && values.every((value, index) => value === Object.values(preview.impact)[index]),
        relatedWarning: node.textContent.includes('함께 삭제되는 관련 데이터가 있습니다.'),
        tokenAbsent: !document.documentElement.outerHTML.includes(preview.confirmationToken)
          && !location.href.includes(preview.confirmationToken) && !JSON.stringify(localStorage).includes(preview.confirmationToken) };
    }, lastPreview);
    observations.push({ dialogSummary: summary }); check(Object.values(summary).every(Boolean));
    for (let index = 0; index < 4; index++) {
      stage = 'dialog-native-tab-' + (index + 1);
      const beforeSession = count('/api/auth/session');
      await key('Tab', 'Tab', 9);
      const focus = await inspect(() => {
        const dialog = document.querySelector('dialog[open]');
        return { dialogPresent: !!dialog, modal: !!dialog?.matches(':modal'),
          focusInside: !!dialog?.contains(document.activeElement), activeTag: document.activeElement?.tagName ?? null,
          cancelFocused: document.activeElement?.textContent === '취소', finalFocused: document.activeElement?.textContent === '최종 삭제',
          accountPresent: !!document.querySelector('.account-trigger'), adminRoute: location.pathname === '/admin/buildings',
          rootHasChildren: !!document.querySelector('#root')?.childElementCount, ready: document.readyState === 'complete',
          documentFocused: document.hasFocus(), visible: document.visibilityState === 'visible',
          focusEvents: window.__f20Focus, authBootstrap: !!document.querySelector('.auth-bootstrap'),
          authNotice: [...document.querySelectorAll('h1,h2')].some(node => ['로그인 상태 확인 중', '로그인 상태 확인 필요'].includes(node.textContent)) };
      });
      observations.push({ dialogTabNumber: index + 1, sessionGetsBefore: beforeSession, sessionGetsAfter: count('/api/auth/session'), focus });
      check(focus.dialogPresent && focus.modal && focus.focusInside && focus.accountPresent && focus.adminRoute && focus.rootHasChildren);
    }
    stage = 'dialog-native-shift-tab-boundary';
    const boundarySessions = count('/api/auth/session');
    await key('Tab', 'Tab', 9, undefined, 1);
    check(await inspect(() => document.activeElement?.textContent === '최종 삭제'
      && document.querySelector('dialog[open]')?.contains(document.activeElement) && document.hasFocus()));
    stage = 'dialog-native-forward-tab-boundary';
    await key('Tab', 'Tab', 9);
    const boundary = await inspect(() => ({ cancelFocused: document.activeElement?.textContent === '취소',
      dialogModal: !!document.querySelector('dialog[open]')?.matches(':modal'),
      documentFocused: document.hasFocus(), focusEvents: window.__f20Focus,
      authBootstrap: !!document.querySelector('.auth-bootstrap') }));
    observations.push({ nativeShiftFirstToLastAndLastToFirst: boundary,
      authGetsUnchangedAcrossBoundary: count('/api/auth/session') === boundarySessions });
    check(boundary.cancelFocused && boundary.dialogModal && boundary.documentFocused && !boundary.authBootstrap
      && count('/api/auth/session') === boundarySessions);
    await capture('delete-dialog', 1440, 'light', true);
    stage = 'dialog-native-escape';
    await key('Escape', 'Escape', 27);
    check(await inspect(() => !document.querySelector('dialog[open]') && document.activeElement?.textContent === '건물 삭제'));
    check(count(target, 'DELETE') === deletes);
    await button('건물 삭제'); await dialogReady(); await pointer('dialog button', '취소');
    check(count(target, 'DELETE') === deletes);
    await button('건물 삭제'); await dialogReady();
    stage = 'dialog-backdrop-cancel';
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 2, y: 2, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 });
    await wait(() => inspect(() => !document.querySelector('dialog[open]'))); check(count(target, 'DELETE') === deletes);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 1000, deviceScaleFactor: 1, mobile: false });
    await pointer('.theme-switch');
    await button('건물 삭제'); await dialogReady(); await capture('delete-dialog', 360, 'dark', true);
    stage = 'dialog-final-native-focus';
    await key('Tab', 'Tab', 9);
    check(await inspect(() => document.activeElement?.textContent === '최종 삭제'));
    stage = 'dialog-final-native-enter';
    await key('Enter', 'Enter', 13, '\r');
    await wait(() => inspect(() => !document.querySelector('dialog[open],.building-detail-heading')));
    check(count(target, 'DELETE') === deletes + 1);
    observations.push({ nativeModalInitialCancelAndTabTrap: true, escapeCancelBackdropDeleteZero: true,
      finalNativeEnterDeleteOne204: true, parentAndChildSelectionCleared: true });
    await resetRows(); await go(); await select(2); await tab('층');
    await wait(() => inspect(() => !!document.querySelector('[aria-label$="층 삭제"]')));
    await pointer('.floor-list-item:first-child button[aria-label$="층 삭제"]'); await dialogReady();
    check(await inspect(() => document.querySelector('dialog h2').textContent === '층 삭제 확인'
      && ![...document.querySelectorAll('dialog button')].find(node => node.textContent === '최종 삭제').disabled));
    const floorTarget = api + '/' + rows[1].id + '/floors/' + floorRows[0].id;
    const floorDeletes = count(floorTarget, 'DELETE'); await pointer('dialog button', '최종 삭제');
    await wait(() => inspect(() => !document.querySelector('dialog[open]')));
    check(count(floorTarget, 'DELETE') === floorDeletes + 1);
    observations.push({ inactiveParentFloorDeletionAllowed: true, floorDeleteOne204: true });
  });
  await scenario('errors', async () => {
    await resetRows(); mode = 'space-empty'; await enterSpaces();
    check(await inspect(() => document.body.innerText.includes('조건에 맞는 공간이 없습니다.')));
    mode = 'space-read-error'; await button('공간 목록 새로고침'); await spaceReady();
    check(await inspect(() => !document.body.innerText.includes('조건에 맞는 공간이 없습니다.') && !!document.querySelector('.space-scope .floor-message')));
    for (const failure of ['space-conflict', 'space-lost', 'parent-change']) {
      mode = 'normal'; await button('공간 목록 새로고침'); await spaceReady(); await selectedSpace(); await button('공간 정보 수정');
      mode = failure; const target = spacePath() + '/' + spaceRows[0].id; const before = count(target, 'PATCH');
      await button('공간 정보 저장'); await spaceReady();
      check(count(target, 'PATCH') === before + 1 && await inspect(() => !!document.querySelector('.space-scope [role=alert]')
        && [...document.querySelectorAll('.space-scope button')].find(node => node.textContent === '공간 등록')?.disabled));
      mode = 'normal'; await button('공간 목록 새로고침'); await spaceReady(); check(count(target, 'PATCH') === before + 1);
      if (failure === 'parent-change') check(await inspect(() => document.body.innerText.includes('건물 목록에서 현재 건물을 다시 선택한 뒤 변경해 주세요.')
        && [...document.querySelectorAll('.space-scope button')].find(node => node.textContent === '공간 등록')?.disabled));
    }
    mode = 'normal'; await openBuildingDelete();
    mode = 'delete-stale'; const target = api + '/' + rows[0].id; const before = count(target, 'DELETE');
    await pointer('dialog button', '최종 삭제');
    await wait(() => inspect(() => !![...document.querySelectorAll('dialog button')].find(node => node.textContent === '영향 다시 조회' && !node.disabled)));
    check(count(target, 'DELETE') === before + 1 && await inspect(() =>
      [...document.querySelectorAll('dialog button')].find(node => node.textContent === '최종 삭제').disabled));
    mode = 'normal'; await pointer('dialog button', '영향 다시 조회'); await dialogReady();
    check(count(target, 'DELETE') === before + 1);
    mode = 'delete-lost'; await pointer('dialog button', '최종 삭제');
    await wait(() => inspect(() => !![...document.querySelectorAll('dialog button')].find(node => node.textContent === '목록 다시 확인')));
    check(count(target, 'DELETE') === before + 2 && await inspect(() => ![...document.querySelectorAll('dialog button')].some(node => node.textContent === '영향 다시 조회')));
    mode = 'normal'; await pointer('dialog button', '목록 다시 확인'); await listReady();
    check(count(target, 'DELETE') === before + 2);
    await enterSpaces('admin', 2);
    check(await inspect(() => document.body.innerText.includes('운영 중지된 건물의 공간은 조회만 가능합니다.')
      && [...document.querySelectorAll('.space-scope button')].find(node => node.textContent === '공간 등록')?.disabled));
    await enterSpaces('member');
    check(await inspect(() => document.querySelector('[aria-label="건물 안내 영역"]').querySelectorAll('[role=tab]').length === 3
      && !document.querySelector('[name=spaceStatus],.space-form,[aria-label$="층 삭제"]')));
    observations.push({ spaceErrorsAndUncertainNoRetry: true, parentChangedSurvivesReload: true, deleteStaleRequiresNewPreview: true,
      deleteLostOnlyExplicitListCheck: true, inactiveSpaceReadOnlyAndPublicThreeTabs: true });
  });
  await scenario('late', async () => {
    mode = 'normal'; await resetRows(); await enterSpaces();
    holdPath = spacePath() + '/' + spaceRows[0].id;
    await pointer('[aria-label="공간 목록"] li:first-child button'); await wait(() => !!held);
    const first = held.networkId; await select(3); await wait(() => canceled.has(first));
    try { await reply(held.requestId, ...held.value); } catch { observations.push({ lateDetailFulfillRejectedAfterActualCancel: true }); }
    held = null;
    await select(); await tab('운영 상태');
    holdPath = api + '/' + rows[0].id + '/deletion-preview'; await button('건물 삭제'); await wait(() => !!held);
    const second = held.networkId;
    await key('Escape', 'Escape', 27); await wait(() => canceled.has(second));
    const previousLogout = logout204; const previousAnon = anonymousReads;
    await pointer('.account-trigger'); await pointer('.account-menu-logout');
    await wait(() => logout204 === previousLogout + 1 && anonymousReads > previousAnon);
    await wait(() => inspect(() => !document.querySelector('.account-trigger') && !!document.querySelector('a[href="/login"]')));
    await go('/login', 'anonymous'); await fill('email', fixture.states.other.user.email); await fill('password', fixture.newPassword); await button('로그인');
    await wait(() => inspect(name => document.querySelector('.account-trigger')?.textContent.includes(name), fixture.states.other.user.name));
    let accepted = true; try { await reply(held.requestId, ...held.value); } catch { accepted = false; } held = null;
    check(await inspect(values => !document.querySelector('dialog[open],.space-form,.space-detail-card')
      && values.every(value => !document.documentElement.outerHTML.includes(value))
      && Object.keys(localStorage).every(key => key === 'space-hub.theme') && sessionStorage.length === 0, fixture.privateValues));
    observations.push({ buildingDetailAndPreviewActualCancel: true, logout204AnonymousReadyThenOtherAccount: true,
      latePreviewFulfillAccepted: accepted, rejectedFulfillNotDomDelivery: !accepted, previousFormAndTokenAbsent: true });
  });
  check(!blocked && !fixtureFault && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): ([A-Za-z.]+)$/.exec(failure?.message ?? '');
  observations.push({ failureStage: stage, classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT'
    : failure?.message === 'SAFE_EVALUATION' ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT',
    cdpMethod: cdp?.[2] ?? null, cdpTimeout: cdp?.[1] === 'timeout' });
  if (browser) try { observations.push({ readiness: await inspect(() => ({ floorSelect: !!document.querySelector('[name=spaceFloorId]'),
    spaceList: !!document.querySelector('[aria-label="공간 목록"]'), dialog: !!document.querySelector('dialog[open]'),
    spaceForm: !!document.querySelector('.space-form'), account: !!document.querySelector('.account-trigger') })) }); } catch {}
  results.push({ result: 'FAIL', stage });
} finally {
  if (browser) await browser.close();
  const report = { feature: 'F20', scope: only ?? 'all-ui', attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, results, observations, captures, blocked, fixtureFault,
    realApiWrites: 0, realDatabase: false, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F20/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F20/browser-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized); console.log(serialized);
}
