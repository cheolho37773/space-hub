import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { f16Preview } from '../fixtures/f16-preview.mjs';

const attempt = process.argv[2];
const only = process.argv[3];
if (!/^[123]$/.test(attempt ?? '') || only && !['workflow', 'errors', 'late', 'layout'].includes(only)) throw new Error('Explicit F16 UI scope required');
const fixture = f16Preview();
const check = value => assert.equal(Boolean(value), true);
const web = 'http://127.0.0.1:5174';
const api = '/api/auth/account';
const results = [];
const observations = [];
const captures = [];
const counts = new Map();
const canceled = new Set();
let browser;
let stage = 'browser';
let identity = 'member';
let mode = 'normal';
let rows = structuredClone(fixture.rows);
let holdPath;
let held;
let blocked = 0;
let fixtureFault = false;
let logout204 = 0;
let anonymousReads = 0;
const state = () => fixture.states[identity];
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
async function go(path = '/account', as = 'member', ready = true) {
  stage = 'navigate-' + path;
  identity = as;
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  await browser.send('Page.navigate', { url: web + path });
  await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), path));
  if (path === '/account' && ready) await accountReady();
}
async function accountReady() {
  stage = 'account-ready';
  await wait(() => inspect(() => !!document.querySelector('[aria-label="계정 기본 정보"] dl')
    && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '계정 정보 새로 확인')?.disabled === false));
}
async function pointer(selector, text = null) {
  stage = 'pointer-ready-' + (text ?? 'control');
  await wait(() => inspect((query, label) => [...document.querySelectorAll(query)].filter(node =>
    (label === null || node.textContent.trim() === label) && !node.disabled && node.getClientRects().length).length === 1, selector, text));
  const point = await inspect((query, label) => {
    const node = [...document.querySelectorAll(query)].find(node => label === null || node.textContent.trim() === label);
    node.scrollIntoView({ block: 'center' });
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, selector, text);
  stage = 'pointer-click-' + (text ?? 'control');
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}
const button = label => pointer('button', label);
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
  check(await inspect(key => { const node = document.querySelector(`[name="${key}"]`); node.focus(); node.select();
    return document.activeElement === node && (node.selectionStart === null || node.selectionStart === 0 && node.selectionEnd === node.value.length); }, name));
  stage = 'fill-insert-' + name;
  await browser.send('Input.insertText', { text: value });
  check(await inspect((key, expected) => document.querySelector(`[name="${key}"]`)?.value === expected, name, value));
}
function body(request, expected) {
  const parsed = JSON.parse(request.postData ?? '{}');
  check(JSON.stringify(Object.keys(parsed).sort()) === JSON.stringify(Object.keys(expected).sort())
    && Object.entries(expected).every(([key, value]) => parsed[key] === value));
  check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === state().csrfToken));
}
function response(request) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  const key = method + ' ' + path;
  counts.set(key, (counts.get(key) ?? 0) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled: true } }];
  if (path === '/api/auth/session') { if (identity === 'anonymous') anonymousReads++; return [200, state()]; }
  if (path === api + '/profile') {
    if (method === 'GET') return [200, { profile: fixture.profiles[identity] }];
    check(method === 'PATCH');
    const input = JSON.parse(request.postData);
    body(request, { name: input.name, department: input.department, expectedVersion: fixture.profiles[identity].profileVersion });
    if (mode === 'conflict') return [409, error('ACCOUNT_PROFILE_CONFLICT')];
    if (mode === 'uncertain') return [503, error('SERVICE_NOT_READY')];
    check(input.name === '수정된 합성 회원' && input.department === null);
    fixture.profiles[identity] = { ...fixture.profiles[identity], name: input.name, department: null, profileVersion: input.expectedVersion + 1 };
    state().user.name = input.name;
    return [200, { profile: fixture.profiles[identity] }];
  }
  if (path === api + '/sessions' && method === 'GET') {
    if (mode === 'read-error') return [503, error('SERVICE_NOT_READY')];
    if (mode === 'empty') return [200, { items: [], nextCursor: null }];
    if (mode === 'page-outside') return [200, { items: [rows[1]], nextCursor: null }];
    return [200, { items: rows, nextCursor: null }];
  }
  if (path.startsWith(api + '/sessions/') && method === 'DELETE') {
    check(!request.postData);
    check(Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === state().csrfToken));
    const target = rows.find(row => row.id === path.split('/').at(-1));
    check(!!target);
    if (target.current) identity = 'anonymous';
    else rows = rows.filter(row => row.id !== target.id);
    return [204, null];
  }
  if (path === api + '/sessions/revoke-others') { body(request, {}); rows = rows.filter(row => row.current); return [200, { revokedCount: 3 }]; }
  if (path === api + '/sessions/revoke-all') { body(request, {}); identity = 'anonymous'; return [204, null]; }
  if (path === '/api/auth/logout') { body(request, {}); identity = 'anonymous'; return [204, null]; }
  if (path === '/api/auth/login') {
    body(request, { email: fixture.states.other.user.email, password: fixture.newPassword });
    identity = 'other'; return [200, state()];
  }
  throw new Error('SAFE_UNREGISTERED_API');
}
async function reply(id, status, value) {
  await browser.send('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(value)).toString('base64') }) });
}
async function layout(width, capture = false) {
  stage = 'layout-' + width;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  const geometry = await inspect(() => {
    const [a, b] = [...document.querySelectorAll('.account-settings-columns > .auth-card')].map(node => node.getBoundingClientRect());
    return { width: innerWidth, overflow: document.documentElement.scrollWidth > innerWidth, topDifference: Math.abs(a.top - b.top), stacked: b.top >= a.bottom };
  });
  check(!geometry.overflow && (width === 1440 ? geometry.topDifference <= 1 : geometry.stacked));
  observations.push({ layout: geometry });
  if (!capture) return;
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
    document.activeElement?.blur(); window.scrollTo(0, 0);
  }, state().user.email);
  check(await inspect(values => !document.querySelector('input,.mfa-secret,.mfa-qr,.temporary-password,.recovery-code-list')
    && values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const metrics = await browser.send('Page.getLayoutMetrics');
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width, height: Math.min(2400, metrics.cssContentSize.height), scale: 1 } });
  const file = attempt === '1' ? `account-${width}.png` : `account-v${attempt}-${width}.png`;
  writeFileSync(new URL('../artifacts/F16/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticData: true, emailHidden: true, credentialFieldsAbsent: true });
}
async function scenario(name, work) {
  if (only && only !== name) return;
  stage = name; await work(); results.push({ name, result: 'PASS' });
}
async function confirm() {
  stage = 'revoke-confirmation-focus';
  await wait(() => inspect(() => document.activeElement === document.querySelector('[aria-label="로그인 종료 확인"] h3')));
  await button('로그인 종료 확정');
}
async function disposition() {
  stage = 'late-after-cancel';
  check(held?.networkId && canceled.has(held.networkId));
  let value;
  try { await reply(held.requestId, ...held.value); value = 'ACCEPTED_AFTER_CANCEL'; }
  catch (failure) { check(failure.message === 'CDP command failed: Fetch.fulfillRequest'); value = 'REJECTED_AFTER_CANCEL'; }
  observations.push({ actualCancel: true, lateDisposition: value });
  held = null;
}

try {
  mkdirSync(new URL('../artifacts/F16/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/F16/', import.meta.url).pathname, 'chrome-')));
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
  if (only === 'layout') await scenario('layout', async () => {
    await go();
    for (const width of [1440, 360]) {
      await layout(width, true);
      stage = 'profile-information-readability-' + width;
      const geometry = await inspect(() => {
        const card = document.querySelector('[aria-label="계정 기본 정보"]');
        const groups = [...card.querySelectorAll('dl > div')];
        const email = groups.find(node => node.querySelector('dt')?.textContent.includes('이메일'));
        const name = groups.find(node => node.querySelector('dt')?.textContent === '이름');
        function lines(node) {
          const range = document.createRange(); range.selectNodeContents(node);
          return range.getClientRects().length;
        }
        return { allRowsUseCardWidth: groups.every(node => node.getBoundingClientRect().width >= card.clientWidth - 60),
          emailLabelLines: lines(email.querySelector('dt')), nameValueLines: lines(name.querySelector('dd')),
          nameValueWidth: name.querySelector('dd').getBoundingClientRect().width };
      });
      check(geometry.allRowsUseCardWidth && geometry.emailLabelLines === 1 && geometry.nameValueLines === 1 && geometry.nameValueWidth >= 120);
      observations.push({ profileInformationWidth: width, ...geometry });
    }
  });
  await scenario('workflow', async () => {
    holdPath = api + '/sessions';
    await go('/account', 'member', false); await wait(() => !!held);
    check(await inspect(() => document.body.innerText.includes('계정 정보를 확인하고 있습니다…')
      && !document.body.innerText.includes('이 페이지에 표시할 로그인 항목이 없습니다.')));
    await reply(held.requestId, ...held.value); held = null; await accountReady();
    await layout(1440, true); await layout(360, true);
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
    check(await inspect(ids => !document.querySelector('[name=email],[name=expectedVersion],[name=password]')
      && ids.every(id => !document.body.innerHTML.includes(id)), rows.map(row => row.id)));
    stage = 'keyboard-edit';
    await inspect(() => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '기본 정보 수정').focus());
    await key('Enter', 'Enter', 13, '\r');
    await fill('name', '수정된 합성 회원'); await fill('department', '');
    const beforePatch = count(api + '/profile', 'PATCH'); const beforeSession = count('/api/auth/session');
    await button('기본 정보 저장'); await accountReady();
    await wait(() => inspect(() => !document.querySelector('[aria-label="기본 정보 수정"]') && document.querySelector('.current-user')?.innerText.includes('수정된 합성 회원')));
    check(count(api + '/profile', 'PATCH') === beforePatch + 1 && count('/api/auth/session') === beforeSession + 1);
    await pointer('.account-login[data-current="false"] button'); await confirm(); await accountReady();
    await wait(() => inspect(() => document.querySelectorAll('.account-login').length === 1));
    await button('다른 로그인 모두 종료'); await confirm(); await accountReady();
    await wait(() => inspect(() => document.body.innerText.includes('다른 로그인 3건을 종료했습니다. 현재 로그인은 유지됩니다.')));
    observations.push({ keyboardEnterOpenedProfile: true, exactPatchReadonlySessionRefresh: true,
      deleteNoBody204: true, confirmationHeadingFocused: true, serverRevokedCountShown: true });
    await button('모든 로그인 종료'); await confirm();
    await wait(() => inspect(() => location.pathname === '/login' && document.body.innerText.includes('로그인을 종료했습니다. 다시 로그인해 주세요.')));
    check(identity === 'anonymous');
  });
  await scenario('errors', async () => {
    rows = structuredClone(fixture.rows); mode = 'page-outside'; await go();
    check(await inspect(() => !!document.querySelector('[aria-label="현재 로그인 요약"]') && !document.querySelector('.account-login[data-current="true"]')));
    mode = 'empty'; await button('로그인 목록 새로 확인'); await accountReady();
    await wait(() => inspect(() => document.body.innerText.includes('이 페이지에 표시할 로그인 항목이 없습니다.')));
    mode = 'read-error'; await button('로그인 목록 새로 확인'); await accountReady();
    check(await inspect(() => document.body.innerText.includes('계정 서비스에 연결할 수 없습니다.') && !document.body.innerText.includes('이 페이지에 표시할 로그인 항목이 없습니다.')));
    mode = 'conflict'; await button('계정 정보 새로 확인'); await accountReady();
    await button('기본 정보 수정'); await fill('name', '수정된 합성 회원');
    const patchBefore = count(api + '/profile', 'PATCH'); await button('기본 정보 저장'); await accountReady();
    check(await inspect(() => document.body.innerText.includes('다른 작업에서 변경되었습니다.')
      && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '기본 정보 수정')?.disabled === true));
    check(count(api + '/profile', 'PATCH') === patchBefore + 1);
    mode = 'uncertain'; await button('계정 정보 새로 확인'); await accountReady();
    await button('기본 정보 수정'); await fill('name', '수정된 합성 회원');
    const uncertainBefore = count(api + '/profile', 'PATCH'); await button('기본 정보 저장'); await accountReady();
    check(await inspect(() => document.body.innerText.includes('변경 결과를 먼저 확인해 주세요')
      && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '기본 정보 수정')?.disabled === true));
    check(count(api + '/profile', 'PATCH') === uncertainBefore + 1);
    mode = 'normal'; await go('/account', 'stale');
    check(await inspect(() => document.body.innerText.includes('추가 인증이 필요합니다')
      && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '기본 정보 수정')?.disabled === true));
    await go('/account', 'google');
    check(await inspect(() => !document.querySelector('a[href="/account/password"]') && !!document.querySelector('a[href="/security/login-methods"]')));
    for (const as of ['limited', 'recovery']) {
      const before = count(api + '/profile') + count(api + '/sessions');
      await go('/privacy', as);
      check(await inspect(() => document.querySelector('h1')?.textContent === '개인정보 안내'
        && document.body.innerText.includes('확정 전') && !/문의|연락처/.test(document.querySelector('.account-privacy-page').innerText)
        && !document.querySelector('.account-privacy-page a')));
      check(before === count(api + '/profile') + count(api + '/sessions'));
    }
    observations.push({ currentOutsidePageNotInvented: true, emptyAndReadFailureDistinct: true,
      conflictAndUncertainNoAutomaticRetry: true, staleAdminReadOnly: true, googleOnlyPasswordLinkAbsent: true,
      limitedAndRecoveryStaticPrivacyNoAccountApi: true });
  });
  await scenario('late', async () => {
    mode = 'normal'; rows = structuredClone(fixture.rows); await go();
    holdPath = api + '/profile'; await button('계정 정보 새로 확인'); await wait(() => !!held);
    const first = held.networkId; await pointer('a.brand'); await wait(() => canceled.has(first)); await disposition();
    await go();
    holdPath = api + '/sessions'; await button('로그인 목록 새로 확인'); await wait(() => !!held);
    const second = held.networkId; const previousLogout = logout204; const previousAnon = anonymousReads;
    await button('로그아웃');
    await wait(() => inspect(() => !document.querySelector('.current-user') && !!document.querySelector('a[href="/login"]')));
    check(logout204 === previousLogout + 1 && anonymousReads > previousAnon);
    await wait(() => canceled.has(second));
    await go('/login', 'anonymous');
    await fill('email', fixture.states.other.user.email); await fill('password', fixture.newPassword); await button('로그인');
    await wait(() => inspect(name => document.querySelector('.current-user')?.innerText.includes(name), fixture.states.other.user.name));
    await disposition();
    await go('/account', 'other');
    check(await inspect(oldName => !document.body.innerText.includes(oldName) && !document.querySelector('[aria-label="기본 정보 수정"]')
      && localStorage.length === 0 && sessionStorage.length === 0, fixture.states.member.user.name));
    observations.push({ logout204AndAnonymousReady: true, actualProfileAndSessionsCancel: true,
      newAccountOldNameAndEditorAbsent: true, storageEmpty: true });
  });
  check(!blocked && !fixtureFault && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): ([A-Za-z.]+)$/.exec(failure?.message ?? '');
  observations.push({ failureStage: stage, cdpMethod: cdp?.[2] ?? null, cdpTimeout: cdp?.[1] === 'timeout',
    classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT' : failure?.message === 'SAFE_EVALUATION'
      ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
  if (browser) try { observations.push({ readiness: await inspect(() => ({
    accountPage: !!document.querySelector('.account-settings-page'), profileForm: !!document.querySelector('[aria-label="기본 정보 수정"]'),
    currentUser: !!document.querySelector('.current-user'), sessionRows: document.querySelectorAll('.account-login').length,
    confirmation: !!document.querySelector('[aria-label="로그인 종료 확인"]'), storageEmpty: localStorage.length === 0 && sessionStorage.length === 0
  })) }); } catch {}
  results.push({ result: 'FAIL', stage });
} finally {
  if (browser) await browser.close();
  const report = { feature: 'F16', scope: only ?? 'all-ui', attempt: Number(attempt), timestamp: new Date().toISOString(), retry: 0,
    results, observations, captures, blocked, fixtureFault, realApiWrites: 0, remoteGoogle: false };
  const serialized = JSON.stringify(report, null, 2) + '\n';
  check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/F16/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/F16/browser-${only ?? 'all'}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
