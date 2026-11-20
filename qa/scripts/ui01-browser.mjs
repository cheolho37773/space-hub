import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { previewFixtures } from '../fixtures/ui01-preview.mjs';
import { parseAuth } from '../../frontend/src/features/auth/session.ts';
import { runBPreview } from './ui01-b-scenarios.mjs';

// Invoke only after the owner hands off final source/server and the corresponding run is approved.
const attempt = process.argv[2];
if (!/^[123456]$/.test(attempt ?? '')) throw new Error('Explicit UI01 attempt required');
const web = process.env.UI01_WEB_ORIGIN ?? 'http://127.0.0.1:5174';
if (!['http://127.0.0.1:5173', 'http://127.0.0.1:5174'].includes(web)) {
  throw new Error('Explicit UI01 loopback origin required');
}
const dir = new URL('../artifacts/UI01/', import.meta.url);
const fixtures = previewFixtures();
if (attempt === '3') fixtures.members[0].statusVersion = 3;
const historyPreview = attempt === '3' ? [
  {
    id: '77777777-7777-4777-8777-777777777772', action: 'REACTIVATED',
    previousStatus: 'SUSPENDED', nextStatus: 'ACTIVE', previousVersion: 2, nextVersion: 3,
    reason: '합성 재활성화 사유', actor: { id: fixtures.admin.user.id, name: fixtures.admin.user.name },
    createdAt: '2026-11-20T00:20:00.000Z'
  },
  {
    id: '77777777-7777-4777-8777-777777777771', action: 'SUSPENDED',
    previousStatus: 'ACTIVE', nextStatus: 'SUSPENDED', previousVersion: 1, nextVersion: 2,
    reason: '합성 이용 정지 사유', actor: { id: fixtures.admin.user.id, name: fixtures.admin.user.name },
    createdAt: '2026-11-20T00:10:00.000Z'
  }
] : [];
const results = [];
const captures = [];
const unexpectedApi = [];
const measurements = [];
const apiReads = [];
const mutationAttempts = [];
const roleChecks = [];
const bChecks = [];
let pendingRole;
let roleRequests = 0;
let browser;
let step = 'fixture-contract';
let identity = 'anonymous';
let external = false;
const check = value => assert.equal(Boolean(value), true);

async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
  });
  if (result.exceptionDetails) throw new Error('Browser inspection failed');
  return result.result.value;
}
async function wait(fn) {
  for (let index = 0; index < 160; index++) {
    try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
    await delay(50);
  }
  throw new Error('Browser condition timed out');
}
async function navigate(path, as = 'anonymous') {
  step = 'navigate-' + path;
  identity = as;
  await browser.send('Page.navigate', { url: web + path });
  await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1'), path));
  await wait(() => inspect(() => !document.body.innerText.includes('로그인 상태 확인 중')));
}
async function key(key, code = key, text) {
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, ...(text ? { text } : {}) });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
}
async function viewport(width) {
  step = 'viewport-' + width;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 960, deviceScaleFactor: 1, mobile: false });
  check(await inspect(() => document.documentElement.scrollWidth <= innerWidth));
}
async function assertLayout(name, width) {
  step = 'layout-' + name + '-' + width;
  const state = await inspect(() => ({
    viewport: innerWidth,
    pageWidth: document.documentElement.scrollWidth,
    labels: [...document.querySelectorAll('input,textarea,select')].every(input => input.labels?.length === 1),
    mobileInputSize: innerWidth > 768 || [...document.querySelectorAll('input,textarea,select')]
      .every(input => Number.parseFloat(getComputedStyle(input).fontSize) >= 16),
    enabledControls: [...document.querySelectorAll('button,input,select')].filter(node => !node.disabled && node.getClientRects().length)
      .every(node => node.getBoundingClientRect().height >= 43.5)
  }));
  measurements.push({ page: name, width, ...state });
  check(state.viewport === width && state.pageWidth <= width && state.labels && state.mobileInputSize && state.enabledControls);
}
async function contrast(name, width) {
  const samples = await inspect(() => {
    const background = node => {
      for (let element = node; element; element = element.parentElement) {
        const value = getComputedStyle(element).backgroundColor;
        if (value !== 'rgba(0, 0, 0, 0)' && value !== 'transparent') return value;
      }
      return 'rgb(255, 255, 255)';
    };
    return ['.page h1', '.auth-help', '.field label', '.button:not(:disabled)', '.member-state', '.field input']
      .flatMap(selector => {
        const node = document.querySelector(selector);
        if (!node || !node.getClientRects().length) return [];
        const style = getComputedStyle(node);
        return [{ selector, foreground: style.color, background: background(node),
          threshold: Number.parseFloat(style.fontSize) >= 24 ? 3 : 4.5,
          ...(selector === '.field input' ? { border: style.borderTopColor } : {}) }];
      });
  });
  const luminance = color => {
    const rgb = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255);
    const linear = rgb.map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
    return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
  };
  const ratio = (left, right) => {
    const a = luminance(left);
    const b = luminance(right);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  for (const sample of samples) {
    const textRatio = ratio(sample.foreground, sample.background);
    const borderRatio = sample.border ? ratio(sample.border, sample.background) : null;
    measurements.push({ page: name, width, contrastSample: sample.selector, textRatio: Number(textRatio.toFixed(2)),
      threshold: sample.threshold, ...(borderRatio === null ? {} : { inputBorderRatio: Number(borderRatio.toFixed(2)) }) });
    check(textRatio >= sample.threshold && (borderRatio === null || borderRatio >= 3));
  }
}
async function keyboardSkip() {
  step = 'keyboard-skip-to-main';
  check(await inspect(() => {
    const link = document.querySelector('.skip-link');
    link?.focus();
    return !!link;
  }));
  await key('Enter', 'Enter', '\r');
  await wait(() => inspect(() => document.activeElement?.id === 'main-content'));
}
async function mobileMenu(width, captureOpen = false) {
  step = 'mobile-menu-' + width;
  check(await inspect(() => {
    const button = document.querySelector('.menu-toggle');
    return button?.getAttribute('aria-controls') === 'workspace-navigation'
      && button.getAttribute('aria-expanded') === 'false'
      && getComputedStyle(document.getElementById('workspace-navigation')).display === 'none';
  }));
  await inspect(() => document.querySelector('.menu-toggle').focus());
  await key('Enter', 'Enter', '\r');
  await wait(() => inspect(() => document.querySelector('.menu-toggle')?.getAttribute('aria-expanded') === 'true'));
  check(await inspect(() => getComputedStyle(document.getElementById('workspace-navigation')).display !== 'none'));
  await assertLayout('members-menu-open', width);
  if (captureOpen) await capture('a-members-menu-360');
  await key('Escape', 'Escape');
  await wait(() => inspect(() => document.querySelector('.menu-toggle')?.getAttribute('aria-expanded') === 'false'
    && document.activeElement === document.querySelector('.menu-toggle')));
}
async function capture(name, detailOnly = false, signedInEmail = fixtures.admin.user.email) {
  step = 'capture-' + name;
  if (attempt === '2' && !name.startsWith('a2-members-')
    || attempt === '3' && !name.startsWith('a3-members-history-')
    || attempt === '4' && name !== 'a4-members-history-role-loaded-1440'
    || attempt === '5' && !['b-signup-360', 'b-account-rejected-1440', 'b-security-verified-360',
      'b-membership-detail-1440', 'b-status-ready-768'].includes(name)
    || attempt === '6' && !['layout6-membership-empty-1440', 'layout6-security-verified-1440'].includes(name)) {
    throw new Error('Revision must preserve prior captures');
  }
  // The signed-in synthetic email is suppressed in captures; member rows are synthetic .invalid data.
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
    }
  }, signedInEmail);
  check(await inspect(email => !document.body.innerText.includes(email)
    && ![...document.querySelectorAll('input[type=password]')].some(node => node.value)
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list')
    && ![...document.querySelectorAll('input[name=code],input[name=recoveryCode],input[name=grant]')].some(node => node.value), signedInEmail));
  if (attempt !== '1') await inspect(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const metrics = await browser.send('Page.getLayoutMetrics');
  const size = metrics.cssContentSize ?? metrics.contentSize;
  const region = detailOnly ? await inspect(() => {
    const node = document.querySelector('.member-detail-workspace');
    const rect = node.getBoundingClientRect();
    return { y: Math.max(0, rect.top + scrollY - 20), height: rect.height + 40 };
  }) : { y: 0, height: size.height };
  const screenshot = await browser.send('Page.captureScreenshot', {
    format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: region.y, width: size.width, height: Math.min(region.height, 2600), scale: 1 }
  });
  writeFileSync(new URL(name + '.png', dir), Buffer.from(screenshot.data, 'base64'));
  captures.push({ file: name + '.png', syntheticApiFixture: true, signedInEmailSuppressed: true, detailRegionOnly: detailOnly, maxHeight: 2600 });
}
async function scenario(name, work) {
  step = name;
  await work();
  results.push({ name, result: 'PASS' });
}
async function button(label) {
  step = 'button-' + label;
  await wait(() => inspect(text => [...document.querySelectorAll('button')].some(node => node.textContent.trim() === text && !node.disabled), label));
  await inspect(text => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text && !node.disabled).focus(), label);
  await key('Enter', 'Enter', '\r');
}
async function member(index) {
  step = 'select-fixture-member-' + index;
  await wait(() => inspect(name => [...document.querySelectorAll('.review-list-item')].some(node => node.textContent.includes(name) && !node.disabled), fixtures.members[index].name));
  await inspect(name => [...document.querySelectorAll('.review-list-item')].find(node => node.textContent.includes(name) && !node.disabled).focus(), fixtures.members[index].name);
  await key('Enter', 'Enter', '\r');
  await wait(() => inspect(name => document.querySelector('.member-detail-summary h2')?.textContent === name
    && document.querySelector('.review-layout')?.getAttribute('aria-busy') === 'false', fixtures.members[index].name));
}
async function tab(id, keyboard) {
  step = 'detail-tab-' + id;
  if (keyboard) await key(keyboard, keyboard);
  else {
    await inspect(value => document.getElementById('member-detail-tab-' + value).focus(), id);
    await key('Enter', 'Enter', '\r');
  }
  await wait(() => inspect(value => document.getElementById('member-detail-tab-' + value)?.getAttribute('aria-selected') === 'true'
    && document.activeElement === document.getElementById('member-detail-tab-' + value), id));
  check(await inspect(value => {
    const tabs = [...document.querySelectorAll('.member-detail-tabs > [role=tab]')];
    const panels = [...document.querySelectorAll('.member-detail-workspace > .member-detail-panel')];
    return tabs.length === 4 && tabs.filter(node => node.tabIndex === 0).length === 1
      && tabs.filter(node => node.getAttribute('aria-selected') === 'true').length === 1
      && panels.length === 4 && panels.filter(node => !node.hidden).length === 1
      && panels.filter(node => node.hidden).every(node => node.childElementCount === 0)
      && document.getElementById('member-detail-panel-' + value)?.getAttribute('aria-labelledby') === 'member-detail-tab-' + value;
  }, id));
}
async function typeReason(name) {
  step = 'fill-design-only-reason-' + name;
  check(await inspect(value => {
    const node = document.querySelector(`textarea[name="${value}"]`);
    node?.focus();
    return !!node && node.required && node.labels?.length === 1 && !node.disabled;
  }, name));
  await browser.send('Input.insertText', { text: '디자인 확인용 합성 사유' });
}
async function revisedMembers(width) {
  await viewport(width);
  await navigate('/admin/members', 'admin');
  await wait(() => inspect(count => document.querySelectorAll('.review-list-item').length === count
    && document.querySelector('.member-search')?.getAttribute('aria-busy') === 'false', fixtures.members.length));
  await member(0);
  check(await inspect(() => document.getElementById('member-detail-tab-basic')?.getAttribute('aria-selected') === 'true'));
  await tab('basic');
  check(await inspect(() => document.querySelectorAll('.member-detail-workspace textarea').length === 0));
  measurements.push({ page: 'a2-members-basic', width, detailHeight: await inspect(() => document.querySelector('.member-detail-workspace').getBoundingClientRect().height) });
  await assertLayout('a2-members-basic', width);
  if (width === 1440 || width === 360) await capture('a2-members-basic-' + width, width === 360);

  // APG horizontal tab order, wrap, Home/End, then Tab into the selected panel.
  await tab('basic');
  await tab('status', 'ArrowRight');
  await tab('role', 'ArrowRight');
  await tab('history', 'End');
  await tab('basic', 'Home');
  await tab('history', 'ArrowLeft');
  await tab('basic', 'ArrowRight');
  await key('Tab', 'Tab');
  check(await inspect(() => document.activeElement?.id === 'member-detail-panel-basic'));

  await tab('status');
  check(await inspect(() => !document.querySelector('.member-detail-workspace textarea')));
  await assertLayout('a2-members-status', width);
  if (width === 1440) await capture('a2-members-status-1440');
  await button('이용 정지 시작');
  check(await inspect(() => document.querySelector('textarea[name=reason]')?.required
    && document.querySelector('textarea[name=reason]').value === ''
    && !document.querySelector('textarea[name=roleReason]')
    && [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '이용 정지 내용 확인').disabled));
  await assertLayout('a2-members-status-work', width);
  if (width === 360) await capture('a2-members-status-work-360', true);
  await typeReason('reason');
  await button('이용 정지 내용 확인');
  check(await inspect(() => document.querySelector('textarea[name=reason]').disabled
    && [...document.querySelectorAll('button')].some(node => node.textContent.trim() === '이용 정지 확정' && !node.disabled)));
  check(mutationAttempts.length === 0);
  await button('작업 취소');
  check(await inspect(() => !document.querySelector('.member-detail-workspace textarea')));
  await button('이용 정지 시작');
  await typeReason('reason');
  await tab('role');
  check(await inspect(() => !document.querySelector('.member-detail-workspace textarea')));
  await assertLayout('a2-members-role', width);
  if (width === 1440) await capture('a2-members-role-1440');
  await button('운영자 지정 시작');
  await typeReason('roleReason');
  await button('전체 운영자 지정 내용 확인');
  check(await inspect(() => document.querySelector('textarea[name=roleReason]').disabled
    && [...document.querySelectorAll('button')].some(node => node.textContent.trim() === '전체 운영자 지정 확정' && !node.disabled)));
  check(mutationAttempts.length === 0);
  await button('작업 취소');
  check(await inspect(() => !document.querySelector('.member-detail-workspace textarea')));
  await button('운영자 지정 시작');
  await typeReason('roleReason');
  await member(1);
  check(await inspect(() => document.getElementById('member-detail-tab-basic')?.getAttribute('aria-selected') === 'true'));
  await tab('basic');
  check(await inspect(() => !document.querySelector('.member-detail-workspace textarea')));
  await member(0);
  await tab('status');
  check(await inspect(() => !document.querySelector('.member-detail-workspace textarea')));

  const roleReadsBefore = apiReads.filter(value => value.kind === 'role-history').length;
  await tab('history');
  check(await inspect(() => [...document.querySelectorAll('.member-history-switch button')]
    .some(node => node.getAttribute('aria-pressed') === 'true' && node.textContent.trim() === '이용 상태 이력')));
  await button('권한 변경 이력');
  check(apiReads.filter(value => value.kind === 'role-history').length === roleReadsBefore);
  check(await inspect(() => !document.body.innerText.includes('권한 변경 이력이 없습니다.')));
  await button('권한 변경 이력 조회');
  await wait(() => inspect(() => document.body.innerText.includes('권한 변경 이력이 없습니다.')));
  check(apiReads.filter(value => value.kind === 'role-history').length === roleReadsBefore + 1);
  await assertLayout('a2-members-history', width);
  if (width === 1440) await capture('a2-members-history-1440');
  await tab('basic');
  await tab('history');
  check(await inspect(() => [...document.querySelectorAll('.member-history-switch button')]
    .some(node => node.getAttribute('aria-pressed') === 'true' && node.textContent.trim() === '이용 상태 이력')));

  await member(4);
  for (const id of ['basic', 'status', 'role', 'history']) {
    await tab(id);
    check(await inspect(() => document.querySelector('.member-protection-notices')?.getClientRects().length > 0
      && document.querySelector('.member-persistent-note')?.textContent.includes('기존 정지 기록')
      && !document.querySelector('.member-detail-workspace textarea')
      && !document.querySelector('.member-operation-entry button')));
  }
  if (width === 1440) {
    const savedFresh = fixtures.admin.mfa.freshUntil;
    fixtures.admin.mfa.freshUntil = new Date(Date.now() - 1000).toISOString();
    try {
      await navigate('/admin/members', 'admin');
      await member(0);
      for (const id of ['basic', 'status', 'role', 'history']) {
        await tab(id);
        check(await inspect(() => document.querySelector('.member-protection-notices')?.textContent.includes('상태·권한 변경에는 최근 재인증이 필요합니다.')
          && document.querySelector('.member-protection-notices').getClientRects().length > 0
          && !document.querySelector('.member-detail-workspace textarea')
          && !document.querySelector('.member-operation-entry button')));
      }
    } finally { fixtures.admin.mfa.freshUntil = savedFresh; }
  }
  check(mutationAttempts.length === 0);
  check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
}
async function historyTab(id, keyboard) {
  step = 'history-subtab-' + id;
  if (keyboard) await key(keyboard, keyboard);
  else {
    await inspect(value => document.getElementById('member-history-tab-' + value).focus(), id);
    await key('Enter', 'Enter', '\r');
  }
  await wait(() => inspect(value => document.getElementById('member-history-tab-' + value)?.getAttribute('aria-selected') === 'true'
    && document.activeElement === document.getElementById('member-history-tab-' + value), id));
  check(await inspect(value => {
    const list = document.querySelector('[role=tablist][aria-label="변경 이력 종류"]');
    const tabs = [...list.querySelectorAll('[role=tab]')];
    const panel = document.getElementById('member-history-panel-' + value);
    const inactive = document.getElementById('member-history-panel-' + (value === 'status' ? 'role' : 'status'));
    return tabs.length === 2 && tabs.filter(node => node.tabIndex === 0).length === 1
      && tabs.filter(node => node.getAttribute('aria-selected') === 'true').length === 1
      && tabs.every(node => document.getElementById(node.getAttribute('aria-controls'))?.getAttribute('aria-labelledby') === node.id)
      && panel.getAttribute('role') === 'tabpanel' && !panel.hidden
      && inactive.hidden && inactive.childElementCount === 0
      && document.getElementById('member-detail-tab-history').getAttribute('aria-selected') === 'true'
      && document.querySelector('.member-detail-tabs > [aria-selected=true]').id === 'member-detail-tab-history';
  }, id));
}
async function revisedHistory(width) {
  await viewport(width);
  await navigate('/admin/members', 'admin');
  await member(0);
  await tab('history');
  const before = apiReads.filter(value => value.kind === 'role-history').length;
  await historyTab('status');
  check(await inspect(() => document.querySelectorAll('#member-history-panel-status .review-record').length === 2));
  await historyTab('role', 'ArrowRight');
  await historyTab('status', 'Home');
  await historyTab('role', 'End');
  await historyTab('status', 'ArrowRight');
  await historyTab('role', 'ArrowLeft');
  await historyTab('status', 'Home');
  await key('Tab', 'Tab');
  check(await inspect(() => document.activeElement?.id === 'member-history-panel-status'));
  check(apiReads.filter(value => value.kind === 'role-history').length === before);
  await assertLayout('a3-history-status', width);
  await capture('a3-members-history-status-' + width, width === 360);

  await historyTab('role');
  check(apiReads.filter(value => value.kind === 'role-history').length === before);
  check(await inspect(() => !document.body.innerText.includes('권한 변경 이력이 없습니다.')));
  await key('Tab', 'Tab');
  check(await inspect(() => document.activeElement?.id === 'member-history-panel-role'));
  await button('권한 변경 이력 조회');
  await wait(() => inspect(() => document.body.innerText.includes('권한 변경 이력이 없습니다.')));
  check(apiReads.filter(value => value.kind === 'role-history').length === before + 1);
  await assertLayout('a3-history-role', width);
  if (width === 1440) await capture('a3-members-history-role-1440');
  await historyTab('status');
  check(await inspect(() => document.querySelectorAll('#member-history-panel-status .review-record').length === 2));
  await historyTab('role');
  check(apiReads.filter(value => value.kind === 'role-history').length === before + 1);
  check(mutationAttempts.length === 0);
  check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
}

async function fulfill(requestId, status, body) {
  await browser.send('Fetch.fulfillRequest', {
    requestId,
    responseCode: status,
    responseHeaders: [
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Cache-Control', value: 'no-store' }
    ],
    ...(status === 204 ? {} : { body: Buffer.from(JSON.stringify(body)).toString('base64') })
  });
}

async function releaseRole(status, items = []) {
  check(!!pendingRole);
  const requestId = pendingRole;
  pendingRole = undefined;
  await fulfill(requestId, status, status === 200
    ? { items, nextCursor: null }
    : { error: { code: 'SERVICE_NOT_READY', message: 'Synthetic unavailable' }, requestId: 'ui01-preview' });
}

async function chooseHistory(id) {
  step = 'a4-select-history-' + id;
  await inspect(value => document.getElementById('member-history-tab-' + value).focus(), id);
  await key('Enter', 'Enter', '\r');
  await wait(() => inspect(value => document.getElementById('member-history-tab-' + value)?.getAttribute('aria-selected') === 'true', id));
}

async function roleLoading(count, cached) {
  step = 'a4-loading-request-' + count;
  await wait(() => !!pendingRole && roleRequests === count);
  await wait(() => inspect(value => {
    const panel = document.getElementById('member-history-panel-role');
    const section = panel?.querySelector('[aria-label="권한 변경 이력"]');
    return section?.getAttribute('aria-busy') === 'true'
      && panel.textContent.includes(value
        ? '기존 결과를 표시하며 최신 권한 변경 이력을 확인하고 있습니다…'
        : '권한 변경 이력을 불러오고 있습니다…');
  }, cached));
  check(await inspect(value => {
    const panel = document.getElementById('member-history-panel-role');
    return document.getElementById('member-history-tab-role').disabled
      && document.getElementById('member-history-tab-status').disabled
      && [...panel.querySelectorAll('button')].every(node => node.disabled)
      && panel.querySelectorAll('.review-record').length === (value ? 1 : 0)
      && !panel.querySelector('[role=alert]');
  }, cached));
  // Native activation while the controls are disabled must not issue another request.
  await key('Enter', 'Enter', '\r');
  await key('End', 'End');
  await delay(120);
  check(roleRequests === count);
  roleChecks.push({ phase: 'loading', request: count, cached, duplicateRequests: 0 });
}

async function automaticRoleHistory() {
  await viewport(1440);
  await navigate('/admin/members', 'admin');
  await member(0);
  await inspect(() => document.getElementById('member-detail-tab-history').focus());
  await key('Enter', 'Enter', '\r');
  await wait(() => inspect(() => document.getElementById('member-detail-panel-history')?.hidden === false));
  check(roleRequests === 0);

  await chooseHistory('role');
  await roleLoading(1, false);
  step = 'a4-first-read-failure';
  await releaseRole(503);
  await wait(() => inspect(() => document.querySelector('#member-history-panel-role [role=alert]')?.textContent.includes('불러오지 못했습니다.')));
  check(await inspect(() => !document.getElementById('member-history-panel-role').textContent.includes('권한 변경 이력이 없습니다.')));
  await delay(150);
  check(roleRequests === 1 && !pendingRole);
  roleChecks.push({ phase: 'synthetic-503', requests: 1, automaticRetry: 0, mistakenEmpty: false });

  await button('권한 변경 이력 새로고침');
  await roleLoading(2, false);
  step = 'a4-manual-refresh-loaded';
  const record = {
    id: '88888888-8888-4888-8888-888888888881',
    action: 'REVOKED',
    previousRole: 'SUPER_ADMIN',
    nextRole: 'MEMBER',
    previousVersion: 1,
    nextVersion: 2,
    memberStatusAtChange: 'ACTIVE',
    reason: '디자인 검토용 합성 권한 회수 사유',
    actor: { id: fixtures.admin.user.id, name: fixtures.admin.user.name },
    createdAt: '2026-11-20T00:30:00.000Z'
  };
  await releaseRole(200, [record]);
  await wait(() => inspect(() => document.querySelectorAll('#member-history-panel-role .review-record').length === 1
    && document.querySelector('.review-layout')?.getAttribute('aria-busy') === 'false'));
  check(await inspect(() => !document.querySelector('#member-history-panel-role [role=alert]')
    && !document.body.innerText.includes('인증 서비스에 연결할 수 없습니다.')));
  await chooseHistory('role');
  await key('End', 'End');
  await delay(120);
  check(roleRequests === 2);
  await capture('a4-members-history-role-loaded-1440');
  roleChecks.push({ phase: 'manual-refresh-data', requests: 2, recordCount: 1, errorCleared: true, sameTabRequests: 0 });

  await chooseHistory('status');
  await chooseHistory('role');
  await roleLoading(3, true);
  step = 'a4-reentry-latest-empty';
  await releaseRole(200);
  await wait(() => inspect(() => document.getElementById('member-history-panel-role').textContent.includes('권한 변경 이력이 없습니다.')
    && document.querySelector('.review-layout')?.getAttribute('aria-busy') === 'false'));
  check(await inspect(() => document.querySelectorAll('#member-history-panel-role .review-record').length === 0
    && localStorage.length === 0 && sessionStorage.length === 0));
  await delay(120);
  check(roleRequests === 3 && !pendingRole && mutationAttempts.length === 0);
  roleChecks.push({ phase: 'reentry-latest-empty', requests: 3, retainedWhileLoading: true, recordCount: 0 });
}

try {
  assert.equal(parseAuth(fixtures.anonymous).access, 'ANONYMOUS');
  assert.equal(parseAuth(fixtures.admin).mfa.verified, true);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(dir.pathname, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Network.enable');
  if (attempt === '5' || attempt === '6') {
    await runBPreview({
      browser, web, fixtures, inspect, wait, key, viewport, assertLayout, contrast, capture,
      fulfill, scenario, checks: bChecks, layoutOnly: attempt === '6', setStep: value => { step = value; }
    });
  } else {
    browser.listeners.set('Network.requestWillBeSent', ({ request }) => {
      const url = new URL(request.url);
      if (['http:', 'https:'].includes(url.protocol) && url.hostname !== '127.0.0.1') external = true;
    });
    browser.listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
      const path = new URL(request.url).pathname;
      let body;
      let status = 200;
      if (request.method === 'GET') apiReads.push({ kind: path.endsWith('/role-history') ? 'role-history'
        : path.endsWith('/status-history') ? 'status-history' : path === '/api/auth/session' ? 'auth-session' : 'detail' });
      if (attempt === '4' && request.method === 'GET'
        && path === `/api/admin/members/${fixtures.members[0].id}/role-history`) {
        roleRequests++;
        check(!pendingRole && roleRequests <= 3);
        pendingRole = requestId;
        return;
      }
      if (request.method === 'POST' && path !== '/api/admin/members/search') mutationAttempts.push({ kind: 'forbidden-state-post' });
      if (path === '/api/auth/session') body = fixtures[identity];
      else if (path === '/api/admin/members/search' && request.method === 'POST') {
        const query = JSON.parse(request.postData ?? '{}');
        const q = (query.q ?? '').toLowerCase();
        body = { items: fixtures.members.filter(member => (!q || [member.name, member.email, member.department ?? ''].some(value => value.toLowerCase().includes(q)))
          && (!query.status || query.status === 'ALL' || member.status === query.status)
          && (!query.role || query.role === 'ALL' || member.role === query.role)), nextCursor: null };
      } else {
        const match = path.match(/^\/api\/admin\/members\/([0-9a-f-]+)(\/(status-history|role-history))?$/);
        const member = match && fixtures.members.find(item => item.id === match[1]);
        if (member && request.method === 'GET') body = match[3]
          ? { items: match[3] === 'status-history' && member.id === fixtures.members[0].id ? historyPreview : [],
              nextCursor: null, ...(match[3] === 'status-history' ? { originKnown: member.status !== 'SUSPENDED' } : {}) }
          : { member: fixtures.detail(member) };
        else {
          unexpectedApi.push({ method: request.method, kind: path.startsWith('/api/auth/') ? 'auth-other' : 'other' });
          status = 503;
          body = { error: { code: 'SERVICE_NOT_READY', message: 'UI01 preview fixture only' }, requestId: 'ui01-preview' };
        }
      }
      await fulfill(requestId, status, body);
    });
    await browser.send('Fetch.enable', { patterns: [{ urlPattern: web + '/api/*', requestStage: 'Request' }] });
    if (attempt === '1') for (const width of [1440, 768, 360]) {
      await scenario('a-shell-home-login-members-' + width, async () => {
        await viewport(width);
        await navigate('/');
        await wait(() => inspect(() => !!document.querySelector('a[href="/signup"]')));
        await assertLayout('home', width);
        await contrast('home', width);
        await keyboardSkip();
        check(await inspect(() => ![...document.querySelectorAll('a')].some(link => /예약하기|새 예약/.test(link.textContent))));
        if (width === 1440) await capture('a-home-1440');

        await navigate('/login');
        await wait(() => inspect(() => !!document.querySelector('button[type=submit]') && !document.querySelector('button[type=submit]').disabled));
        await assertLayout('login', width);
        await contrast('login', width);
        await inspect(() => document.querySelector('input[name=email]').focus());
        await key('Tab', 'Tab');
        check(await inspect(() => document.activeElement?.name === 'password'));
        await key('Tab', 'Tab');
        check(await inspect(() => document.activeElement?.type === 'submit'));
        check(await inspect(() => ![...document.querySelectorAll('a,button')].some(node => /Google|비밀번호 찾기/.test(node.textContent))));
        if (width === 1440 || width === 360) await capture('a-login-' + width);

        await navigate('/admin/members', 'admin');
        await wait(() => inspect(count => document.querySelectorAll('.review-list-item').length === count
          && document.querySelector('.member-search')?.getAttribute('aria-busy') === 'false', fixtures.members.length));
        await assertLayout('members-list', width);
        if (width === 1440) await capture('a-members-list-1440');
        await inspect(() => document.querySelector('.review-list-item').focus());
        await key('Enter', 'Enter', '\r');
        step = 'wait-member-detail-' + width;
        await wait(() => inspect(name => document.querySelector('[aria-label="선택한 회원 정보"]')?.textContent.includes(name)
          && document.querySelector('.review-layout')?.getAttribute('aria-busy') === 'false', fixtures.members[0].name));
        await assertLayout('members-detail', width);
        await contrast('members-detail', width);
        check(await inspect(() => document.querySelector('textarea[name=reason]')?.required
          && document.querySelector('textarea[name=roleReason]')?.required));
        if (width === 1440) await capture('a-members-detail-1440');
        if (width <= 768) await mobileMenu(width, width === 360);
        check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
      });
    }
    else if (attempt === '2') for (const width of [1440, 768, 360]) {
      await scenario('a2-member-detail-' + width, () => revisedMembers(width));
    }
    else if (attempt === '3') for (const width of [1440, 360]) {
      await scenario('a3-history-subtabs-' + width, () => revisedHistory(width));
    }
    else await scenario('a4-role-history-auto-refresh', automaticRoleHistory);
  }
  check(unexpectedApi.length === 0 && !external && !browser.interceptionError);
} catch (error) {
  process.exitCode = 1;
  results.push({ name: step, result: 'FAIL', reason: /^(Browser|CDP)/.test(error.message) ? error.message : 'ASSERTION_OR_PRECONDITION', values: 'hidden' });
} finally {
  if (browser) await browser.close();
  mkdirSync(new URL('../reports/UI01/', import.meta.url), { recursive: true });
  const report = { stage: attempt === '6' ? 'B-card-alignment-only' : attempt === '5' ? 'B-new-workflows-only' : 'A-representative-only',
    attempt: Number(attempt), ...(attempt === '5' ? { newBScopeAttempt: 1 } : {}), timestamp: new Date().toISOString(), retry: 0,
    syntheticApiFixture: true, databaseAccess: 0, backendFixtureImports: 0, realAuthIntegrationClaim: false,
    webOrigin: web,
    results, measurements, captures, unexpectedApi, mutationAttempts, apiReads, roleChecks, bChecks, externalRequests: external };
  writeFileSync(new URL(`../reports/UI01/${['5', '6'].includes(attempt) ? 'b' : 'a'}-${attempt}.json`, import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
