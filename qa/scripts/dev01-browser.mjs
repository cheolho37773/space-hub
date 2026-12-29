import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { previewFixtures } from '../fixtures/ui01-preview.mjs';

const web = process.env.DEV01_WEB_ORIGIN ?? 'http://127.0.0.1:5173';
if (!['http://127.0.0.1:5173', 'http://127.0.0.1:5174'].includes(web)) throw new Error('명시 loopback origin 필요');
const base = previewFixtures().admin;
const now = Date.now();
const dev = structuredClone(base);
dev.mfa.freshnessPolicy = 'DEV_SESSION';
dev.mfa.freshUntil = dev.session.absoluteExpiresAt;
const recent = structuredClone(base);
recent.mfa.freshnessPolicy = 'RECENT';
recent.mfa.freshUntil = new Date(now - 60000).toISOString();
const missing = structuredClone(recent);
delete missing.mfa.freshnessPolicy;
const unverified = structuredClone(dev);
Object.assign(unverified, { assurance: 'PASSWORD_ONLY' });
Object.assign(unverified.mfa, { verified: false, freshUntil: null });
const recovery = structuredClone(unverified);
recovery.assurance = 'RECOVERY_ONLY';
recovery.mfa.factorState = 'RECOVERY_REQUIRED';
const unknown = structuredClone(dev);
unknown.mfa.freshnessPolicy = 'UNKNOWN';
const mismatch = structuredClone(dev);
mismatch.mfa.freshUntil = new Date(Date.parse(mismatch.session.absoluteExpiresAt) - 1).toISOString();
const states = { dev, recent, missing, unverified, recovery, unknown, mismatch, 'security-unknown': dev };
const observations = [];
const captures = [];
let browser;
let current = 'dev';
let phase = 'prepare';
let result = 'FAIL';
let apiRequests = 0;
let blocked = 0;
const notice = '개발용: 현재 로그인 세션 동안 추가 인증 유지';
const check = value => assert.equal(Boolean(value), true);

async function inspect(fn, ...args) {
  const response = await browser.send('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, awaitPromise: true, returnByValue: true
  });
  if (response.exceptionDetails) throw new Error('Browser inspection failed');
  return response.result.value;
}
async function wait(fn) {
  for (let index = 0; index < 140; index++) {
    try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
    await delay(50);
  }
  throw new Error('Browser condition timed out');
}
async function key() {
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', text: '\r' });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter' });
}
async function go(name) {
  phase = 'policy-' + name;
  current = name;
  await browser.send('Page.navigate', { url: web + '/security/mfa' });
  await wait(() => inspect(() => !!document.querySelector('h1') && !document.body.innerText.includes('로그인 상태 확인 중')));
}
async function capture(name) {
  phase = 'capture-' + name;
  await inspect(email => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) if (node.textContent.includes(email)) node.parentElement.style.visibility = 'hidden';
    document.activeElement?.blur();
    window.scrollTo(0, 0);
  }, base.user.email);
  check(await inspect(email => !document.body.innerText.includes(email)
    && !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list')
    && ![...document.querySelectorAll('input')].some(node => node.value), base.user.email));
  const { cssContentSize } = await browser.send('Page.getLayoutMetrics');
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true,
    clip: { x: 0, y: 0, width: 1440, height: Math.min(cssContentSize.height, 2000), scale: 1 } });
  writeFileSync(new URL('../artifacts/DEV01/' + name + '.png', import.meta.url), Buffer.from(shot.data, 'base64'));
  captures.push({ file: name + '.png', syntheticApi: true, signedInEmailHidden: true, privateValues: false });
}

try {
  mkdirSync(new URL('../artifacts/DEV01/', import.meta.url), { recursive: true, mode: 0o700 });
  browser = await createBrowser(mkdtempSync(join(new URL('../artifacts/DEV01/', import.meta.url).pathname, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Network.enable');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 960, deviceScaleFactor: 1, mobile: false });
  browser.listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
    const url = new URL(request.url);
    if (url.origin !== web || !['GET', 'HEAD'].includes(request.method)) {
      blocked++;
      await browser.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (!url.pathname.startsWith('/api')) {
      await browser.send('Fetch.continueRequest', { requestId });
      return;
    }
    apiRequests++;
    const state = states[current];
    let body;
    if (url.pathname === '/api/auth/session') body = state;
    else if (url.pathname === '/api/auth/mfa/status') body = {
      factorState: state.mfa.factorState, enrollmentRequired: state.mfa.factorState !== 'ACTIVE',
      recoveryExpiresAt: current === 'recovery' ? new Date(now + 600000).toISOString() : null
    };
    else if (url.pathname === '/api/auth/mfa/security') body = {
      factorState: 'ACTIVE', recoveryCodesRemaining: 10, freshUntil: state.mfa.freshUntil,
      ...(current === 'missing' ? {} : { freshnessPolicy: current === 'security-unknown' ? 'UNKNOWN' : state.mfa.freshnessPolicy })
    };
    else {
      blocked++;
      await browser.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      return;
    }
    await browser.send('Fetch.fulfillRequest', { requestId, responseCode: 200,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
      body: Buffer.from(JSON.stringify(body)).toString('base64') });
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  await go('dev');
  await wait(() => inspect(text => document.body.innerText.includes(text) && !!document.querySelector('.security-code-count'), notice));
  check(await inspect(() => !!document.querySelector('.security-verified-layout')
    && !document.querySelector('.security-primary form') && !document.querySelector('.security-primary input')));
  await capture('dev-session-1440');
  await inspect(() => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === '인증 기기 교체').focus());
  await key();
  await wait(() => inspect(() => document.querySelector('.security-tools input[name=password]')?.required === true));
  observations.push({ name: 'dev-notice-no-repeat-form-current-password-preserved', result: 'PASS' });

  for (const name of ['recent', 'missing']) {
    await go(name);
    await wait(() => inspect(() => !!document.querySelector('.security-code-count')));
    check(await inspect(text => !!document.querySelector('.security-primary form input[name=password]')
      && !!document.querySelector('.security-primary input[name=code]') && document.body.innerText.includes('5분')
      && !document.body.innerText.includes(text), notice));
    if (name === 'recent') await capture('recent-policy-1440');
    observations.push({ name: name + '-strict-default-form-visible', result: 'PASS' });
  }
  await go('unverified');
  await wait(() => inspect(() => !!document.querySelector('input[name=code]') && !document.querySelector('input[name=code]').disabled));
  check(await inspect(text => !document.body.innerText.includes(text)
    && !document.querySelector('a[href="/admin/members"]') && !document.querySelector('.security-verified-layout'), notice));
  observations.push({ name: 'dev-unverified-still-needs-first-mfa', result: 'PASS' });
  await go('recovery');
  await wait(() => inspect(() => document.body.innerText.includes('새 기기 등록 전용 복구 상태')));
  check(await inspect(text => !document.body.innerText.includes(text)
    && !document.querySelector('a[href="/admin/members"]') && !document.querySelector('.security-verified-layout'), notice));
  observations.push({ name: 'dev-recovery-not-elevated', result: 'PASS' });
  for (const name of ['unknown', 'mismatch']) {
    await go(name);
    await wait(() => inspect(() => !!document.querySelector('.auth-notice') && !document.querySelector('.current-user')));
    check(await inspect(text => !document.body.innerText.includes(text)
      && !document.querySelector('.security-verified-layout') && !document.querySelector('input'), notice));
    observations.push({ name: name + '-auth-response-fails-closed', result: 'PASS' });
  }
  await go('security-unknown');
  await wait(() => inspect(() => document.body.innerText.includes('인증 요청 결과를 확인하지 못했습니다.')));
  check(await inspect(() => !document.querySelector('.security-code-count')));
  observations.push({ name: 'unknown-security-summary-error-not-success', result: 'PASS' });
  check(!blocked && !browser.interceptionError);
  check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
  result = 'PASS';
} catch {
  observations.push({ name: phase, result: 'FAIL', category: 'BROWSER_OR_FIXTURE_ASSERTION', values: 'hidden' });
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  const report = { feature: 'DEV01', scope: 'native-browser-synthetic-policy', attempt: 1, retry: 0,
    timestamp: new Date().toISOString(), result, observations, captures, apiRequests, forwardedApiRequests: 0,
    blockedRequests: blocked, realPosts: 0, realDatabase: false, realMfaClaim: false, webOrigin: web };
  mkdirSync(new URL('../reports/DEV01/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../reports/DEV01/browser-1.json', import.meta.url), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
}
