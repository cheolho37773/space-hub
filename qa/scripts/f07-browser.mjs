import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { createSignupFixture } from '../../backend/scripts/f07-qa-fixture.mjs';

const scope = process.argv[2] ?? 'real', web = 'http://127.0.0.1:5174', results = [];
const dir = new URL('../artifacts/F07/', import.meta.url);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const profile = mkdtempSync(join(dir.pathname, 'chrome-')),
  browser = await createBrowser(profile),
  { send, listeners } = browser;
const fixture = await createSignupFixture();
let candidate, step = 'setup', secretLogged = false, signupPosts = 0, payloadSafe = true;
const check = v => assert.equal(Boolean(v), true);
async function inspect(fn,
  ...args) {
  const r = await send('Runtime.evaluate',
    { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Browser inspection failed');
  return r.result.value;
}
async function wait(fn) {
  for (let i = 0; i < 160; i++) {
    try { if (await fn()) return; } catch (e) { if (!e.navigationInProgress) throw e; }
    await delay(50);
  }
  throw new Error('Browser condition timed out');
}
const has = s => inspect(t => document.body.innerText.includes(t), s);
async function navigate(path) {
  await send('Page.navigate', { url: web + path });
  await wait(() => inspect(p => location.pathname === p && !!document.querySelector('h1'), path));
}
const ready = () => wait(() => inspect(() => !!document.querySelector('button[type=submit]') && !document.querySelector('button[type=submit]').disabled));
async function key(key,
  code = key,
  modifiers = 0,
  text) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers, ...(text ? { text } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers: 0 });
}
async function fill(name,
  value) {
  step = `fill-${name}`;
  await inspect(n => document.querySelector(`input[name="${n}"]`).focus(), name);
  await send('Input.insertText', { text: value });
  check(await inspect((n, v) => document.querySelector(`input[name="${n}"]`).value === v, name, value));
}
async function signupFields(c) {
  await fill('email', c.email);
  await key('Tab');
  check(await inspect(() => document.activeElement.name === 'name'));
  await fill('name', c.name);
  await fill('department', c.department ?? '');
  await fill('password', c.password);
  await fill('confirmation', c.password);
}
async function submit() { await key('Enter', 'Enter', 0, '\r'); }
async function scenario(name,
  run) {
  step = name;
  try {
    await run();
    results.push({ name, result: 'PASS' });
  } catch (e) {
    process.exitCode = 1;
    results.push({
      name,
      result: 'FAIL',
      step,
      reason: /^(CDP (command failed|timeout): [A-Za-z.]+|Browser (condition timed out|inspection failed))$/.test(e.message)
        ? e.message
        : 'Assertion failed; values hidden'
    });
  }
}
const fulfill = (id,
  status,
  body,
  headers = []) => send('Fetch.fulfillRequest',
    {
      requestId: id,
      responseCode: status,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, ...headers],
      body: Buffer.from(JSON.stringify(body)).toString('base64')
    });
try {
  await browser.attach();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
  listeners.set('Network.requestWillBeSent',
    ({ request }) => {
      if (request.url === web + '/api/auth/signup') {
        signupPosts++;
        try {
          const p = JSON.parse(request.postData);
          payloadSafe &&= Object.keys(p).every(k => ['email', 'password', 'name', 'department', 'noticeVersion'].includes(k))
            && p.noticeVersion === 'local-signup-v1';
          if (candidate) payloadSafe &&= p.password === candidate.password;
        } catch { payloadSafe = false; }
      }
    });
  listeners.set('Runtime.consoleAPICalled',
    ({ args }) => {
      if (args.some(x => typeof x.value === 'string'
        && (x.value.includes('csrfToken') || x.value.includes('sh_session_') || (candidate && x.value.includes(candidate.password))))) secretLogged = true;
    });
  if (scope === 'real' || scope === 'real-signup') {
    if (scope === 'real') await scenario('signup-empty-layout-labels-notice-360-1440',
      async () => {
        for (const width of [360, 1440]) {
          await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
          await navigate('/signup');
          await ready();
          check(await inspect(() => document.documentElement.scrollWidth <= innerWidth));
          check(await inspect(() => [...document.querySelectorAll('input')].every(i => i.labels?.length === 1)
            && document.querySelector('input[name=password]').autocomplete === 'new-password'
            && document.querySelector('input[name=confirmation]').autocomplete === 'new-password'
            && !document.querySelector('input[type=checkbox]')));
          check(await has('로컬 검증용 개인정보 안내') && await has('부서는 선택 항목') && await has('이메일 소유 인증') && await has('법적 동의가 아닙니다'));
          const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
          writeFileSync(new URL(`signup-${width}.png`, dir), Buffer.from(shot.data, 'base64'));
        }
      });
    await scenario('real-unicode-spaces-signup-double-submit-self-only',
      async () => {
        const budget = await fixture.budget();
        check(budget.signupIpRemaining >= 1);
        candidate = fixture.candidate({ password: '  F07 e\u0301 👩‍🚀 원문 ' + randomBytes(12).toString('base64url') + '  ', department: '  합성 조직 연구실  ' });
        if (scope === 'real-signup') {
          await navigate('/signup');
          await ready();
        }
        // Input.insertText is simulated text insertion; OS clipboard/paste is a manual AC08 check.
        await signupFields(candidate);
        step = 'signup-submit';
        const before = signupPosts;
        await submit();
        await submit();
        await wait(() => has('가입 신청이 접수되었습니다'));
        check(signupPosts === before + 1 && payloadSafe);
        check(await inspect(() => location.pathname === '/signup-complete' && !document.querySelector('.current-user')));
        const stored = await fixture.inspect(candidate);
        check(stored.created && stored.status === 'PENDING' && stored.role === 'MEMBER' && stored.departmentPresent
          && stored.departmentMatches
          && stored.passwordOriginalMatches
          && stored.argon2id
          && stored.noticeEventCorrect
          && stored.eventCount === 1
          && stored.sessions === 0);
        check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0 && !document.cookie.includes('sh_session_')));
        await send('Page.reload');
        await wait(() => has('가입 신청 안내'));
        check(!(await has('가입 신청이 접수되었습니다')));
        await navigate('/login');
        await ready();
        await fill('email', candidate.email);
        await fill('password', candidate.password);
        await submit();
        await wait(() => has('운영자 승인을 기다리고 있습니다'));
        check(await inspect(() => location.pathname === '/account-status'));
        await navigate('/signup');
        await wait(() => has('현재 로그인 중입니다'));
        check(await inspect(() => document.querySelector('form') === null));
        await inspect(() => [...document.querySelectorAll('button')].find(e => e.textContent === '로그아웃').click());
        await wait(() => inspect(() => !document.querySelector('.current-user')));
        check(await fixture.preserved());
      });
  }
  if (scope === 'errors') {
    await scenario('signup-errors-no-automatic-post-network-csrf-503-429-409',
      async () => {
        for (const mode of ['network', 'csrf', '503', '429', '409']) {
          await navigate('/signup');
          await ready();
          candidate = fixture.candidate();
          await signupFields(candidate);
          let posts = 0, reads = 0;
          listeners.set('Fetch.requestPaused',
            async ({ requestId, request }) => {
              if (request.url.endsWith('/session')) {
                reads++;
                return send('Fetch.continueRequest', { requestId });
              }
              posts++;
              if (mode === 'network') return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' });
              const [status, code] = mode === 'csrf'
                ? [403, 'CSRF_INVALID']
                : mode === '503' ? [503, 'SERVICE_NOT_READY'] : mode === '429' ? [429, 'AUTH_RATE_LIMITED'] : [409, 'SIGNUP_UNAVAILABLE'];
              return fulfill(requestId,
                status,
                { error: { code, message: 'F07_UNSAFE_SENTINEL' } },
                mode === '429' ? [{ name: 'Retry-After', value: '42' }] : []);
            });
          await send('Fetch.enable',
            {
              patterns: [{ urlPattern: web + '/api/auth/signup', requestStage: 'Request' },
              { urlPattern: web + '/api/auth/session', requestStage: 'Request' }]
            });
          await submit();
          await wait(() => has(mode === 'network'
            ? '자동으로 다시 제출하지 않습니다'
            : mode === 'csrf'
              ? '가입 요청을 확인하지 못했습니다'
              : mode === '503' ? '인증 서비스에 연결할 수 없습니다' : mode === '429' ? '42초 후 직접 다시 시도' : '이미 신청했다면 로그인을 시도'));
          await delay(150);
          check(posts === 1 && !(await has('F07_UNSAFE_SENTINEL')));
          if (mode === 'csrf') check(reads === 1);
          check(await inspect(() => location.pathname === '/signup' && document.querySelector('input[name=password]').value === ''
            && document.querySelector('input[name=confirmation]').value === ''));
          check(!(await fixture.inspect(candidate)).created);
          await send('Fetch.disable');
          listeners.delete('Fetch.requestPaused');
        }
      });
  }
  if (scope === 'race') {
    await scenario('signup-canceled-on-account-change-discards-late-success',
      async () => {
        await navigate('/signup-complete');
        await wait(() => has('가입 신청 안내'));
        check(!(await has('가입 신청이 접수되었습니다')));
        await navigate('/signup');
        await ready();
        candidate = fixture.candidate();
        await signupFields(candidate);
        let held, requestId, canceled = false, posts = 0, authenticated = false;
        listeners.set('Network.requestWillBeSent',
          ({ requestId: id, request }) => { if (request.url.endsWith('/signup')) requestId = id; });
        listeners.set('Network.loadingFailed',
          ({ requestId: id, canceled: value }) => { if (id === requestId && value) canceled = true; });
        listeners.set('Fetch.requestPaused',
          async ({ requestId: id, request }) => {
            if (request.url.endsWith('/signup')) {
              held = id;
              posts++;
              return;
            }
            if (!authenticated) return send('Fetch.continueRequest', { requestId: id });
            return fulfill(id,
              200,
              {
                user: {
                  id: 'synthetic-account-change',
                  email: 'f07.synthetic-change@space-hub.invalid',
                  name: 'F07 account change synthetic',
                  status: 'PENDING',
                  role: 'MEMBER'
                },
                session: {
                  absoluteExpiresAt: new Date(Date.now() + 28800000).toISOString(),
                  idleExpiresAt: new Date(Date.now() + 1800000).toISOString()
                },
                access: 'SELF_ONLY',
                assurance: 'PASSWORD_ONLY',
                csrfToken: 'synthetic-memory-only'
              });
          });
        await send('Fetch.enable',
          {
            patterns: [{ urlPattern: web + '/api/auth/signup', requestStage: 'Request' },
            { urlPattern: web + '/api/auth/session', requestStage: 'Request' }]
          });
        await submit();
        await wait(async () => Boolean(held));
        await submit();
        check(posts === 1);
        authenticated = true;
        await inspect(() => {
          const c = new BroadcastChannel('space-hub-auth');
          c.postMessage('changed');
          c.close();
        });
        await wait(() => has('현재 로그인 중입니다'));
        try { await fulfill(held, 201, { status: 'PENDING', nextAction: 'LOGIN' }); } catch (error) {
          if (error.message !== 'CDP command failed: Fetch.fulfillRequest') throw error;
          await wait(async () => canceled);
        }
        await delay(100);
        check(await inspect(() => location.pathname === '/signup' && !document.querySelector('input[type=password]')));
        check(!(await has('가입 신청이 접수되었습니다')) && posts === 1);
        check(!(await fixture.inspect(candidate)).created);
        await send('Fetch.disable');
        listeners.delete('Fetch.requestPaused');
      });
  }
  check(!secretLogged && browser.interceptionError === false);
} finally {
  await browser.close();
  try {
    check(await fixture.preserved());
    const budget = await fixture.budget();
    await fixture.close();
    results.push({ name: 'synthetic-cleanup-preservation-no-console-secrets', result: 'PASS', budget });
  } catch {
    results.push({ name: 'synthetic-cleanup-preservation-no-console-secrets', result: 'FAIL', values: 'hidden' });
    process.exitCode = 1;
  }
}
mkdirSync(new URL('../reports/F07/', import.meta.url), { recursive: true });
const out = { scope, at: new Date().toISOString(), retry: 0, results };
writeFileSync(new URL(`../reports/F07/browser-${scope}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
