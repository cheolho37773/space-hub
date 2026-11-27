import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
const visualV12 = only === 'capture' && attempt === '2' && process.argv[4] === 'v12';
const visualV13 = only === 'capture' && attempt === '3' && process.argv[4] === 'v13';
const visualV14 = only === 'capture' && attempt === '4' && process.argv[4] === 'v14';
const screenTail = process.argv[4] === 'refresh-tail';
if (screenTail && (only !== 'screen' || attempt !== '3')) throw new Error('Explicit UI03 screen tail attempt required');
const refreshOnly = attempt === '4' && only === 'screen' && process.argv[4] === 'refresh-only';
if ((!/^[123]$/.test(attempt ?? '') && !refreshOnly && !visualV14) || !['screen', 'bulk', 'dialog', 'capture'].includes(only)) throw new Error('Explicit UI03 UI scope required');
const fixture = ui03Preview();
const check = value => assert.equal(Boolean(value), true);
const web = process.env.UI03_WEB_ORIGIN ?? 'http://127.0.0.1:5174';
if (!['http://127.0.0.1:5174', 'http://127.0.0.1:5175'].includes(web)
  || (visualV12 || visualV13 || visualV14) && web !== 'http://127.0.0.1:5175') throw new Error('Explicit owned UI03 origin required');
const activationReason = visualV12 ? '합성 표시 확인 사유' : fixture.reason.trim();
const api = '/api/admin/buildings';
const results = [];
const observations = [];
const captures = [];
const counts = new Map();
const completed200 = new Map();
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
let lastActivation;
let offPage = false;
let missingFloor = false;
let missingParent = false;
let partial = false;
let parentMetaChanged = false;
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
function changeStatus(row, status) {
  if (row.status !== status) { row.status = status; row.version++; }
}
function cascade(building, floor, status) {
  if (floor) {
    changeStatus(floor, status);
    if (status === 'INACTIVE') spaceRows.filter(row => row.floorId === floor.id).forEach(row => changeStatus(row, status));
  } else {
    changeStatus(building, status);
    if (status === 'INACTIVE') {
      floorRows.forEach(row => changeStatus(row, status));
      spaceRows.forEach(row => changeStatus(row, status));
    }
  }
}
function activationPreview(building, floor, reason) {
  const floors = floor ? [] : floorRows;
  const spaces = spaceRows.filter(row => !floor || row.floorId === floor.id);
  const impact = { floorsToActivate: floors.filter(row => row.status !== 'ACTIVE').length,
    spacesToActivate: spaces.filter(row => row.status !== 'ACTIVE').length,
    floorsAlreadyActive: floors.filter(row => row.status === 'ACTIVE').length,
    spacesAlreadyActive: spaces.filter(row => row.status === 'ACTIVE').length };
  const target = floor ?? building;
  const token = fixture.remember('ui03-only-activation-token-' + (++tokenIndex));
  const result = { target: { kind: floor ? 'FLOOR' : 'BUILDING', id: target.id, name: target.name, version: target.version },
    impact, reason, confirmationToken: token, expiresAt: new Date(Date.now() + 300000).toISOString() };
  tokens.set(token, { action: 'ACTIVATE', floorId: floor?.id, reason, impact }); lastActivation = result;
  return result;
}
function deletionPreview(space) {
  const token = fixture.remember('ui03-only-deletion-token-' + (++tokenIndex));
  tokens.set(token, { action: 'DELETE', spaceId: space.id });
  const result = { target: { kind: 'SPACE', id: space.id, name: space.name, version: space.version },
    impact: { buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: space.amenities.length,
      buildingEvents: 0, floorEvents: 0, spaceEvents: space.version, hasRelatedData: true },
    confirmationToken: token, expiresAt: new Date(Date.now() + 300000).toISOString() };
  lastPreview = result; return result;
}
function response(request) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method;
  counts.set(method + ' ' + path, count(path, method) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled: true } }];
  if (path === '/api/auth/session') { if (identity === 'anonymous') anonymousReads++; return [200, current()]; }
  if (path === '/api/auth/logout') { body(request, {}); identity = 'anonymous'; return [204, null]; }
  if (path === '/api/auth/login') {
    body(request, { email: fixture.states.other.user.email, password: fixture.newPassword }); identity = 'other'; return [200, current()];
  }
  if (path === '/api/amenities') return [200, { items: fixture.amenities }];
  const admin = path.startsWith(api); const prefix = admin ? api : '/api/buildings';
  check(path.startsWith(prefix)); if (method === 'GET') check(!request.postData);
  if (path === prefix) return [200, { items: rows.filter(row => admin || row.status === 'ACTIVE')
    .map(row => admin ? row : fixture.publicBuilding(row)), nextCursor: null }];
  const building = rows.find(row => path.split('/').includes(row.id)); check(!!building);
  const floor = floorRows.find(row => path.split('/').includes(row.id));
  const space = spaceRows.find(row => path.split('/').includes(row.id));
  if (path.includes('/descendants/')) {
    check(method === 'POST'); const input = JSON.parse(request.postData);
    if (path.endsWith('/activation-preview')) {
      body(request, { reason: activationReason });
      return [200, activationPreview(building, floor, input.reason)];
    }
    body(request, { confirmationToken: input.confirmationToken, reason: activationReason });
    const record = tokens.get(input.confirmationToken);
    check(record?.action === 'ACTIVATE' && record.floorId === floor?.id && record.reason === input.reason);
    if (mode === 'bulk-stale') return [409, error('ACTIVATION_PREVIEW_STALE')];
    if (mode === 'bulk-lost') return [503, error('SERVICE_NOT_READY')];
    const affected = { floors: record.impact.floorsToActivate, spaces: record.impact.spacesToActivate };
    if (!floor) floorRows.forEach(row => changeStatus(row, 'ACTIVE'));
    spaceRows.filter(row => !floor || row.floorId === floor.id).forEach(row => changeStatus(row, 'ACTIVE'));
    return [200, { affected }];
  }
  if (path.endsWith('/deletion-preview')) { check(!!space); return [200, deletionPreview(space)]; }
  if (method === 'DELETE') {
    const input = JSON.parse(request.postData); body(request, { confirmationToken: input.confirmationToken });
    check(!!space && tokens.get(input.confirmationToken)?.spaceId === space.id);
    if (mode === 'delete-stale') return [409, error('DELETE_PREVIEW_STALE')];
    if (mode === 'delete-lost') return [503, error('SERVICE_NOT_READY')];
    spaceRows = spaceRows.filter(row => row.id !== space.id); return [204, null];
  }
  if (path.endsWith('/deactivate') || path.endsWith('/reactivate')) {
    const target = floor ?? building; body(request, { expectedVersion: target.version, reason: fixture.reason.trim() });
    cascade(building, floor, path.endsWith('/deactivate') ? 'INACTIVE' : 'ACTIVE');
    return [200, { [floor ? 'floor' : 'building']: { ...target } }];
  }
  if (path.endsWith('/floors')) {
    const listed = offPage && !url.searchParams.has('cursor') ? floorRows.slice(0, 2) : floorRows;
    return [200, { items: listed.filter(row => admin || row.status === 'ACTIVE')
      .map(row => admin ? row : fixture.publicFloor(row)), nextCursor: offPage && !url.searchParams.has('cursor') ? 'ui03-floor-next' : null }];
  }
  if (floor && !path.includes('/spaces')) {
    if (missingFloor) return [404, error('FLOOR_NOT_FOUND')];
    if (partial) return [503, error('SERVICE_NOT_READY')];
    if (mode === 'newer-floor' && floor.id === floorRows[0].id) { floor.name = '단건 최신 합성 층'; floor.version = 6; }
    return [200, { floor: admin ? { ...floor } : fixture.publicFloor(floor) }];
  }
  if (!path.includes('/spaces')) {
    if (missingParent) return [404, error('BUILDING_NOT_FOUND')];
    if (parentMetaChanged) { building.name = '새로 확인한 합성 건물'; building.version = 7; }
    return [200, { building: admin ? { ...building } : fixture.publicBuilding(building),
      ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) }];
  }
  check(!!floor);
  if (space) return [200, { space: admin ? { ...space } : fixture.publicSpace(space) }];
  const status = url.searchParams.get('status');
  return [200, { items: spaceRows.filter(row => row.floorId === floor.id && (admin ? status === 'ALL' || row.status === status : row.status === 'ACTIVE'))
    .map(row => admin ? row : fixture.publicSpace(row)), nextCursor: null }];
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
const parentPath = () => api + '/' + rows[0].id;
const floorPath = (index = 0) => parentPath() + '/floors/' + floorRows[index].id;
const spacePath = (index = 0) => floorPath(index) + '/spaces';
async function selectValue(name, value) {
  stage = 'select-setup-' + name;
  const admin = await inspect(() => location.pathname === '/admin/buildings');
  const expectedFloor = `${admin ? api : '/api/buildings'}/${rows[0].id}/floors/${value}`;
  const expectedSpaces = expectedFloor + '/spaces';
  const floorCompletedBefore = completed200.get(expectedFloor) ?? 0;
  const spacesCompletedBefore = completed200.get(expectedSpaces) ?? 0;
  const result = await inspect((name, value) => {
    const node = document.querySelector(`select[name="${name}"]`);
    const index = [...node.options].findIndex(row => row.value === value);
    if (node.disabled || index < 0) return { ready: false };
    let changes = 0;
    node.addEventListener('change', () => changes++, { once: true });
    node.focus(); Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, value);
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return { ready: true, immediateValueMatched: node.value === value, optionIndex: index,
      scope: !!node.closest('.space-section'), changeDispatchedOnce: changes === 1 };
  }, name, value);
  observations.push({ syntheticSelectSetup: name, result, nativeSelectKeyboardClaimed: false });
  check(result.ready && result.scope && result.changeDispatchedOnce);
  stage = 'select-async-floor-space-response-and-value';
  await spaceReady();
  stage = 'select-completed-floor-space-value';
  await wait(async () => (completed200.get(expectedFloor) ?? 0) > floorCompletedBefore
    && (completed200.get(expectedSpaces) ?? 0) > spacesCompletedBefore
    && await inspect((name, value) => document.querySelector(`select[name="${name}"]`)?.value === value, name, value));
  observations.push({ syntheticSelectAsyncCompletion: true, expectedSingleFloor200: true, expectedSpaces200: true, valueMatchedAfterBusy: true });
}
async function spaceReady() {
  stage = 'space-refresh-ready';
  await wait(() => inspect(() => [...document.querySelectorAll('.space-section button')]
    .find(node => node.textContent === '층·공간 새로고침')?.disabled === false));
}
async function enterSpaces(as = 'admin', floorIndex = 0) {
  await go(as === 'admin' ? '/admin/buildings' : '/buildings', as); await select(); await tab('공간'); await spaceReady();
  if (offPage && floorIndex > 1) { await button('층 더 보기'); await spaceReady(); }
  await selectValue('spaceFloorId', floorRows[floorIndex].id); await spaceReady();
}
async function selectSpace(index = 1) {
  await pointer(`[aria-label="공간 목록"] li:nth-of-type(${index}) button`);
  await wait(() => inspect(() => !!document.querySelector('[aria-label="선택한 공간 상세"]')));
}
async function accordion(index = 1) {
  await pointer(`.floor-accordion-item:nth-of-type(${index}) .floor-accordion-trigger`);
  stage = 'accordion-target-ready-' + index;
  await wait(() => inspect(index => {
    const item = document.querySelector(`.floor-accordion-item:nth-of-type(${index})`);
    const header = item?.querySelector('.floor-accordion-trigger');
    return header?.getAttribute('aria-expanded') === 'true' && !header.disabled
      && header.nextElementSibling?.matches('.floor-accordion-detail[role=region]');
  }, index));
  observations.push({ accordionTarget: index, expectedRowExpandedAndRegionReady: true });
}
async function floorReady() {
  await wait(() => inspect(() => [...document.querySelectorAll('.floor-section button')].find(node => node.textContent === '층 목록 새로고침')?.disabled === false));
}
async function bulkPreview() {
  await fill('activationReason', fixture.reason); await button('하위 활성화 영향 조회');
  await wait(() => inspect(() => document.querySelector('.resource-activation .deletion-impact')?.children.length === 4));
}
async function dialogReady() {
  await wait(() => inspect(() => !!document.querySelector('dialog[open] .deletion-impact')));
}
async function openSpaceDelete() { await enterSpaces(); await selectSpace(); await button('공간 삭제'); await dialogReady(); }
async function screenshot(name, width, theme, modal = false) {
  stage = 'capture-prepare-' + name;
  if (!modal) {
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false });
    if (await inspect(() => document.documentElement.dataset.theme) !== theme) await pointer('.theme-switch');
  }
  await inspect(async () => {
    await document.fonts.ready;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes('@')) node.parentElement.style.visibility = 'hidden';
  });
  const geometry = await inspect(() => {
    const node = document.querySelector('dialog[open]') ?? document.querySelector('.building-workspace');
    const rect = node.getBoundingClientRect();
    return { width: innerWidth, height: innerHeight, scrollX, scrollY,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height },
      noOverflow: document.documentElement.scrollWidth <= innerWidth,
      modalInside: !node.matches('dialog') || rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      modalContentsVisible: !node.matches('dialog') || [...node.querySelectorAll('.deletion-impact dd,button')].filter(row => !row.disabled).every(row => {
        const r = row.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight;
      }) };
  });
  observations.push({ captureGeometry: name, geometry });
  check(geometry.width === width && geometry.noOverflow && geometry.modalInside && geometry.modalContentsVisible);
  check(await inspect(values => values.every(value => !document.body.innerText.includes(value))
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password'), fixture.privateValues));
  const clip = modal ? undefined : { x: geometry.rect.left + geometry.scrollX, y: geometry.rect.top + geometry.scrollY,
    width: geometry.rect.width, height: geometry.rect.height, scale: 1 };
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: !modal, ...(clip ? { clip } : {}) });
  const file = `${name}-${attempt}-${width}-${theme}.png`;
  writeFileSync(new URL('../artifacts/UI03/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticOnly: true, emailMasked: true, tokenAndSecretsAbsent: true });
}

async function visualV12Preview(label) {
  stage = 'v12-form-ready-' + (label === '전체 층 활성화' ? 'building' : 'floor');
  await wait(() => inspect(label => {
    const form = document.querySelector(`form[aria-label="${label}"]`);
    return !!form && form.querySelector('[name=activationReason]')?.disabled === false;
  }, label));
  stage = 'v12-form-label-' + (label === '전체 층 활성화' ? 'building' : 'floor');
  const initial = await inspect(label => {
    const form = document.querySelector(`form[aria-label="${label}"]`);
    return { form: !!form, title: form?.querySelector('h4')?.textContent === label,
      reasonLabel: form?.querySelector('[name=activationReason]')?.labels?.[0]?.querySelector('span')?.textContent === label + ' 사유',
      previewLabel: !![...form.querySelectorAll('button')].find(node => node.textContent === label + ' 영향 조회'),
      cancelLabel: !![...form.querySelectorAll('button')].find(node => node.textContent === label + ' 취소'),
      warning: form?.textContent.includes(label === '전체 층 활성화' ? '모든 층과 소속 공간을 활성화하며 개별 중지 대상도 포함' : '이 층의 모든 공간을 활성화하며 개별 중지 대상도 포함') };
  }, label);
  observations.push({ v12FormLabels: label, initial }); check(Object.values(initial).every(Boolean));
  await fill('activationReason', activationReason); await button(label + ' 영향 조회');
  stage = 'v12-preview-display-ready';
  await wait(() => inspect(label => {
    const form = document.querySelector(`form[aria-label="${label}"]`);
    return form?.querySelector('.deletion-impact')?.children.length === 4
      && !![...form.querySelectorAll('button')].find(node => node.textContent === label + ' 확정' && !node.disabled);
  }, label));
  const preview = await inspect((label, impact, token) => {
    const form = document.querySelector(`form[aria-label="${label}"]`);
    const cancel = [...form.querySelectorAll('button')].find(node => node.textContent === label + ' 취소');
    cancel.focus();
    return { fourCounts: form.querySelectorAll('.deletion-impact dd').length === 4
      && [...form.querySelectorAll('.deletion-impact dd')].every((node, index) => Number(node.textContent.replace('개', '')) === Object.values(impact)[index]),
      targetLabel: form.querySelector('strong')?.textContent.endsWith(label), cancelFocus: document.activeElement === cancel,
      tokenAbsent: !document.documentElement.outerHTML.includes(token), noOldLabel: !form.textContent.includes('전체 하위 활성화') };
  }, label, lastActivation.impact, lastActivation.confirmationToken);
  observations.push({ v12PreviewDisplay: label, preview }); check(Object.values(preview).every(Boolean));
}

async function visualV12Layout(width) {
  stage = 'v12-basic-layout-' + width;
  const layout = await inspect((address, guide) => {
    const cards = [...document.querySelectorAll('.resource-basic-card')];
    const fields = cards[0]?.querySelectorAll('dt');
    const location = [...(fields ?? [])].find(node => node.textContent === '위치 안내');
    const actions = document.querySelector('.resource-operation-actions');
    const buttons = [...actions.querySelectorAll('button')];
    const rects = buttons.map(node => node.getBoundingClientRect());
    return { twoCards: cards.length === 2 && cards[0].querySelector('h3')?.textContent === '건물 정보' && cards[1].querySelector('h3')?.textContent === '운영 관리',
      addressOnce: [...fields].filter(node => node.textContent === '주소').length === 1,
      locationOnce: [...fields].filter(node => node.textContent === '위치 안내').length === 1,
      locationPlain: location?.nextElementSibling?.textContent === (guide || '등록된 위치 안내가 없습니다.') && !location?.nextElementSibling?.querySelector('img'),
      addressValue: [...fields].find(node => node.textContent === '주소')?.nextElementSibling?.textContent === (address || '등록된 주소가 없습니다.'),
      noSeparateDeleteCard: !document.querySelector('.resource-delete-card'),
      order: JSON.stringify(buttons.map(node => node.textContent)) === JSON.stringify(['운영 중지 준비', '전체 층 활성화', '건물 삭제']),
      insideOperationCard: actions.closest('.resource-basic-card') === cards[1],
      flexWrap: getComputedStyle(actions).display === 'flex' && getComputedStyle(actions).flexWrap === 'wrap', gap: getComputedStyle(actions).gap,
      heights: rects.map(rect => rect.height), tops: rects.map(rect => rect.top),
      lineCount: new Set(rects.map(rect => Math.round(rect.top))).size,
      buttonsInside: rects.every(rect => rect.left >= actions.getBoundingClientRect().left && rect.right <= actions.getBoundingClientRect().right + 1),
      dangerClass: buttons[2].classList.contains('button--danger'), dangerColor: getComputedStyle(buttons[2]).color,
      noOverflow: document.documentElement.scrollWidth <= innerWidth };
  }, rows[0].address, rows[0].locationGuide);
  observations.push({ v12LayoutWidth: width, layout });
  check(layout.twoCards && layout.addressOnce && layout.locationOnce && layout.locationPlain && layout.addressValue
    && layout.noSeparateDeleteCard && layout.order && layout.insideOperationCard && layout.flexWrap && layout.gap === '12px'
    && layout.heights.every(height => height >= 44) && layout.buttonsInside && layout.dangerClass && layout.noOverflow
    && (width === 1440 ? layout.lineCount === 1 : layout.lineCount > 1));
}

async function visualV12Capture() {
  await go(); await select();
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await visualV12Layout(1440); await screenshot('v12-basic', 1440, 'light');
  rows[0].address = null; rows[0].locationGuide = null;
  await go(); await select();
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 1100, deviceScaleFactor: 1, mobile: false });
  if (await inspect(() => document.documentElement.dataset.theme) !== 'dark') await pointer('.theme-switch');
  await visualV12Layout(360);
  await button('전체 층 활성화'); await visualV12Preview('전체 층 활성화');
  await screenshot('v12-building-preview', 360, 'dark');
  await button('전체 층 활성화 취소');
  if (await inspect(() => document.documentElement.dataset.theme) !== 'light') await pointer('.theme-switch');
  await tab('층'); await floorReady(); await accordion();
  await pointer('.floor-accordion-detail button', '전체 공간 활성화'); await visualV12Preview('전체 공간 활성화');
  check(lastActivation.target.kind === 'FLOOR' && lastActivation.impact.floorsToActivate === 0 && lastActivation.impact.floorsAlreadyActive === 0);
  await screenshot('v12-floor-preview', 360, 'light');
  check(captures.length === 3 && [...counts.keys()].every(key => key.startsWith('GET ') || key.startsWith('POST ') && key.endsWith('/descendants/activation-preview')));
  observations.push({ v12VisualOnly: true, confirmationPosts: 0, deletes: 0, originalFunctionalScopesReused: true, ownedOrigin5175: true });
}

async function visualV13Capture() {
  rows[0].name = '합성 본관';
  rows[0].address = '합성시 예시로 12';
  rows[0].locationGuide = '<b>정문 안내</b>\n엘리베이터를 이용하세요.';
  rows[0].createdAt = '2026-11-25T01:00:00.000Z';
  rows[0].updatedAt = '2026-11-26T02:00:00.000Z';
  for (const [width, theme] of [[1440, 'light'], [360, 'dark']]) {
    if (width === 360) { rows[0].address = null; rows[0].locationGuide = null; }
    await go(); await select();
    stage = 'v13-basic-ready-' + width;
    await wait(() => inspect(() => {
      const card = document.querySelector('.resource-basic-card');
      return !!card?.querySelector('.building-fields') && [...card.querySelectorAll('button')]
        .some(node => node.textContent === '기본 정보 수정' && !node.disabled);
    }));
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false });
    if (await inspect(() => document.documentElement.dataset.theme) !== theme) await pointer('.theme-switch');
    stage = 'v13-viewport-geometry-' + width;
    const geometry = await inspect(async (building) => {
      await document.fonts.ready;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let text;
      while ((text = walker.nextNode())) if (text.textContent.includes('@')) text.parentElement.style.visibility = 'hidden';
      const card = document.querySelector('.resource-basic-card');
      card.scrollIntoView({ block: 'center' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const lists = card.querySelectorAll('dl.building-fields');
      const list = lists[0]; const fields = [...list.children];
      const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const rects = fields.map(rect);
      const gaps = rects.slice(1).map((r, i) => r.top - rects[i].bottom);
      const styles = fields.map(node => { const s = getComputedStyle(node); return { paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, borderBottomWidth: s.borderBottomWidth, borderBottomStyle: s.borderBottomStyle, gap: s.gap }; });
      const values = fields.map(node => node.querySelector('dd').textContent);
      const expected = [building.name, building.address || '등록된 주소가 없습니다.', '한국 표준시', building.locationGuide || '등록된 위치 안내가 없습니다.',
        new Date(building.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }), new Date(building.updatedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })];
      const guide = fields[3].querySelector('dd'); const r = rect(card);
      const edit = [...card.querySelectorAll('button')].find(node => node.textContent === '기본 정보 수정');
      return { width: innerWidth, height: innerHeight, scrollX, scrollY, card: r, listCount: lists.length,
        labels: fields.map(node => node.querySelector('dt')?.textContent), directRows: fields.every(node => node.matches('div') && node.parentElement === list),
        valuesMatch: JSON.stringify(values) === JSON.stringify(expected), gaps, styles, rowRects: rects,
        guidePlain: !guide.querySelector('*') && guide.textContent === expected[3], guideWhiteSpace: getComputedStyle(guide).whiteSpace,
        lineBreakPreserved: !building.locationGuide || guide.textContent.includes('\n'), emptyAddress: building.address !== null || values[1] === '등록된 주소가 없습니다.',
        emptyGuide: building.locationGuide !== null || values[3] === '등록된 위치 안내가 없습니다.',
        editEnabled: !!edit && !edit.disabled, editRect: rect(edit), theme: document.documentElement.dataset.theme,
        noOverflow: document.documentElement.scrollWidth <= innerWidth,
        cardInside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        mobileStacked: innerWidth !== 360 || fields.every(node => node.querySelector('dd').getBoundingClientRect().top >= node.querySelector('dt').getBoundingClientRect().bottom),
        skipLinkOverlapsCard: [...document.querySelectorAll('a')].filter(node => node.textContent.trim() === '본문 바로가기').some(node => {
          const s = node.getBoundingClientRect(); return s.right > r.left && s.left < r.right && s.bottom > r.top && s.top < r.bottom;
        }) };
    }, rows[0]);
    observations.push({ v13BasicGeometry: width, geometry });
    stage = 'v13-layout-assert-' + width;
    check(geometry.width === width && geometry.theme === theme && geometry.listCount === 1 && geometry.directRows
      && JSON.stringify(geometry.labels) === JSON.stringify(['건물명', '주소', '시간대', '위치 안내', '등록 시각', '최근 수정'])
      && geometry.valuesMatch && geometry.gaps.every(gap => Math.abs(gap) < 0.01)
      && geometry.styles.every(style => style.paddingTop === '12px' && style.paddingBottom === '12px' && style.borderBottomWidth === '1px' && style.borderBottomStyle === 'solid')
      && geometry.guidePlain && geometry.guideWhiteSpace === 'pre-wrap' && geometry.lineBreakPreserved
      && geometry.emptyAddress && geometry.emptyGuide && geometry.editEnabled && geometry.noOverflow && geometry.cardInside
      && geometry.mobileStacked && !geometry.skipLinkOverlapsCard);
    check(await inspect(values => values.every(value => !document.body.innerText.includes(value))
      && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password'), fixture.privateValues));
    stage = 'v13-viewport-screenshot-' + width;
    const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = `v13-basic-${attempt}-${width}-${theme}.png`;
    writeFileSync(new URL('../artifacts/UI03/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
    captures.push({ file, syntheticOnly: true, emailMasked: true, tokenAndSecretsAbsent: true, viewportOnly: true });
  }
  check(captures.length === 2 && [...counts.keys()].every(key => key.startsWith('GET ')));
  observations.push({ v13VisualOnly: true, confirmationPosts: 0, previewPosts: 0, deletes: 0, originalFunctionalScopesReused: true, ownedOrigin5175: true });
}

async function visualV14Capture() {
  check(fixture.states.member.access === 'MEMBER' && fixture.states.member.user.role === 'MEMBER'
    && fixture.states.member.user.status === 'ACTIVE' && fixture.states.member.assurance === 'PASSWORD_ONLY');
  rows[0].name = '합성 본관';
  rows[0].address = '합성시 예시로 12';
  rows[0].locationGuide = '<b>정문 안내</b>\n엘리베이터를 이용하세요.';
  rows[0].createdAt = '2026-11-25T01:00:00.000Z';
  rows[0].updatedAt = '2026-11-26T02:00:00.000Z';
  for (const [width, theme] of [[1440, 'light'], [360, 'dark']]) {
    if (width === 360) { rows[0].address = null; rows[0].locationGuide = null; }
    await go('/buildings', 'member'); await select();
    stage = 'v14-basic-ready-' + width;
    await wait(() => inspect(() => {
      const card = document.querySelector('.building-detail');
      return !!card?.querySelector('.building-fields') && card.querySelectorAll('.building-fields > div').length === 4
        && document.querySelector('.building-workspace')?.getAttribute('aria-busy') === 'false'
        && document.querySelector('[role=tab][aria-selected=true]')?.textContent === '건물 안내';
    }));
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false });
    if (await inspect(() => document.documentElement.dataset.theme) !== theme) await pointer('.theme-switch');
    stage = 'v14-viewport-geometry-' + width;
    const geometry = await inspect(async (building) => {
      await document.fonts.ready;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let text;
      while ((text = walker.nextNode())) if (text.textContent.includes('@')) text.parentElement.style.visibility = 'hidden';
      const card = document.querySelector('.building-detail');
      card.scrollIntoView({ block: 'center' });
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const lists = card.querySelectorAll('dl.building-fields');
      const list = lists[0]; const fields = [...list.children];
      const rect = node => { const r = node.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; };
      const rects = fields.map(rect);
      const gaps = rects.slice(1).map((r, i) => r.top - rects[i].bottom);
      const styles = fields.map(node => { const s = getComputedStyle(node); return { paddingTop: s.paddingTop, paddingBottom: s.paddingBottom, borderBottomWidth: s.borderBottomWidth, borderBottomStyle: s.borderBottomStyle, gap: s.gap }; });
      const values = fields.map(node => node.querySelector('dd').textContent);
      const expected = [building.name, building.address || '등록된 주소가 없습니다.', '한국 표준시', building.locationGuide || '등록된 위치 안내가 없습니다.'];
      const guide = fields[3].querySelector('dd'); const r = rect(card);
      return { width: innerWidth, height: innerHeight, scrollX, scrollY, card: r, listCount: lists.length,
        labels: fields.map(node => node.querySelector('dt')?.textContent), directRows: fields.every(node => node.matches('div') && node.parentElement === list),
        valuesMatch: JSON.stringify(values) === JSON.stringify(expected), gaps, styles, rowRects: rects,
        guidePlain: !guide.querySelector('*') && guide.textContent === expected[3], guideWhiteSpace: getComputedStyle(guide).whiteSpace,
        lineBreakPreserved: !building.locationGuide || guide.textContent.includes('\n'), emptyAddress: building.address !== null || values[1] === '등록된 주소가 없습니다.',
        emptyGuide: building.locationGuide !== null || values[3] === '등록된 위치 안내가 없습니다.',
        publicRoute: location.pathname === '/buildings', noSeparateLocationSection: !card.querySelector('[role=tabpanel]:not([hidden]) > section'), theme: document.documentElement.dataset.theme,
        noOverflow: document.documentElement.scrollWidth <= innerWidth,
        cardInside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
        mobileStacked: innerWidth !== 360 || fields.every(node => node.querySelector('dd').getBoundingClientRect().top >= node.querySelector('dt').getBoundingClientRect().bottom),
        skipLinkOverlapsCard: [...document.querySelectorAll('a')].filter(node => node.textContent.trim() === '본문 바로가기').some(node => {
          const s = node.getBoundingClientRect(); return s.right > r.left && s.left < r.right && s.bottom > r.top && s.top < r.bottom;
        }) };
    }, rows[0]);
    observations.push({ v14PublicGeometry: width, geometry });
    stage = 'v14-layout-assert-' + width;
    check(geometry.width === width && geometry.theme === theme && geometry.listCount === 1 && geometry.directRows
      && JSON.stringify(geometry.labels) === JSON.stringify(['건물명', '주소', '시간대', '위치 안내'])
      && geometry.valuesMatch && geometry.gaps.every(gap => Math.abs(gap) < 0.01)
      && geometry.styles.every(style => style.paddingTop === '12px' && style.paddingBottom === '12px' && style.borderBottomWidth === '1px' && style.borderBottomStyle === 'solid')
      && geometry.guidePlain && geometry.guideWhiteSpace === 'pre-wrap' && geometry.lineBreakPreserved
      && geometry.emptyAddress && geometry.emptyGuide && geometry.publicRoute && geometry.noSeparateLocationSection && geometry.noOverflow && geometry.cardInside
      && geometry.mobileStacked && !geometry.skipLinkOverlapsCard);
    check(await inspect(values => values.every(value => !document.body.innerText.includes(value))
      && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password'), fixture.privateValues));
    stage = 'v14-viewport-screenshot-' + width;
    const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const file = `v14-basic-${attempt}-${width}-${theme}.png`;
    writeFileSync(new URL('../artifacts/UI03/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
    captures.push({ file, syntheticOnly: true, emailMasked: true, tokenAndSecretsAbsent: true, viewportOnly: true });
  }
  check(captures.length === 2 && [...counts.keys()].every(key => key.startsWith('GET ')));
  observations.push({ v14VisualOnly: true, confirmationPosts: 0, previewPosts: 0, deletes: 0, originalFunctionalScopesReused: true, ownedOrigin5175: true });
}

try {
  mkdirSync(new URL('../artifacts/UI03/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/UI03/', import.meta.url).pathname, 'chrome-')));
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
    const path = new URL(event.response.url).pathname;
    if (path === '/api/auth/logout' && event.response.status === 204) logout204++;
    if (path.startsWith('/api/') && event.response.status === 200) completed200.set(path, (completed200.get(path) ?? 0) + 1);
  });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== web || (visualV13 || visualV14) && url.pathname.startsWith('/api/') && event.request.method !== 'GET' || !url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method)) {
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
  if (only === 'screen') {
    if (!refreshOnly) {
    await go(); await select();
    if (!screenTail) {
    stage = 'screen-basic-four-cards';
    check(await inspect(() => document.querySelector('[aria-label="건물 상세 영역"]').querySelectorAll('[role=tab]').length === 4
      && document.querySelectorAll('.resource-basic-card').length === 4 && !document.querySelector('.floor-accordion-detail')));
    mode = 'newer-floor';
    await inspect(() => document.querySelector('[role=tab][aria-selected=true]').focus()); await key('ArrowRight', 'ArrowRight', 39);
    await floorReady(); await accordion();
    stage = 'screen-latest-row-accordion-structure';
    const structure = await inspect(() => {
      const open = document.querySelector('.floor-accordion-trigger[aria-expanded=true]');
      return { single: document.querySelectorAll('.floor-accordion-detail').length === 1, noNestedButton: !!open && !open.querySelector('button'),
        nextRegion: !!open?.nextElementSibling?.matches('.floor-accordion-detail[role=region]'),
        latestHeader: !!open?.textContent.includes('단건 최신 합성 층'), actionsInside: !!open?.nextElementSibling?.querySelector('.review-actions button') };
    });
    observations.push({ latestAccordionStructure: structure }); check(Object.values(structure).every(Boolean));
    await button('층 정보 수정');
    await accordion(2);
    stage = 'screen-switch-floor-discards-editor';
    const switched = await inspect(() => ({ oneRegion: document.querySelectorAll('.floor-accordion-detail').length === 1,
      noOldEditor: !document.querySelector('[name=floorName]'), oneExpanded: document.querySelectorAll('.floor-accordion-trigger[aria-expanded=true]').length === 1,
      secondExpanded: document.querySelector('.floor-accordion-item:nth-of-type(2) .floor-accordion-trigger')?.getAttribute('aria-expanded') === 'true' }));
    observations.push({ switchedAccordion: switched }); check(Object.values(switched).every(Boolean));
    } else {
      await tab('층'); await floorReady(); await accordion(2);
      observations.push({ previousLatestHeaderAndAccordionStructurePassReused: true });
    }
    stage = 'screen-native-floor-focus-prepare';
    const focus = await inspect(() => {
      const header = document.querySelector('.floor-accordion-item:nth-of-type(2) .floor-accordion-trigger');
      const initiallyFocused = document.activeElement === header;
      header.focus();
      window.__accordionNative = { trustedKey: false, trustedClick: false, clickCount: 0 };
      header.addEventListener('keydown', event => { window.__accordionNative.trustedKey = event.isTrusted && event.key === 'Enter'; }, { once: true });
      header.addEventListener('click', event => { window.__accordionNative.trustedClick = event.isTrusted; window.__accordionNative.clickCount++; }, { once: true });
      return { initiallyFocused, enabled: !header.disabled, visible: !!header.getClientRects().length,
        targetFocused: document.activeElement === header, documentFocused: document.hasFocus() };
    });
    observations.push({ explicitNativeHeaderFocusPreparation: focus });
    check(focus.enabled && focus.visible && focus.targetFocused && focus.documentFocused);
    stage = 'screen-native-floor-collapse';
    await key('Enter', 'Enter', 13, '\r');
    await wait(() => inspect(() => !document.querySelector('.floor-accordion-detail')));
    const native = await inspect(() => window.__accordionNative);
    observations.push({ floorCollapseNative: native }); check(native.trustedKey && native.trustedClick && native.clickCount === 1);
    } else observations.push({ previousStructureAndNativeCollapsePassReused: true });
    mode = 'normal'; offPage = true; await enterSpaces('admin', 2);
    stage = 'screen-single-refresh-control';
    check(await inspect(() => [...document.querySelectorAll('.space-section button')].filter(node => node.textContent === '층·공간 새로고침').length === 1
      && ![...document.querySelectorAll('.space-section button')].some(node => ['층 선택 목록 새로고침', '공간 목록 새로고침'].includes(node.textContent))));
    const paths = [parentPath(), parentPath() + '/floors', floorPath(2), spacePath(2)];
    const before = paths.map(path => count(path)); const amenities = count('/api/amenities');
    parentMetaChanged = true; await button('층·공간 새로고침'); await spaceReady();
    stage = 'screen-refresh-exact-request-counts';
    check(paths.every((path, index) => count(path) === before[index] + 1) && count('/api/amenities') === amenities);
    stage = 'screen-refresh-preserves-tab-outside-floor-parent-meta';
    check(await inspect(id => document.querySelector('[role=tab][aria-selected=true]').textContent === '공간'
      && document.querySelector('[name=spaceFloorId]').value === id && !!document.querySelector(`[name=spaceFloorId] option[value="${id}"]`)
      && document.querySelector('.building-detail-heading').textContent.includes('새로 확인한 합성 건물'), floorRows[2].id));
    partial = true; const reads = count(spacePath(2)); await button('층·공간 새로고침'); await spaceReady();
    stage = 'screen-partial-not-success';
    check(await inspect(() => document.body.innerText.includes('전체 새로고침이 완료되지 않았습니다.')
      && !document.querySelector('[aria-label="공간 목록"],.space-form')) && count(spacePath(2)) === reads);
    partial = false; await button('층·공간 새로고침'); await spaceReady();
    missingFloor = true; await button('층·공간 새로고침'); await spaceReady();
    stage = 'screen-floor404-clears-selection';
    check(await inspect(() => document.querySelector('[name=spaceFloorId]').value === ''
      && !document.querySelector('[aria-label="공간 목록"]') && document.body.innerText.includes('선택과 공간 목록을 비웠습니다.')));
    missingFloor = false; missingParent = true; await button('층·공간 새로고침');
    stage = 'screen-parent404-clears-parent';
    await wait(() => inspect(() => !document.querySelector('.building-detail-heading')));
    missingParent = false; offPage = false; await enterSpaces('member');
    stage = 'screen-public-single-refresh';
    check(await inspect(() => [...document.querySelectorAll('.space-section button')].filter(node => node.textContent === '층·공간 새로고침').length === 1));
    await enterSpaces(); holdPath = parentPath(); await button('층·공간 새로고침'); await wait(() => !!held);
    const networkId = held.networkId; const oldLogout = logout204; const oldAnon = anonymousReads;
    await pointer('.account-trigger'); await pointer('.account-menu-logout');
    stage = 'screen-late-logout204-anonymous-and-cancel';
    await wait(() => logout204 === oldLogout + 1 && anonymousReads > oldAnon); await wait(() => canceled.has(networkId));
    await go('/login', 'anonymous'); await fill('email', fixture.states.other.user.email); await fill('password', fixture.newPassword); await button('로그인');
    stage = 'screen-late-other-account-ready';
    await wait(() => inspect(name => document.querySelector('.account-trigger')?.textContent.includes(name), fixture.states.other.user.name));
    let accepted = true; try { await reply(held.requestId, ...held.value); } catch { accepted = false; } held = null;
    stage = 'screen-late-storage-editor-absent';
    check(await inspect(() => !document.querySelector('.space-form,.floor-accordion-detail') && sessionStorage.length === 0
      && Object.keys(localStorage).every(key => key === 'space-hub.theme')));
    observations.push({ fourTabsAndSingleRowAccordionWithLatestHeader: true, nativeFloorHeaderKeyboard: true,
      unifiedRefreshOneReadPerRequiredEndpointAndCachedAmenities: true, offPageSelectionAndParentMetaPreserved: true,
      partialNotSuccessAnd404Clear: true, publicOneRefresh: true, actorRefreshActuallyCanceled: true,
      lateFulfillAccepted: accepted, rejectedFulfillNotDomDelivery: !accepted });
  }
  if (only === 'bulk') {
    await go(); await select(); await button('운영 중지 준비'); await fill('reason', fixture.reason);
    const deactivate = parentPath() + '/deactivate'; const beforeStop = count(deactivate, 'POST');
    await button('운영 중지 내용 확인'); check(count(deactivate, 'POST') === beforeStop);
    await button('운영 중지 확정'); await listReady();
    await wait(() => inspect(() => [...document.querySelectorAll('button')].some(node => node.textContent === '재활성화 준비')));
    await button('재활성화 준비'); await fill('reason', fixture.reason); await button('재활성화 내용 확인'); await button('재활성화 확정'); await listReady();
    await tab('층'); await floorReady();
    check(await inspect(() => [...document.querySelectorAll('.floor-accordion-status')].every(node => node.textContent === '운영 중지')));
    await accordion(); await button('층 활성화 준비'); await fill('floorReason', fixture.reason);
    const floorReactivate = floorPath() + '/reactivate'; const floorBefore = count(floorReactivate, 'POST');
    await button('층 활성화 내용 확인'); check(count(floorReactivate, 'POST') === floorBefore);
    await button('층 활성화 확정'); await floorReady();
    await wait(() => inspect(() => document.body.innerText.includes('층만 활성화했습니다. 하위 공간 상태는 유지됩니다.')));
    await tab('기본 정보'); await button('전체 하위 활성화'); await bulkPreview();
    check(await inspect(impact => document.querySelector('.resource-activation').textContent.includes('개별로 운영 중지했던 대상도 포함')
      && [...document.querySelectorAll('.resource-activation .deletion-impact dd')].every((node, index) => Number(node.textContent.replace('개', '')) === Object.values(impact)[index]), lastActivation.impact));
    const activatePath = parentPath() + '/descendants/activate'; const confirmBefore = count(activatePath, 'POST');
    await button('하위 활성화 취소'); check(count(activatePath, 'POST') === confirmBefore);
    await button('전체 하위 활성화'); await bulkPreview(); await button('전체 하위 활성화 확정');
    await wait(() => inspect(() => !document.querySelector('.resource-activation') && !!document.querySelector('.resource-basic-card')));
    check(count(activatePath, 'POST') === confirmBefore + 1);
    await button('전체 하위 활성화'); await bulkPreview();
    check(await inspect(() => document.body.innerText.includes('변경할 대상이 없습니다.')));
    await button('하위 활성화 취소');
    for (const failure of ['bulk-stale', 'bulk-lost']) {
      await button('전체 하위 활성화'); await bulkPreview(); mode = failure;
      const before = count(activatePath, 'POST'); await button('전체 하위 활성화 확정');
      await wait(() => inspect(() => !!document.querySelector('.resource-activation [role=alert]')));
      check(count(activatePath, 'POST') === before + 1);
      if (failure === 'bulk-stale') {
        check(await inspect(() => !document.querySelector('.resource-activation .deletion-impact')));
        mode = 'normal'; await button('하위 활성화 영향 조회'); await wait(() => inspect(() => !!document.querySelector('.resource-activation .deletion-impact')));
        check(count(activatePath, 'POST') === before + 1); await button('하위 활성화 취소');
      } else {
        check(await inspect(() => [...document.querySelectorAll('.resource-activation button')].find(node => node.textContent === '하위 활성화 영향 조회').disabled));
        mode = 'normal'; await button('대상 목록 다시 확인'); await listReady(); check(count(activatePath, 'POST') === before + 1);
      }
    }
    await tab('층'); await floorReady(); await accordion();
    await pointer('.floor-accordion-detail button', '전체 하위 활성화'); await bulkPreview();
    check(lastActivation.target.kind === 'FLOOR' && lastActivation.impact.floorsToActivate === 0 && lastActivation.impact.floorsAlreadyActive === 0);
    await button('하위 활성화 취소');
    await tab('기본 정보'); await button('전체 하위 활성화'); await fill('activationReason', fixture.reason);
    holdPath = parentPath() + '/descendants/activation-preview'; await button('하위 활성화 영향 조회'); await wait(() => !!held);
    const pending = held.networkId; await tab('층'); await wait(() => canceled.has(pending));
    let accepted = true; try { await reply(held.requestId, ...held.value); } catch { accepted = false; } held = null;
    check(await inspect(() => !document.querySelector('.resource-activation') && sessionStorage.length === 0));
    observations.push({ upperOnlyAndFloorOnlyTwoStageUi: true, allDescendantsWarningAndExactFourCounts: true,
      cancelNoConfirmAndConfirmOnce: true, zeroAffectedMessage: true, staleNeedsPreviewAndLostNoRetry: true,
      floorTargetNoFloorCounts: true, actualTabCancelOfPreview: true, lateFulfillAccepted: accepted, rejectedFulfillNotDomDelivery: !accepted });
  }
  if (only === 'dialog') {
    rows[0].status = 'INACTIVE'; floorRows.forEach(row => { row.status = 'INACTIVE'; }); spaceRows.forEach(row => { row.status = 'INACTIVE'; });
    await openSpaceDelete();
    check(await inspect(preview => {
      const node = document.querySelector('dialog[open]');
      return node.matches(':modal') && document.activeElement?.textContent === '취소' && node.querySelector('h2').textContent === '공간 삭제 확인'
        && node.querySelectorAll('.deletion-impact dd').length === 7 && preview.target.kind === 'SPACE'
        && preview.impact.buildings === 0 && preview.impact.floors === 0 && preview.impact.spaces === 1
        && !document.documentElement.outerHTML.includes(preview.confirmationToken);
    }, lastPreview));
    const authBefore = count('/api/auth/session');
    for (const [index, modifiers] of [[1, 0], [2, 0], [3, 1], [4, 0]]) {
      stage = 'space-dialog-native-key-' + index; await key('Tab', 'Tab', 9, undefined, modifiers);
      const focus = await inspect(() => ({ inside: !!document.querySelector('dialog[open]')?.contains(document.activeElement),
        focused: document.hasFocus(), events: window.__f20Focus, authBootstrap: !!document.querySelector('.auth-bootstrap') }));
      observations.push({ dialogKey: index, shift: modifiers === 1, focus, authGets: count('/api/auth/session') });
      check(focus.inside && focus.focused && !focus.authBootstrap && count('/api/auth/session') === authBefore);
    }
    const target = spacePath() + '/' + spaceRows[0].id; const before = count(target, 'DELETE');
    stage = 'space-dialog-native-escape'; await key('Escape', 'Escape', 27);
    check(await inspect(() => !document.querySelector('dialog[open]') && document.activeElement?.textContent === '공간 삭제'));
    await button('공간 삭제'); await dialogReady(); await pointer('dialog button', '취소');
    check(count(target, 'DELETE') === before);
    await button('공간 삭제'); await dialogReady();
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 2, y: 2, button: 'left', buttons: 1, clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 2, y: 2, button: 'left', buttons: 0, clickCount: 1 });
    await wait(() => inspect(() => !document.querySelector('dialog[open]'))); check(count(target, 'DELETE') === before);
    await button('공간 삭제'); await dialogReady();
    stage = 'space-dialog-native-final'; await key('Tab', 'Tab', 9);
    check(await inspect(() => document.activeElement?.textContent === '최종 삭제'));
    await key('Enter', 'Enter', 13, '\r'); await spaceReady();
    await wait(() => inspect(() => !document.querySelector('dialog[open],[aria-label="선택한 공간 상세"]')));
    check(count(target, 'DELETE') === before + 1 && spaceRows.length === fixture.spaces.length - 1);
    observations.push({ inactiveAncestorsSpaceDeleteAllowed: true, nativeTabShiftEscapeCancelBackdrop: true,
      cancelDeleteZeroAndFinalNativeEnterDeleteOne204: true, parentAndSiblingPreserved: true });
  }
  if (visualV12) await visualV12Capture();
  if (visualV13) await visualV13Capture();
  if (visualV14) await visualV14Capture();
  if (only === 'capture' && !visualV12 && !visualV13 && !visualV14) {
    await go(); await select(); await screenshot('basic', 1440, 'light');
    await tab('층'); await floorReady(); await accordion(); await screenshot('floor-accordion', 1440, 'dark');
    await enterSpaces(); await selectSpace(); await screenshot('spaces', 360, 'light');
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 1100, deviceScaleFactor: 1, mobile: false });
    if (await inspect(() => document.documentElement.dataset.theme) !== 'dark') await pointer('.theme-switch');
    await button('공간 삭제'); await dialogReady(); await screenshot('space-dialog', 360, 'dark', true);
    check(captures.length === 4 && [...counts.keys()].every(key => key.startsWith('GET ')));
    observations.push({ representativeOnly: true, captures: 4, writes: 0, existingFunctionalScopesReused: true });
  }
  check(!blocked && !fixtureFault && !browser.interceptionError);
  results.push({ scope: only, result: 'PASS' });
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): ([A-Za-z.]+)$/.exec(failure?.message ?? '');
  observations.push({ failureStage: stage, classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT'
    : failure?.message === 'SAFE_EVALUATION' ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT', cdpMethod: cdp?.[2] ?? null });
  if (browser) try { observations.push({ readiness: await inspect(() => ({ basicCards: document.querySelectorAll('.resource-basic-card').length,
    accordion: document.querySelectorAll('.floor-accordion-detail').length, spaceSelect: !!document.querySelector('[name=spaceFloorId]'),
    bulk: !!document.querySelector('.resource-activation'), dialog: !!document.querySelector('dialog[open]'),
    account: !!document.querySelector('.account-trigger') })) }); } catch {}
  results.push({ scope: only, result: 'FAIL' });
} finally {
  if (browser) await browser.close();
  const report = { feature: 'UI03', scope: only, attempt: Number(attempt), timestamp: new Date().toISOString(), result: process.exitCode ? 'FAIL' : 'PASS',
    retry: 0, results, observations, captures, blocked, fixtureFault, realApiWrites: 0, realDatabase: false, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/UI03/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/UI03/browser-${only}-${attempt}.json`, import.meta.url), serialized); console.log(serialized);
}
