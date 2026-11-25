import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui02Preview } from '../fixtures/ui02-preview.mjs';

const attempt = process.argv[2];
const scope = process.argv[3];
const captureOnly = process.argv[4] === 'capture-only';
const authTail = process.argv[4] === 'auth-tail';
const headerOnly = process.argv[4] === 'header-only';
const menuLogoutOnly = process.argv[4] === 'menu-logout-only';
if (headerOnly && (scope !== 'popup' || attempt !== '3')) throw new Error('UI02 header uses shared popup attempt 3');
if (menuLogoutOnly && (scope !== 'popup' || attempt !== '4')) throw new Error('UI02 menu logout uses approved popup attempt 4');
if ((!/^[123]$/.test(attempt ?? '') && !menuLogoutOnly) || !['popup', 'auth', 'theme', 'coverage'].includes(scope)) throw new Error('Explicit UI02 scope required');
const fixture = ui02Preview();
const check = value => assert.equal(Boolean(value), true);
const web = 'http://127.0.0.1:5174';
const themeKey = 'space-hub.theme';
const observations = [];
const captures = [];
const counts = new Map();
let browser;
let stage = 'browser';
let identity = 'member';
let mode = 'normal';
let blocked = 0;
let fault = false;
let holdPath;
let held;
let holdModule = false;
let heldModule;
let bootstrapId;
let logout204 = 0;
let anonymousReads = 0;
const current = () => fixture.states[identity];
const count = (path, method = 'GET') => counts.get(method + ' ' + path) ?? 0;
const error = code => ({ error: { code, message: '합성 오류' }, requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' });
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('SAFE_EVALUATION');
  return result.result.value;
}
async function wait(fn) {
  for (let index = 0; index < 160; index++) {
    try { if (await fn()) return; } catch (failure) { if (!failure.navigationInProgress) throw failure; }
    await delay(50);
  }
  throw new Error('SAFE_WAIT_TIMEOUT');
}
async function viewport(width = 1440) {
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
}
async function go(path = '/privacy', as = 'member', width = 1440, ready = true) {
  stage = 'navigate-' + path; identity = as; await viewport(width);
  await browser.send('Page.navigate', { url: web + path });
  if (!ready) return;
  await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1,.page h2'), path));
  await wait(() => inspect(signed => !!document.querySelector('.theme-switch')
    && (signed ? !!document.querySelector('.account-trigger') : !document.querySelector('.account-trigger')), !!current().user));
}
async function pointer(selector, text = null) {
  stage = 'pointer-ready-' + (text ?? selector);
  await wait(() => inspect((query, label) => [...document.querySelectorAll(query)].filter(node =>
    (label === null || node.textContent.trim() === label) && !node.disabled && node.getClientRects().length).length === 1, selector, text));
  const point = await inspect((query, label) => {
    const node = [...document.querySelectorAll(query)].find(node => label === null || node.textContent.trim() === label);
    node.scrollIntoView({ block: 'center' }); const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, selector, text);
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}
async function key(name, code, number, text, modifiers = 0) {
  const params = { key: name, code, windowsVirtualKeyCode: number, modifiers };
  await browser.send('Input.dispatchKeyEvent', { ...params, type: text ? 'keyDown' : 'rawKeyDown', ...(text ? { text, unmodifiedText: text } : {}) });
  await browser.send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' });
}
async function fill(name, value) {
  stage = 'fill-ready-' + name;
  await wait(() => inspect(key => { const node = document.querySelector(`[name="${key}"]`);
    return node && !node.disabled && node.labels?.length === 1 && node.getClientRects().length; }, name));
  check(await inspect(key => { const node = document.querySelector(`[name="${key}"]`); node.focus(); node.select();
    return document.activeElement === node && (node.selectionStart === null || node.selectionStart === 0 && node.selectionEnd === node.value.length); }, name));
  stage = 'fill-insert-' + name; await browser.send('Input.insertText', { text: value });
  await wait(() => inspect((key, expected) => document.querySelector(`[name="${key}"]`)?.value === expected, name, value));
}
function response(request) {
  const url = new URL(request.url); const path = url.pathname; const method = request.method;
  counts.set(method + ' ' + path, count(path, method) + 1);
  if (path === '/api/auth/providers') return [200, { google: { enabled: true } }];
  if (path === '/api/auth/session') { if (identity === 'anonymous') anonymousReads++; return [200, current()]; }
  if (path === '/api/auth/logout') {
    check(method === 'POST' && Object.entries(request.headers).some(([key, value]) => key.toLowerCase() === 'x-csrf-token' && value === current().csrfToken));
    if (mode === 'logout-fail') { observations.push({ authResponse: 'logout', status: 503 }); return [503, error('SERVICE_NOT_READY')]; }
    if (mode === 'logout-401') { observations.push({ authResponse: 'logout', status: 401 }); return [401, error('SESSION_INVALID')]; }
    observations.push({ authResponse: 'logout', status: 204 });
    identity = 'anonymous'; return [204, null];
  }
  if (path === '/api/auth/login') {
    const input = JSON.parse(request.postData);
    check(method === 'POST' && input.email === fixture.states.other.user.email && input.password === fixture.newPassword);
    identity = 'other'; return [200, current()];
  }
  if (path === '/api/health/live') return [200, { status: 'ok' }];
  if (path === '/api/health/ready') return mode === 'health-error' ? [503, error('SERVICE_NOT_READY')] : [200, { status: 'ready' }];
  if (path === '/api/auth/account/profile') return [200, { profile: fixture.profiles[identity] ?? {
    email: current().user.email, name: current().user.name, department: null, profileVersion: 7 } }];
  if (path === '/api/auth/account/sessions') return [200, { items: fixture.rows, nextCursor: null }];
  if (path === '/api/auth/login-methods') return [200, fixture.summary(current().loginMethods.password, current().loginMethods.google, current().user.role === 'SUPER_ADMIN')];
  if (path === '/api/auth/login-methods/events') return [200, { items: [], nextCursor: null }];
  if (path === '/api/auth/login-methods/google/inspect') return [200, { purpose: 'LINK', googleEmail: null, expiresAt: new Date(Date.now() + 300000).toISOString() }];
  if (path === '/api/auth/mfa/status') return [200, { factorState: current().mfa.factorState,
    enrollmentRequired: ['NONE', 'RECOVERY_REQUIRED'].includes(current().mfa.factorState),
    recoveryExpiresAt: current().assurance === 'RECOVERY_ONLY' ? new Date(Date.now() + 600000).toISOString() : null }];
  if (path === '/api/auth/mfa/security') return [200, { factorState: current().mfa.factorState, recoveryCodesRemaining: 10,
    freshnessPolicy: current().mfa.freshnessPolicy, freshUntil: current().mfa.freshUntil }];
  if (path === '/api/auth/mfa/enrollment/start') {
    check(method === 'POST' && JSON.parse(request.postData).password === fixture.originalPassword);
    return [200, fixture.enrollment];
  }
  if (path === '/api/membership/application') return [200, ['pending', 'rejected'].includes(identity)
    ? fixture.self(identity) : { memberStatus: 'ACTIVE', current: null, canResubmit: false }];
  if (path === '/api/membership/application/history') return [200, { items: [], nextCursor: null }];
  if (path === '/api/admin/membership-applications') return [200, { items: fixture.applications, nextCursor: null }];
  if (path.startsWith('/api/admin/membership-applications/')) return [200, { application: fixture.applications[0] }];
  if (path === '/api/admin/members/search') return [200, { items: fixture.members, nextCursor: null }];
  if (path.startsWith('/api/admin/members/')) {
    if (path.endsWith('history')) return [200, { items: [], nextCursor: null }];
    return [200, { member: fixture.detail(fixture.members[0]) }];
  }
  if (path === '/api/admin/password-reset-requests/search') return [200, { items: [], nextCursor: null }];
  if (path === '/api/buildings' || path === '/api/admin/buildings') return [200, { items: fixture.buildings.filter(row =>
    path.includes('/admin/') || row.status === 'ACTIVE').map(row => path.includes('/admin/') ? row : fixture.publicBuilding(row)), nextCursor: null }];
  if (path.startsWith('/api/admin/buildings/')) return path.endsWith('/events') ? [200, { items: fixture.events, nextCursor: null }]
    : [200, { building: fixture.buildings[0], reservationImpact: { state: 'NOT_IMPLEMENTED' } }];
  if (path.startsWith('/api/buildings/')) return [200, { building: fixture.publicBuilding(fixture.buildings[0]) }];
  throw new Error('SAFE_UNREGISTERED_API');
}
async function reply(id, status, value) {
  await browser.send('Fetch.fulfillRequest', { requestId: id, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(value)).toString('base64') }) });
}
async function theme(expected) {
  const result = await inspect(() => ({ theme: document.documentElement.dataset.theme,
    scheme: document.documentElement.style.colorScheme, background: document.documentElement.style.backgroundColor,
    meta: document.querySelector('meta[name="theme-color"]')?.content }));
  check(result.theme === expected && result.scheme === expected
    && result.meta?.toLowerCase() === (expected === 'dark' ? '#12151d' : '#f7f8fa'));
  return result;
}
async function setTheme(expected) {
  if (await inspect(() => document.documentElement.dataset.theme) !== expected) await pointer('.theme-switch');
  await wait(() => inspect(value => document.documentElement.dataset.theme === value, expected)); await theme(expected);
}
async function storageOnlyTheme() {
  check(await inspect(key => sessionStorage.length === 0 && Object.keys(localStorage).every(item => item === key)
    && [null, 'light', 'dark'].includes(localStorage.getItem(key)), themeKey));
}
async function capture(name, preserveFocus = false) {
  stage = 'capture-' + name;
  await inspect(preserve => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
    while ((node = walker.nextNode())) if (node.textContent.includes('@')) node.parentElement.style.visibility = 'hidden';
    if (!preserve) document.activeElement?.blur();
    window.scrollTo(0, 0);
  }, preserveFocus);
  check(await inspect(values => ![...document.querySelectorAll('input,textarea')].some(node => node.value)
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password')
    && values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
  const metrics = await browser.send('Page.getLayoutMetrics');
  const size = await inspect(() => ({ width: innerWidth, height: Math.min(document.documentElement.scrollHeight, 2400) }));
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: size.width, height: Math.min(size.height, metrics.cssContentSize.height), scale: 1 } });
  const file = `${name}-${attempt}.png`;
  writeFileSync(new URL('../artifacts/UI02/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push({ file, syntheticData: true, emailMasked: true, secretAndInputValuesAbsent: true });
}
async function popup(open) {
  if (await inspect(() => document.querySelector('.account-trigger')?.getAttribute('aria-expanded')) !== String(open)) await pointer('.account-trigger');
  await wait(() => inspect(value => document.querySelector('.account-trigger')?.getAttribute('aria-expanded') === String(value), open));
}
async function bootstrap(settings = {}) {
  if (bootstrapId) await browser.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: bootstrapId });
  const source = `(${function (settings) {
    const key = 'space-hub.theme';
    try { if (settings.seed === null) localStorage.removeItem(key); else if (typeof settings.seed === 'string') localStorage.setItem(key, settings.seed); } catch {}
    window.__ui02Paint = []; window.__ui02Storage = [];
    const record = phase => {
      if (!document.documentElement) return;
      window.__ui02Paint.push({ phase, theme: document.documentElement.dataset.theme ?? null,
        background: getComputedStyle(document.documentElement).backgroundColor,
        scheme: document.documentElement.style.colorScheme,
        meta: document.querySelector('meta[name="theme-color"]')?.content ?? null,
        appRendered: !!document.querySelector('#root')?.childElementCount });
    };
    new MutationObserver(() => record('attribute')).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-theme'] });
    document.addEventListener('DOMContentLoaded', () => record('dom-ready'), { once: true });
    new PerformanceObserver(list => { for (const entry of list.getEntries()) record(entry.name); }).observe({ type: 'paint', buffered: true });
    window.addEventListener('storage', event => window.__ui02Storage.push({ trusted: event.isTrusted,
      keyMatches: event.key === key, valid: ['light', 'dark', null].includes(event.newValue) }));
    if (settings.deny === 'getter') Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Synthetic denied', 'SecurityError'); } });
    if (settings.deny === 'methods') {
      const read = Storage.prototype.getItem; const write = Storage.prototype.setItem;
      Storage.prototype.getItem = function (name) { if (name === key) throw new DOMException('Synthetic denied', 'SecurityError'); return read.call(this, name); };
      Storage.prototype.setItem = function (name, value) { if (name === key) throw new DOMException('Synthetic denied', 'SecurityError'); return write.call(this, name, value); };
    }
  }.toString()})(${JSON.stringify(settings)});`;
  bootstrapId = (await browser.send('Page.addScriptToEvaluateOnNewDocument', { source })).identifier;
}
async function contrast(route, selectedTheme) {
  const data = await inspect(() => {
    const root = getComputedStyle(document.documentElement);
    const color = key => root.getPropertyValue('--' + key).trim();
    const pairs = [['ink', 'canvas'], ['muted', 'canvas'], ['text-secondary', 'surface'], ['placeholder', 'surface'],
      ['on-action', 'action'], ['accent', 'accent-soft'], ['success-text', 'success-bg'], ['warning-text', 'warning-bg'], ['error-text', 'error-bg']];
    const luminance = value => {
      const hex = value.replace('#', '');
      const channels = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
      return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
    };
    const ratios = pairs.map(([fg, bg]) => {
      const a = luminance(color(fg)); const b = luminance(color(bg));
      return { pair: fg + '/' + bg, ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05) };
    });
    const rgb = value => {
      const numbers = value.match(/[\d.]+/g)?.map(Number) ?? [];
      return [numbers[0] ?? 0, numbers[1] ?? 0, numbers[2] ?? 0, numbers[3] ?? 1];
    };
    const over = (fg, bg) => fg.slice(0, 3).map((value, index) => value * fg[3] + bg[index] * (1 - fg[3]));
    const lum = channels => channels.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
    const samples = [];
    for (const selector of ['h1', '.auth-help', '.field label', '.field input', '.field textarea', '.field select',
      '.button:not(:disabled)', '.badge', '.account-link', '.theme-switch', '.top-logout', '.feedback h2', '.feedback p', '.service-card p']) {
      const node = [...document.querySelectorAll(selector)].find(node => node.getClientRects().length
        && getComputedStyle(node).visibility !== 'hidden' && Number(getComputedStyle(node).opacity) === 1);
      if (!node) continue;
      const style = getComputedStyle(node);
      const ancestry = []; let ancestor = node;
      while (ancestor) { ancestry.unshift(ancestor); ancestor = ancestor.parentElement; }
      let background = [255, 255, 255];
      for (const item of ancestry) background = over(rgb(getComputedStyle(item).backgroundColor), background);
      const foreground = over(rgb(style.color), background);
      const a = lum(foreground); const b = lum(background);
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      const large = parseFloat(style.fontSize) >= 24 || parseFloat(style.fontSize) >= 18.666 && Number(style.fontWeight) >= 700;
      samples.push({ selector, ratio, minimum: large ? 3 : 4.5 });
    }
    return { ratios, samples, overflow: document.documentElement.scrollWidth > innerWidth,
      rootFilter: root.filter, bodyFilter: getComputedStyle(document.body).filter,
      surface: root.getPropertyValue('--surface').trim(), inputBackgrounds: [...document.querySelectorAll('input,textarea,select')]
        .filter(node => node.getClientRects().length).map(node => getComputedStyle(node).backgroundColor) };
  });
  observations.push({ route, theme: selectedTheme, ...data });
  check(data.ratios.every(row => row.ratio >= 4.5) && data.samples.every(row => row.ratio >= row.minimum)
    && data.rootFilter === 'none' && data.bodyFilter === 'none');
}

async function headerRevision() {
  mkdirSync(new URL('../artifacts/UI02/header-r3/', import.meta.url), { recursive: true, mode: 0o700 });
  for (const width of [1440, 360]) {
    await go('/account', 'long', width);
    for (const selectedTheme of ['light', 'dark']) {
      stage = `header-prepare-${width}-${selectedTheme}`;
      await setTheme(selectedTheme); await popup(false);
      const closed = await inspect((name, email) => {
        const trigger = document.querySelector('.account-trigger');
        const theme = document.querySelector('.theme-switch');
        const logout = document.querySelector('.top-logout');
        const rects = [theme, trigger, logout].map(node => node.getBoundingClientRect());
        return { noSummaryWhenClosed: !document.querySelector('.account-popover-summary'),
          noVisualTriggerEmail: !trigger.querySelector('small') && !trigger.textContent.includes(email),
          fullAccessibleName: trigger.getAttribute('aria-label').includes(name) && trigger.getAttribute('aria-label').includes(email),
          rawNameUnchanged: trigger.querySelector('strong').textContent === name,
          ellipsis: getComputedStyle(trigger.querySelector('strong')).textOverflow === 'ellipsis',
          themeIconOnly: theme.textContent.trim() === '' && !!theme.querySelector('svg'),
          themeAccessibleTitle: !!theme.getAttribute('aria-label') && theme.title === theme.getAttribute('aria-label'),
          iconWidth: rects[0].width, heights: rects.map(rect => rect.height),
          radii: [theme, trigger, logout].map(node => getComputedStyle(node).borderRadius),
          transparentTriggerBorder: getComputedStyle(trigger).borderTopColor === 'rgba(0, 0, 0, 0)',
          logoutLineBorder: getComputedStyle(logout).borderTopColor !== 'rgba(0, 0, 0, 0)',
          insideViewport: rects.every(rect => rect.left >= 0 && rect.right <= innerWidth),
          overflow: document.documentElement.scrollWidth > innerWidth };
      }, current().user.name, current().user.email);
      check(closed.noSummaryWhenClosed && closed.noVisualTriggerEmail && closed.fullAccessibleName && closed.rawNameUnchanged
        && closed.ellipsis && closed.themeIconOnly && closed.themeAccessibleTitle && closed.iconWidth === 44
        && closed.heights.every(height => height === 44) && closed.radii.every(value => value === '9px')
        && closed.transparentTriggerBorder && closed.logoutLineBorder && closed.insideViewport && !closed.overflow);
      stage = `header-hover-focus-${width}-${selectedTheme}`;
      const point = await inspect(() => { const rect = document.querySelector('.account-trigger').getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; });
      await browser.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
      check(await inspect(() => document.querySelector('.account-trigger').matches(':hover')));
      await inspect(() => document.querySelector('.theme-switch').focus()); await key('Tab', 'Tab', 9);
      check(await inspect(() => { const node = document.querySelector('.account-trigger');
        return document.activeElement === node && node.matches(':focus-visible') && parseFloat(getComputedStyle(node).outlineWidth) >= 3; }));
      await key('Enter', 'Enter', 13, '\r');
      await wait(() => inspect(() => !!document.querySelector('.account-popover-summary')));
      const opened = await inspect((name, email) => {
        const popup = document.querySelector('.account-popover'); const rect = popup.getBoundingClientRect();
        const summary = document.querySelector('.account-popover-summary');
        const strong = summary.querySelector('strong'); const small = summary.querySelector('small');
        return { fullSummaryName: strong.textContent === name, fullSummaryEmail: small.textContent === email,
          wrapping: getComputedStyle(summary).overflowWrap === 'anywhere',
          summaryNoHorizontalOverflow: summary.scrollWidth <= summary.clientWidth && strong.scrollWidth <= strong.clientWidth && small.scrollWidth <= small.clientWidth,
          popupInside: rect.left >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight,
          currentAccountOnly: document.querySelectorAll('.account-popover [aria-current="page"]').length === 1
            && document.querySelector('.account-popover [aria-current="page"]').getAttribute('href') === '/account',
          open: document.querySelector('.account-trigger').getAttribute('aria-expanded') === 'true' };
      }, current().user.name, current().user.email);
      check(opened.fullSummaryName && opened.fullSummaryEmail && opened.wrapping && opened.summaryNoHorizontalOverflow
        && opened.popupInside && opened.currentAccountOnly && opened.open);
      stage = `header-capture-${width}-${selectedTheme}`;
      await inspect(async () => { await document.fonts.ready; });
      await inspect(() => { const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let node;
        while ((node = walker.nextNode())) if (node.textContent.includes('@')) node.parentElement.style.visibility = 'hidden'; });
      check(await inspect(values => document.querySelector('.account-trigger').getAttribute('aria-expanded') === 'true'
        && !!document.querySelector('.account-popover-summary') && ![...document.querySelectorAll('input,textarea')].some(node => node.value)
        && values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
      const height = await inspect(() => Math.min(innerHeight, document.querySelector('.account-popover').getBoundingClientRect().bottom + scrollY + 16));
      const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 } });
      const file = `header-r3/header-${width}-${selectedTheme}.png`;
      writeFileSync(new URL('../artifacts/UI02/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
      captures.push({ file, syntheticData: true, emailMasked: true, popupFocusPreserved: true, headerRevisionOnly: true });
      stage = `header-close-focus-${width}-${selectedTheme}`;
      await key('Escape', 'Escape', 27);
      check(await inspect(() => document.activeElement === document.querySelector('.account-trigger') && !document.querySelector('.account-popover-summary')));
      await key(' ', 'Space', 32, ' '); await wait(() => inspect(() => !!document.querySelector('.account-popover-summary')));
      await pointer('.theme-switch');
      check(await inspect(() => document.activeElement === document.querySelector('.theme-switch') && !document.querySelector('.account-popover-summary')));
      observations.push({ headerWidth: width, theme: selectedTheme, closed, opened, hoverAndNativeFocus: true,
        escapeReturnsTrigger: true, outsidePreservesTargetFocus: true });
    }
  }
  observations.push({ previousAuthMatrixAndThemeAndFortyRoutesReused: true, backendAndCsrfNotRun: true });
}

async function menuLogoutRevision() {
  mkdirSync(new URL('../artifacts/UI02/menu-r4/', import.meta.url), { recursive: true, mode: 0o700 });
  for (const [width, selectedTheme, activation] of [[1440, 'light', 'Enter'], [360, 'dark', 'Space']]) {
    await go('/account', 'long', width);
    await setTheme(selectedTheme);
    stage = `menu-logout-closed-${width}`;
    check(await inspect(() => !document.querySelector('.top-logout,.account-menu-logout,.account-popover nav')));
    await inspect(() => document.querySelector('.account-trigger').focus());
    await key('Tab', 'Tab', 9);
    check(await inspect(() => !document.activeElement?.matches('.account-menu-logout') && !document.querySelector('.account-menu-logout')));
    await inspect(() => document.querySelector('.account-trigger').focus());
    await key('Enter', 'Enter', 13, '\r');
    await wait(() => inspect(() => !!document.querySelector('.account-menu-logout')));
    stage = `menu-logout-layout-${width}`;
    const layout = await inspect(() => {
      const nav = document.querySelector('nav[aria-label="나의 계정 메뉴"]');
      const section = nav.querySelector('.account-logout-section');
      const button = section.querySelector('.account-menu-logout');
      const links = [...nav.querySelectorAll('a')];
      const rect = button.getBoundingClientRect();
      const popup = document.querySelector('.account-popover').getBoundingClientRect();
      return { singleButton: document.querySelectorAll('.account-menu-logout').length === 1,
        noOutsideLogout: !document.querySelector('.top-logout'),
        lastSection: nav.lastElementChild === section && section.lastElementChild === button,
        linksBeforeLogout: links.length > 0 && links.every(link => !!(link.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)),
        buttonType: button.type === 'button', label: button.textContent.trim() === '로그아웃',
        divider: parseFloat(getComputedStyle(section).borderTopWidth) === 1,
        height: rect.height, width: rect.width, links: links.length,
        belowLinks: rect.top >= links.at(-1).getBoundingClientRect().bottom,
        popupInside: popup.left >= 0 && popup.right <= innerWidth && popup.bottom <= innerHeight,
        overflow: document.documentElement.scrollWidth > innerWidth,
        activeAccount: nav.querySelectorAll('[aria-current="page"]').length === 1
          && nav.querySelector('[aria-current="page"]').getAttribute('href') === '/account' };
    });
    observations.push({ menuLogoutWidth: width, theme: selectedTheme, layout });
    check(layout.singleButton && layout.noOutsideLogout && layout.lastSection && layout.linksBeforeLogout
      && layout.buttonType && layout.label && layout.divider && layout.height >= 44 && layout.belowLinks
      && layout.popupInside && !layout.overflow && layout.activeAccount);
    stage = `menu-logout-native-focus-${width}`;
    for (let index = 0; index <= layout.links; index++) await key('Tab', 'Tab', 9);
    check(await inspect(() => { const node = document.querySelector('.account-menu-logout');
      return document.activeElement === node && node.matches(':focus-visible') && parseFloat(getComputedStyle(node).outlineWidth) >= 3; }));
    await key('Escape', 'Escape', 27);
    check(await inspect(() => document.activeElement === document.querySelector('.account-trigger') && !document.querySelector('.account-menu-logout')));
    await key('Enter', 'Enter', 13, '\r');
    await wait(() => inspect(() => !!document.querySelector('.account-menu-logout')));
    for (let index = 0; index <= layout.links; index++) await key('Tab', 'Tab', 9);
    stage = `menu-logout-capture-${width}`;
    await inspect(async () => {
      await document.fonts.ready;
      document.querySelector('.account-popover-summary small').style.visibility = 'hidden';
    });
    check(await inspect(values => document.activeElement === document.querySelector('.account-menu-logout')
      && !!document.querySelector('.account-popover nav') && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password')
      && ![...document.querySelectorAll('input,textarea')].some(node => node.value)
      && values.every(value => !document.body.innerText.includes(value)), fixture.privateValues));
    const height = await inspect(() => Math.min(innerHeight, document.querySelector('.account-popover').getBoundingClientRect().bottom + scrollY + 16));
    const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 } });
    const file = `menu-r4/menu-logout-${width}-${selectedTheme}.png`;
    writeFileSync(new URL('../artifacts/UI02/' + file, import.meta.url), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
    captures.push({ file, syntheticData: true, emailMasked: true, popupFocusPreserved: true });
    const before = count('/api/auth/logout', 'POST');
    const before204 = logout204;
    const beforeAnonymous = anonymousReads;
    await inspect(() => {
      window.__menuLogoutClick = { count: 0, trusted: false };
      document.querySelector('.account-menu-logout').addEventListener('click', event => {
        window.__menuLogoutClick.count++;
        window.__menuLogoutClick.trusted = event.isTrusted;
      });
    });
    holdPath = '/api/auth/logout';
    stage = `menu-logout-native-${activation}-${width}`;
    if (activation === 'Enter') await key('Enter', 'Enter', 13, '\r');
    else await key(' ', 'Space', 32, ' ');
    await wait(() => !!held);
    check(await inspect(() => window.__menuLogoutClick.count === 1 && window.__menuLogoutClick.trusted
      && !document.querySelector('.account-menu-logout,.account-popover nav')));
    check(count('/api/auth/logout', 'POST') === before + 1);
    const pending = held;
    held = null;
    await reply(pending.requestId, ...pending.value);
    stage = `menu-logout-anonymous-ready-${width}`;
    await wait(() => logout204 === before204 + 1 && anonymousReads > beforeAnonymous);
    await wait(() => inspect(() => !!document.querySelector('a[href="/login"]')
      && !document.querySelector('.account-trigger,.account-menu-logout,.account-popover nav')));
    check(count('/api/auth/logout', 'POST') === before + 1);
    observations.push({ menuLogoutWidth: width, theme: selectedTheme, closedDomAndTabExcluded: true,
      nativeTabFocus: true, escapeReturnsTrigger: true, activation, trustedClickOne: true,
      syntheticPostOne: true, response204: true, anonymousReady: true });
  }
  observations.push({ previousAuthThemeCoverageAndCsrfReused: true, realApiWrites: 0 });
}

try {
  mkdirSync(new URL('../artifacts/UI02/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/UI02/', import.meta.url).pathname, 'chrome-')));
  await browser.attach(); await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  browser.listeners.set('Network.responseReceived', event => {
    if (new URL(event.response.url).pathname === '/api/auth/logout' && event.response.status === 204) logout204++;
  });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== web || !url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method)) {
      blocked++; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return;
    }
    if (!url.pathname.startsWith('/api/')) {
      if (holdModule && url.pathname === '/src/main.tsx') { heldModule = event.requestId; holdModule = false; return; }
      await browser.send('Fetch.continueRequest', { requestId: event.requestId }); return;
    }
    let value;
    try { value = response(event.request); }
    catch { fault = true; await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); return; }
    if (holdPath === url.pathname) { held = { requestId: event.requestId, value }; holdPath = null; return; }
    await reply(event.requestId, ...value);
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await bootstrap();
  if (scope === 'popup' && menuLogoutOnly) await menuLogoutRevision();
  else if (scope === 'popup' && headerOnly) await headerRevision();
  else if (scope === 'popup') {
    if (!captureOnly) {
    await go('/account', 'member');
    check(await inspect(() => document.querySelector('.account-trigger')?.getAttribute('aria-expanded') === 'false'
      && !document.querySelector('.account-popover nav') && !document.querySelector('.sidebar-account,.navigation-logout')
      && !document.querySelector('.sidebar a[href="/account"],.sidebar a[href="/account-status"],.sidebar a[href="/account/password"]')));
    stage = 'popup-native-keyboard';
    await inspect(() => document.querySelector('.account-trigger').focus()); await key('Enter', 'Enter', 13, '\r');
    await wait(() => inspect(() => document.querySelector('.account-trigger').getAttribute('aria-expanded') === 'true'));
    await key('Tab', 'Tab', 9);
    check(await inspect(() => document.activeElement === document.querySelector('.account-popover a')));
    await key('Tab', 'Tab', 9, undefined, 8);
    check(await inspect(() => document.activeElement === document.querySelector('.account-trigger')));
    await key('Escape', 'Escape', 27);
    check(await inspect(() => document.activeElement === document.querySelector('.account-trigger') && !document.querySelector('.account-popover nav')));
    await key(' ', 'Space', 32, ' '); await wait(() => inspect(() => !!document.querySelector('.account-popover nav')));
    await pointer('.theme-switch');
    check(await inspect(() => document.activeElement === document.querySelector('.theme-switch') && !document.querySelector('.account-popover nav')));
    await popup(true);
    await pointer('.account-popover a[href="/account-status"]');
    await wait(() => inspect(() => location.pathname === '/account-status' && !document.querySelector('.account-popover nav')));
    for (const [route, as, selected] of [
      ['/account/password', 'member', '/account/password'],
      ['/security/login-methods/complete', 'member', '/security/login-methods'],
      ['/security/mfa/recover', 'admin', '/security/mfa'],
      ['/security/recovery-codes', 'admin', '/security/mfa']
    ]) {
      await go(route, as); await popup(true);
      check(await inspect(target => [...document.querySelectorAll('.account-popover [aria-current="page"]')].length === 1
        && document.querySelector('.account-popover [aria-current="page"]')?.getAttribute('href') === target, selected));
    }
    }
    await go('/privacy', 'long', 360);
    for (const selected of ['light', 'dark']) {
      await setTheme(selected); await popup(true);
      if (captureOnly) {
        check(await inspect(() => document.querySelector('.account-trigger').getAttribute('aria-expanded') === 'true' && !!document.querySelector('.account-popover nav')));
        await capture('popup-open-360-' + selected, true);
        check(await inspect(() => document.querySelector('.account-trigger').getAttribute('aria-expanded') === 'true' && !!document.querySelector('.account-popover nav')));
        continue;
      }
      const geometry = await inspect(() => {
        const popup = document.querySelector('.account-popover').getBoundingClientRect();
        return { overflow: document.documentElement.scrollWidth > innerWidth, popupInside: popup.left >= 0 && popup.right <= innerWidth,
          controls44: [...document.querySelectorAll('.theme-switch,.account-trigger,.top-logout')].every(node => node.getBoundingClientRect().height >= 44),
          directLogoutOne: document.querySelectorAll('.top-logout').length === 1, mobileClosed: document.querySelector('.menu-toggle').getAttribute('aria-expanded') === 'false' };
      });
      check(!geometry.overflow && geometry.popupInside && geometry.controls44 && geometry.directLogoutOne && geometry.mobileClosed);
      observations.push({ mobileMode: selected, ...geometry }); await capture('popup-360-' + selected, true);
      await pointer('.menu-toggle');
      check(await inspect(() => !document.querySelector('.account-popover nav') && document.querySelector('.menu-toggle').getAttribute('aria-expanded') === 'true'));
      await pointer('.account-trigger');
      check(await inspect(() => !!document.querySelector('.account-popover nav') && document.querySelector('.menu-toggle').getAttribute('aria-expanded') === 'false'));
      await key('Escape', 'Escape', 27);
      check(await inspect(() => document.activeElement === document.querySelector('.account-trigger')));
    }
    await storageOnlyTheme();
    observations.push(captureOnly ? { captureOnly: true, originalFunctionalPassReused: true, focusPreservedForOpenPopup: true }
      : { nativeDisclosureKeyboardAndFocus: true, directRoutesClosedAndAliasCurrentUnique: true,
        outsideFocusPreserved: true, sidebarAccountDuplicatesAbsent: true, mutualMobileMenus: true });
  }
  if (scope === 'auth') {
    if (!authTail) {
    const expected = {
      member: 4, dual: 4, google: 3, admin: 5, googleAdmin: 5, pending: 3, rejected: 3, limited: 2, mfa: 5, recovery: 4
    };
    for (const [as, number] of Object.entries(expected)) {
      await go('/privacy', as); await popup(true);
      check(await inspect(expected => document.querySelectorAll('.account-popover a').length === expected
        && !document.querySelector('.account-popover [role=menu]'), number));
      observations.push({ authState: as, expectedLinkCount: number, nativePopupMatch: true });
    }
    await go('/privacy', 'anonymous');
    check(await inspect(() => !document.querySelector('.top-account-actions') && !!document.querySelector('a[href="/login"]')));
    holdPath = '/api/auth/session'; await go('/account', 'member', 1440, false); await wait(() => !!held);
    check(await inspect(() => !document.querySelector('.account-trigger,.top-logout,.top-account-copy') && !!document.querySelector('.theme-switch') && !document.querySelector('.account-settings-page')));
    await reply(held.requestId, ...held.value); held = null;
    await wait(() => inspect(() => !!document.querySelector('.account-trigger')));
    await setTheme('dark'); await popup(true);
    holdPath = '/api/auth/logout'; const before = count('/api/auth/logout', 'POST'); const oldAnonymous = anonymousReads;
    await pointer('.top-logout'); await wait(() => !!held);
    check(await inspect(() => !document.querySelector('.account-trigger,.top-logout,.account-popover nav,.top-account-copy')));
    await reply(held.requestId, ...held.value); held = null;
    await wait(() => anonymousReads > oldAnonymous);
    check(count('/api/auth/logout', 'POST') === before + 1 && logout204 > 0); await theme('dark');
    mode = 'logout-fail'; await go('/privacy', 'member'); await pointer('.top-logout');
    await wait(() => inspect(() => document.body.innerText.includes('로그아웃 완료를 확인하지 못했습니다.')));
    check(await inspect(() => !document.querySelector('.account-trigger,.top-account-copy,.top-logout')));
    const attempts = count('/api/auth/logout', 'POST'); await delay(100);
    check(count('/api/auth/logout', 'POST') === attempts);
    mode = 'normal'; await pointer('button', '로그아웃 다시 시도'); await wait(() => inspect(() => !!document.querySelector('a[href="/login"]') && !document.querySelector('.top-account-actions')));
    }
    mode = 'logout-401'; await go('/privacy', 'member');
    if (authTail) await setTheme('dark');
    await pointer('.top-logout');
    stage = 'logout401-uncertain-and-hidden';
    await wait(() => inspect(() => !document.querySelector('.top-account-actions')
      && document.body.innerText.includes('로그아웃 완료를 확인하지 못했습니다.')));
    mode = 'normal'; identity = 'anonymous'; await go('/login', 'anonymous');
    await fill('email', fixture.states.other.user.email); await fill('password', fixture.newPassword); await pointer('button', '로그인');
    await wait(() => inspect(name => document.querySelector('.top-account-copy strong')?.textContent === name, fixture.states.other.user.name));
    check(await inspect(() => document.querySelector('.account-trigger').getAttribute('aria-expanded') === 'false'));
    await theme('dark'); await storageOnlyTheme();
    observations.push({ priorMatrixAnd204And503Reused: authTail, bootstrapAndLogoutBusyCheckedThisAttempt: !authTail,
      logout401UncertainPrivateInfoHidden: true, differentAccountPopupReset: true, themePreserved: true });
  }
  if (scope === 'theme') {
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    await bootstrap({ seed: null }); await go('/privacy', 'anonymous'); await theme('light');
    await inspect(() => document.querySelector('.theme-switch').focus()); await key(' ', 'Space', 32, ' '); await theme('dark'); await storageOnlyTheme();
    await bootstrap(); holdModule = true; await go('/privacy', 'anonymous', 1440, false); await wait(() => !!heldModule);
    await wait(() => inspect(() => document.documentElement.dataset.theme === 'dark'));
    const beforeApp = await inspect(() => ({ theme: document.documentElement.dataset.theme, background: getComputedStyle(document.documentElement).backgroundColor,
      colorScheme: document.documentElement.style.colorScheme, meta: document.querySelector('meta[name="theme-color"]').content,
      rootEmpty: !document.querySelector('#root')?.childElementCount }));
    check(beforeApp.rootEmpty && beforeApp.theme === 'dark' && beforeApp.background === 'rgb(18, 21, 29)' && beforeApp.colorScheme === 'dark');
    await browser.send('Fetch.continueRequest', { requestId: heldModule }); heldModule = null;
    await wait(() => inspect(() => !!document.querySelector('.theme-switch'))); await theme('dark');
    await wait(() => inspect(() => window.__ui02Paint.some(row => row.phase === 'first-contentful-paint')));
    const paint = await inspect(() => window.__ui02Paint);
    check(paint.some(row => row.phase === 'first-contentful-paint') && paint.filter(row => row.theme).every(row => row.theme === 'dark'));
    observations.push({ osDarkNoPreferenceDefaultsLight: true, savedDarkBeforeModule: beforeApp,
      paintSamples: paint, allSampledThemesDark: true, allDeviceFlashGuarantee: false });
    stage = 'real-peer-tab-storage-event';
    await browser.send('Runtime.evaluate', { expression: `window.__ui02Peer=window.open('about:blank','ui02-theme-peer');window.__ui02Peer.localStorage.setItem('space-hub.theme','light');`, userGesture: true, returnByValue: true });
    await wait(() => inspect(() => document.documentElement.dataset.theme === 'light' && window.__ui02Storage.some(row => row.trusted && row.keyMatches)));
    await inspect(() => { window.__ui02Peer.localStorage.setItem('space-hub.theme', 'dark'); });
    await wait(() => inspect(() => document.documentElement.dataset.theme === 'dark'));
    await inspect(() => { window.__ui02Peer.close(); delete window.__ui02Peer; }); await storageOnlyTheme();
    for (const settings of [{ seed: 'invalid-enum' }, { seed: 'dark', deny: 'getter' }, { seed: 'dark', deny: 'methods' }]) {
      await bootstrap(settings); await go('/privacy', 'anonymous'); await theme('light');
      await pointer('.theme-switch'); await theme('dark');
      observations.push({ storageCase: settings.deny ?? 'invalid-enum', fallbackLightAndManualDark: true, authUnaffected: true });
    }
    observations.push({ trustedOtherTabStorageEvent: true, sameOriginIsolatedPeerClosed: true });
  }
  if (scope === 'coverage') {
    const routes = [
      ['/', 'anonymous'], ['/login', 'anonymous'], ['/signup', 'anonymous'], ['/signup-complete', 'anonymous'],
      ['/forgot-password', 'anonymous'], ['/account/password', 'member'], ['/password-change-required', 'limited'],
      ['/account-status', 'rejected'], ['/security/mfa', 'admin'], ['/security/mfa/recover', 'recovery'],
      ['/security/recovery-codes', 'admin'], ['/security/login-methods', 'member'], ['/account', 'member'], ['/privacy', 'anonymous'],
      ['/admin/membership-applications', 'admin'], ['/admin/members', 'admin'], ['/admin/password-reset-requests', 'admin'],
      ['/buildings', 'member'], ['/admin/buildings', 'admin'], ['/status', 'anonymous']
    ];
    for (const selectedTheme of ['light', 'dark']) {
      for (const [route, as] of routes) {
        mode = route === '/status' ? 'health-error' : 'normal'; await go(route, as); await setTheme(selectedTheme);
        await contrast(route, selectedTheme);
        if (route === '/login') {
          const brand = await inspect(() => { const node = document.querySelector('.google-signin-button,.google-button,.google-login-button');
            return node ? { exists: true, filter: getComputedStyle(node).filter, background: getComputedStyle(node).backgroundColor,
              imageFilters: [...node.querySelectorAll('img')].map(image => getComputedStyle(image).filter) } : { exists: false }; });
          check(brand.exists && brand.filter === 'none' && brand.imageFilters.every(value => value === 'none'));
          observations.push({ googleBrand: brand }); await capture('login-1440-' + selectedTheme);
        }
        if (selectedTheme === 'dark' && route === '/admin/buildings') {
          await pointer('.building-list-row:nth-of-type(1)'); await wait(() => inspect(() => !!document.querySelector('[role=tablist]')));
          await pointer('[role=tab]', '운영 상태'); await pointer('button', '운영 중지 준비'); await contrast('building-state-form', 'dark');
          await capture('building-state-1440-dark');
        }
        if (selectedTheme === 'dark' && route === '/security/mfa') await capture('mfa-verified-1440-dark');
      }
    }
    await go('/security/mfa', 'unenrolled'); await setTheme('dark');
    await fill('password', fixture.originalPassword); await pointer('button', '인증 앱 등록 시작');
    await wait(() => inspect(() => !!document.querySelector('.mfa-qr')));
    const qr = await inspect(() => { const node = document.querySelector('.mfa-qr');
      return { whiteBackground: getComputedStyle(node).backgroundColor === 'rgb(255, 255, 255)',
        filterNone: getComputedStyle(node).filter === 'none', sourceDataOnly: node.getAttribute('src').startsWith('data:image/png;') }; });
    check(qr.whiteBackground && qr.filterNone && qr.sourceDataOnly);
    observations.push({ safeSyntheticQrDomOnly: qr, qrScreenshot: false, routeModesCovered: routes.length * 2,
      representativeContrastOnlyNotFullWcag: true }); await storageOnlyTheme();
  }
  check(!blocked && !fault && !browser.interceptionError);
} catch (failure) {
  process.exitCode = 1;
  const cdp = /^CDP (command failed|timeout): ([A-Za-z.]+)$/.exec(failure?.message ?? '');
  observations.push({ failureStage: stage, cdpMethod: cdp?.[2] ?? null, cdpTimeout: cdp?.[1] === 'timeout',
    classification: failure?.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT' : failure?.message === 'SAFE_EVALUATION'
      ? 'BROWSER_EVALUATION' : failure?.name === 'AssertionError' ? 'BOOLEAN_ASSERTION' : 'CDP_OR_ENVIRONMENT' });
  if (browser) try { observations.push({ readiness: await inspect(() => ({
    trigger: !!document.querySelector('.account-trigger'), popup: !!document.querySelector('.account-popover nav'),
    theme: document.documentElement.dataset.theme, themeButton: !!document.querySelector('.theme-switch'),
    privateHeader: !!document.querySelector('.top-account-copy'), visibleInputs: [...document.querySelectorAll('input')].filter(node => node.getClientRects().length).length
  })) }); } catch {}
} finally {
  if (browser) await browser.close();
  const report = { feature: 'UI02', scope, captureOnly, authTail, headerOnly, menuLogoutOnly, attempt: Number(attempt), timestamp: new Date().toISOString(),
    result: process.exitCode ? 'FAIL' : 'PASS', retry: 0, observations, captures, blocked, fixtureFault: fault, realApiWrites: 0,
    remoteGoogle: false, realDatabase: false };
  const serialized = JSON.stringify(report, null, 2) + '\n'; check(fixture.privateValues.every(value => !serialized.includes(value)));
  mkdirSync(new URL('../reports/UI02/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`../reports/UI02/${scope}-${attempt}.json`, import.meta.url), serialized);
  console.log(serialized);
}
