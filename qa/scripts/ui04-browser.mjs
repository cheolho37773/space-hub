import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';

const attempt = process.argv[2];
if (!/^[123]$/.test(attempt ?? '')) throw new Error('Explicit UI04 attempt required');
const visualV11 = attempt === '2' && process.argv[3] === 'visual-v11';
const web = process.env.UI04_WEB_ORIGIN;
if (web !== 'http://127.0.0.1:5175') throw new Error('Owned UI04 origin required');
const fixture = ui03Preview();
fixture.buildings[0].name = '합성 건물';
fixture.buildings[0].locationGuide = '합성 위치 안내';
fixture.floors[0].name = '합성 1층';
fixture.spaces = fixture.spaces.slice(0, 2);
fixture.spaces.forEach((row, index) => {
  row.name = index ? '다음 합성 상담실' : '긴 이름을 확인하는 합성 회의실 안내';
  row.status = 'ACTIVE';
  row.guide = visualV11 ? '합성 이용 안내 <b>평문</b>' : '합성 이용 안내 · 실제 장소가 아닙니다.';
  row.amenities = [];
});
const check = value => assert.equal(Boolean(value), true);
const observations = [];
const captures = [];
const counts = new Map();
let stage = 'browser';
let browser;
let identity = 'admin';
let blocked = 0;
let fixtureFault = false;
let closed = false;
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

function response(request) {
  const path = new URL(request.url).pathname;
  check(request.method === 'GET');
  counts.set(path, (counts.get(path) ?? 0) + 1);
  if (path === '/api/auth/providers') return { google: { enabled: true } };
  if (path === '/api/auth/session') return fixture.states[identity];
  if (path === '/api/amenities') return { items: fixture.amenities };
  const admin = identity === 'admin';
  const prefix = admin ? '/api/admin/buildings' : '/api/buildings';
  const building = fixture.buildings[0];
  const floor = fixture.floors[0];
  const parent = prefix + '/' + building.id;
  const floorPath = parent + '/floors/' + floor.id;
  if (path === prefix) return { items: [admin ? building : fixture.publicBuilding(building)], nextCursor: null };
  if (path === parent) return { building: admin ? building : fixture.publicBuilding(building),
    ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) };
  if (path === parent + '/floors') return { items: [admin ? floor : fixture.publicFloor(floor)], nextCursor: null };
  if (path === floorPath) return { floor: admin ? floor : fixture.publicFloor(floor) };
  if (path === floorPath + '/spaces') return { items: fixture.spaces.map(row => admin ? row : fixture.publicSpace(row)), nextCursor: null };
  const space = fixture.spaces.find(row => path === floorPath + '/spaces/' + row.id);
  check(!!space);
  return { space: admin ? space : fixture.publicSpace(space) };
}
async function ready(index = null) {
  stage = 'space-ready-' + (index ?? 'list');
  await wait(() => inspect(index => {
    const headers = [...document.querySelectorAll('.space-accordion-trigger')];
    return headers.length === 2 && headers.every(node => !node.disabled)
      && (index === null || headers[index].getAttribute('aria-expanded') === 'true'
        && headers[index].nextElementSibling?.matches('.space-detail-card'));
  }, index));
}
async function enter(as) {
  identity = as;
  const path = as === 'admin' ? '/admin/buildings' : '/buildings';
  stage = 'navigate-' + as;
  await browser.send('Page.navigate', { url: web + path });
  await wait(() => inspect(path => location.pathname === path && document.querySelector('.building-list-row')?.disabled === false, path));
  await pointer('.building-list-row');
  await wait(() => inspect(() => !!document.querySelector('.building-detail-heading')));
  await tab('공간');
  stage = 'floor-selector-ready-' + as;
  await wait(() => inspect(() => {
    const node = document.querySelector('[name=spaceFloorId]');
    return node && !node.disabled && node.options.length === 2;
  }));
  check(await inspect(value => {
    const node = document.querySelector('[name=spaceFloorId]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, value);
    node.dispatchEvent(new Event('change', { bubbles: true }));
    return !!node.closest('.space-section');
  }, fixture.floors[0].id));
  await ready();
  stage = 'floor-selection-completed-' + as;
  check(await inspect(value => document.querySelector('[name=spaceFloorId]').value === value, fixture.floors[0].id));
}
async function nativeHeader(index, space = false) {
  stage = 'native-header-focus-' + index;
  await ready();
  const focus = await inspect(index => {
    const node = document.querySelectorAll('.space-accordion-trigger')[index];
    node.scrollIntoView({ block: 'center' });
    node.focus();
    return { enabled: !node.disabled, currentFocus: document.activeElement === node,
      documentFocused: document.hasFocus(), visible: node.getClientRects().length > 0 };
  }, index);
  observations.push({ nativeHeader: index, key: space ? 'Space' : 'Enter', focus });
  check(focus.enabled && focus.currentFocus && focus.documentFocused && focus.visible);
  stage = 'native-header-key-' + index;
  await key(space ? ' ' : 'Enter', space ? 'Space' : 'Enter', space ? 32 : 13, space ? ' ' : '\r');
}
async function structure(index, admin) {
  stage = 'inline-region-structure-' + identity + '-' + index;
  const facts = await inspect((index, admin) => {
    const items = [...document.querySelectorAll('.space-list > li.space-accordion-item')];
    const item = items[index];
    const header = item.firstElementChild;
    const region = header.nextElementSibling;
    const actions = [...region.querySelectorAll('button')];
    return { oneRegion: document.querySelectorAll('.space-detail-card').length === 1,
      directlyFollowingHeader: region.matches('section.space-detail-card[role=region]'),
      idMatched: header.getAttribute('aria-controls') === region.id && region.getAttribute('aria-labelledby') === header.id,
      expanded: header.getAttribute('aria-expanded') === 'true',
      noNestedButton: header.querySelectorAll('button').length === 0,
      beforeFollowingRow: !items[index + 1] || !!(region.compareDocumentPosition(items[index + 1]) & Node.DOCUMENT_POSITION_FOLLOWING),
      allActionsInside: admin ? ['공간 정보 수정', '공간 운영 중지 준비', '공간 삭제'].every(label => actions.some(node => node.textContent.trim() === label)) : actions.length === 0,
      allRegionsWithinListItems: [...document.querySelectorAll('.space-detail-card')].every(node => node.parentElement.matches('.space-accordion-item')),
      headerHeight: header.getBoundingClientRect().height };
  }, index, admin);
  observations.push({ inlineStructure: identity, index, facts });
  check(Object.values(facts).every(value => typeof value === 'number' ? value >= 44 : value));
}
async function connectedCard(width, admin) {
  stage = 'v11-connected-card-' + identity + '-' + width;
  const facts = await inspect((width, admin) => {
    const item = document.querySelector('.space-accordion-item');
    const header = item.querySelector('.space-accordion-trigger');
    const region = header.nextElementSibling;
    const outer = getComputedStyle(item);
    const head = getComputedStyle(header);
    const detail = getComputedStyle(region);
    const hr = header.getBoundingClientRect();
    const rr = region.getBoundingClientRect();
    const summary = header.querySelector('.space-accordion-summary');
    const status = header.querySelector('.space-accordion-status');
    const indicator = header.querySelector('.space-accordion-indicator');
    const sr = summary.getBoundingClientRect();
    const ir = indicator.getBoundingClientRect();
    const actions = region.querySelector('.review-actions');
    const buttons = [...(actions?.querySelectorAll('button') ?? [])];
    const fields = [...region.querySelectorAll('.space-information dt')].map(node => node.textContent);
    header.focus();
    return { width, outerBorderOne: outer.borderTopWidth === '1px' && outer.borderRightWidth === '1px',
      outerRadiusTen: outer.borderTopLeftRadius === '10px', outerClipped: outer.overflow === 'hidden',
      headerBorderZero: head.borderTopWidth === '0px' && head.borderBottomWidth === '0px',
      bodyTopLineOne: detail.borderTopWidth === '1px', bodySideBorderZero: detail.borderLeftWidth === '0px',
      bodyRadiusZero: detail.borderTopLeftRadius === '0px', bodyMarginZero: detail.marginTop === '0px',
      gapPixels: Math.abs(rr.top - hr.bottom), headerHeight: hr.height,
      summaryBeforeIndicator: sr.right <= ir.left,
      statusCorrect: admin ? status?.textContent === '운영 중' && sr.right <= status.getBoundingClientRect().left
        : !status && !fields.includes('운영 상태'),
      headerBodyDifferentBackground: head.backgroundColor !== detail.backgroundColor,
      noRepeatedLargeName: region.querySelectorAll('h4').length === 0,
      exactFields: fields.join('|') === (admin ? '유형|정원|운영 상태|설비|이용 안내' : '유형|정원|설비|이용 안내'),
      fieldSeparators: [...region.querySelectorAll('.building-fields > div')].every(node => getComputedStyle(node).borderBottomWidth === '1px'),
      guidePlainText: region.querySelector('.building-plain-text').textContent === '합성 이용 안내 <b>평문</b>'
        && !region.querySelector('.building-plain-text b'),
      actionsCorrect: admin ? buttons.map(node => node.textContent.trim()).join('|') === '공간 정보 수정|공간 운영 중지 준비|공간 삭제'
        && buttons.every(node => node.getBoundingClientRect().height >= 44)
        && buttons[2].classList.contains('button--danger') && getComputedStyle(actions).flexWrap === 'wrap'
        && (width === 1440 ? buttons.every(node => Math.abs(node.getBoundingClientRect().top - buttons[0].getBoundingClientRect().top) <= 1)
          : buttons.some(node => node.getBoundingClientRect().top > buttons[0].getBoundingClientRect().top))
        : !actions && region.querySelectorAll('button').length === 0,
      currentFocus: document.activeElement === header,
      noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth };
  }, width, admin);
  observations.push({ connectedCard: facts });
  check(Object.entries(facts).every(([key, value]) => key === 'width' ? value === width
    : key === 'gapPixels' ? value <= 1 : key === 'headerHeight' ? value >= 44 : value === true));
}
async function capture(name, width, dark) {
  stage = 'capture-prepare-' + name;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1200, deviceScaleFactor: 1, mobile: false });
  if (await inspect(() => document.documentElement.dataset.theme) !== (dark ? 'dark' : 'light')) await pointer('.theme-switch');
  await inspect(async () => {
    await document.fonts.ready;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (node.textContent.includes('@')) node.parentElement.style.visibility = 'hidden';
    const target = document.querySelector('.space-list');
    target.scrollIntoView({ block: 'center' });
  });
  if (visualV11) await connectedCard(width, identity === 'admin');
  const geometry = await inspect(() => {
    const list = document.querySelector('.space-list');
    const rect = list.getBoundingClientRect();
    return { width: innerWidth, height: innerHeight, scrollX, scrollY,
      rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
      withinViewport: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
      noOverflow: document.documentElement.scrollWidth <= innerWidth,
      nextRowVisible: document.querySelectorAll('.space-accordion-item')[1].getBoundingClientRect().bottom <= innerHeight,
      noSensitiveDom: !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password') };
  });
  observations.push({ captureGeometry: name, geometry });
  check(geometry.width === width && geometry.withinViewport && geometry.noOverflow && geometry.nextRowVisible && geometry.noSensitiveDom);
  check(await inspect(values => values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const path = `../artifacts/UI04/${name}-${attempt}.png`;
  writeFileSync(new URL(path, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ path: 'qa/artifacts/UI04/' + name + '-' + attempt + '.png', syntheticOnly: true, emailMasked: true });
}
try {
  mkdirSync(new URL('../artifacts/UI04/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/UI04/', import.meta.url).pathname, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== web || !url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method)) {
      blocked++;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (!url.pathname.startsWith('/api/')) {
      await browser.send('Fetch.continueRequest', { requestId: event.requestId });
      return;
    }
    try {
      const value = response(event.request);
      await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: 200,
        responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
        body: Buffer.from(JSON.stringify(value)).toString('base64') });
    } catch {
      fixtureFault = true;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    }
  });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1200, deviceScaleFactor: 1, mobile: false });
  if (visualV11) {
    await enter('admin');
    await pointer('.space-accordion-item:nth-child(1) > .space-accordion-trigger');
    await ready(0);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 1200, deviceScaleFactor: 1, mobile: false });
    await connectedCard(360, true);
    await capture('v11-admin-connected-1440-light', 1440, false);
    await enter('member');
    await pointer('.space-accordion-item:nth-child(1) > .space-accordion-trigger');
    await ready(0);
    await capture('v11-public-connected-360-dark', 360, true);
  } else {
  await enter('admin');
  await nativeHeader(0);
  await ready(0);
  await structure(0, true);
  await button('공간 정보 수정');
  stage = 'edit-form-within-selected-region';
  check(await inspect(() => !!document.querySelector('.space-detail-card form[aria-label="공간 수정"]')));
  await pointer('.space-accordion-item:nth-child(2) > .space-accordion-trigger');
  await ready(1);
  stage = 'row-switch-discards-edit';
  check(await inspect(() => !document.querySelector('form[aria-label="공간 수정"]')));
  await structure(1, true);
  await button('공간 운영 중지 준비');
  stage = 'state-form-within-region';
  check(await inspect(() => !!document.querySelector('.space-detail-card form[aria-label="공간 상태 변경"]')));
  await nativeHeader(1, true);
  stage = 'same-row-native-space-collapse-preserves-list-filter';
  await wait(() => inspect(value => !document.querySelector('.space-detail-card,form[aria-label="공간 상태 변경"]')
    && document.querySelectorAll('.space-accordion-trigger').length === 2
    && document.querySelector('[name=spaceFloorId]').value === value
    && document.querySelector('[name=spaceStatus]').value === 'ALL', fixture.floors[0].id));
  await button('공간 등록');
  stage = 'create-form-after-list';
  check(await inspect(() => {
    const form = document.querySelector('form[aria-label="공간 등록"]');
    const list = document.querySelector('.space-list');
    return form && !list.contains(form) && !!(list.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING);
  }));
  await button('공간 입력 취소');
  await nativeHeader(0);
  await ready(0);
  await capture('admin-inline-1440-light', 1440, false);
  await enter('member');
  await nativeHeader(0, true);
  await ready(0);
  await structure(0, false);
  stage = 'public-admin-actions-absent';
  check(await inspect(() => !document.querySelector('.space-scope .space-toolbar button,.space-detail-card button,.space-form')));
  await capture('public-inline-360-dark', 360, true);
  }
  check(captures.length === 2 && !blocked && !fixtureFault && !browser.interceptionError);
  if (!visualV11) observations.push({ nativeEnterAndSpace: true, explicitEnabledAndFocusPreparation: true,
    editSwitchAndStateCollapseDiscarded: true, createAfterList: true, publicAdminActionsZero: true,
    apiReadOnlyIntercepted: true, previousDeselectAbortAndLatestHeaderEvidenceReused: true });
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT'
    : failure?.message === 'SAFE_EVALUATION' ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
} finally {
  if (browser) { await browser.close(); closed = true; }
  const report = { feature: 'UI04', visualRevision: visualV11 ? 'v1.1' : 'v1.0', attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations, captures, blocked, fixtureFault,
    requests: [...counts].map(([path, count]) => ({ path, count })), browserAndProfileClosed: closed,
    realApiWrites: 0, realDatabase: false, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/UI04/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/UI04/browser-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
