import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { createMfaFixture } from '../../backend/scripts/f17-qa-fixture.mjs';
const scope = process.argv[2] ?? 'registration',
  attempt = /^[123]$/.test(process.argv[3] ?? '') ? process.argv[3] : null,
  web = 'http://127.0.0.1:5174',
  results = [],
  secrets = [],
  posts = [];
let step = 'setup', secretLogged = false, external = false;
const dir = new URL('../artifacts/F17/', import.meta.url);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const profile = mkdtempSync(join(dir.pathname, 'chrome-')),
  browser = await createBrowser(profile),
  { send, listeners } = browser,
  fixture = await createMfaFixture();
const check = v => assert.equal(Boolean(v), true);
async function inspect(fn,
  ...args) {
  const r = await send('Runtime.evaluate',
    { expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error('Browser inspection failed');
  return r.result.value;
}
async function wait(fn) {
  for (let i = 0; i < 180; i++) {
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
async function key(key,
  code = key,
  text) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, ...(text ? { text } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
}
const enter = () => key('Enter', 'Enter', '\r');
async function fill(name,
  value,
  title) {
  step = `fill-${name}`;
  check(await inspect((n,
    t) => {
    const root = t ? [...document.querySelectorAll('form')].find(f => f.querySelector('h2')?.textContent === t) : document;
    const e = root?.querySelector(`input[name="${n}"]`);
    if (!e || e.disabled) return false;
    e.focus();
    return true;
  },
    name,
    title));
  await send('Input.insertText', { text: value });
}
async function click(label) {
  check(await inspect(t => {
    const e = [...document.querySelectorAll('button')].find(x => x.textContent === t && !x.disabled);
    e?.click();
    return !!e;
  },
    label));
}
async function login(u) {
  secrets.push(u.password);
  await navigate('/login');
  await wait(() => inspect(() => !!document.querySelector('input[name=email]') && !document.querySelector('button[type=submit]').disabled));
  await fill('email', u.email);
  await key('Tab');
  check(await inspect(() => document.activeElement.name === 'password'));
  await send('Input.insertText', { text: u.password });
  await enter();
  await wait(() => inspect(() => location.pathname === '/security/mfa' && !!document.querySelector('.current-user')));
  await wait(() => inspect(() => !!document.querySelector('.mfa-card') && !document.querySelector('.mfa-card').innerText.includes('인증 요청을 처리하고 있습니다.')
    && ![...document.querySelectorAll('button')].some(b => b.textContent === '인증 상태 다시 확인')));
}
async function start(u,
  title = '인증 앱 등록 시작') {
  step = 'wait-password-form';
  await wait(() => inspect(t => {
    const f = [...document.querySelectorAll('form')].find(f => f.querySelector('h2')?.textContent === t);
    return !!f?.querySelector('input[name=password]') && !f.querySelector('input[name=password]').disabled;
  },
    title));
  await fill('password', u.password, title);
  await enter();
  await wait(() => inspect(() => !!document.querySelector('.mfa-secret')));
  const seed = await inspect(() => document.querySelector('.mfa-secret').textContent);
  secrets.push(seed);
  return seed;
}
async function confirm(seed) {
  for (const width of [360, 1440]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    check(await inspect(() => {
      const i = document.querySelector('input[name=code]');
      return document.documentElement.scrollWidth <= innerWidth && i.labels?.length === 1 && i.inputMode === 'numeric'
        && i.autocomplete === 'one-time-code'
        && i.pattern === '[0-9]{6}';
    }));
  }
  await fill('code', fixture.otp(seed));
  await key('Tab');
  check(await inspect(() => document.activeElement?.textContent === '새 기기 등록 확정'));
  const before = posts.filter(p => p.endsWith('/enrollment/confirm')).length;
  await enter();
  await wait(() => inspect(() => document.querySelectorAll('.recovery-code-list li').length === 10));
  check(posts.filter(p => p.endsWith('/enrollment/confirm')).length === before + 1);
  await delay(150);
  check(await inspect(() => document.querySelectorAll('.recovery-code-list li').length === 10));
  const codes = await inspect(() => [...document.querySelectorAll('.recovery-code-list code')].map(c => c.textContent));
  secrets.push(...codes);
  return codes;
}
async function register(u) {
  const seed = await start(u);
  const codes = await confirm(seed);
  return { seed, codes };
}
async function accountChanged() {
  await inspect(() => {
    const c = new BroadcastChannel('space-hub-auth');
    c.postMessage('changed');
    c.close();
  });
}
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
        : 'ASSERTION_OR_FIXTURE',
      values: 'hidden'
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
      try {
        const u = new URL(request.url);
        if (['http:', 'https:'].includes(u.protocol) && u.hostname !== '127.0.0.1') external = true;
        if (request.method === 'POST' && u.pathname.startsWith('/api/auth/mfa/')) posts.push(u.pathname);
      } catch {}
    });
  listeners.set('Runtime.consoleAPICalled',
    ({ args }) => {
      if (args.some(x => typeof x.value === 'string' && (secrets.some(s => x.value.includes(s)) || /csrfToken|sh_session_/.test(x.value)))) secretLogged = true;
    });
  if (scope === 'registration') await scenario('actual-enrollment-codes-survive-self-echo-tabs-rotate-stale-readonly',
    async () => {
      const u = await fixture.create();
      await login(u);
      for (const width of [360, 1440]) {
        await send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
        check(await inspect(() => document.documentElement.scrollWidth <= innerWidth
          && [...document.querySelectorAll('input')].every(i => i.labels?.length === 1)));
      }
      const e = await register(u);
      check(await inspect(() => !document.querySelector('.mfa-secret') && !document.querySelector('.mfa-qr') && localStorage.length === 0
        && sessionStorage.length === 0));
      check(await fixture.plaintextAbsent(u, [e.seed, ...e.codes]));
      const t = await send('Target.createTarget', { url: web + '/account-status' }),
        { sessionId: second } = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true });
      await wait(async () => {
        const r = await send('Runtime.evaluate',
          { expression: 'Boolean(document.querySelector(".current-user"))', returnByValue: true },
          second);
        return r.result.value;
      });
      await send('Runtime.evaluate',
        { expression: '[...document.querySelectorAll("button")].find(b=>b.textContent==="로그아웃").click()' },
        second);
      await wait(() => inspect(() => !document.querySelector('.recovery-code-list') && !document.querySelector('.current-user')));
      await send('Target.closeTarget', { targetId: t.targetId });
      await login(u);
      await fill('code', fixture.otp(e.seed, 1));
      await enter();
      await wait(() => has('추가 인증 완료'));
      await click('복구 코드 새로 발급');
      await wait(() => inspect(() => document.querySelectorAll('.recovery-code-list li').length === 10));
      await delay(150);
      check(await inspect(() => document.querySelectorAll('.recovery-code-list li').length === 10));
      await send('Page.reload');
      await wait(() => has('표시할 새 복구 코드가 없습니다'));
      await navigate('/security/mfa');
      await wait(() => has('추가 인증 완료'));
      await fixture.ageFresh(u);
      await accountChanged();
      await wait(() => has('먼저 중요 작업 재인증을 완료하세요'));
      check(await inspect(() => [...document.querySelectorAll('button')].find(b => b.textContent === '복구 코드 새로 발급').disabled));
      check(posts.every(p => !p.includes('/me')));
      check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0 && !document.cookie.includes('sh_session_')));
    });
  if (scope === 'replace-recover') await scenario('actual-pending-expiry-device-replacement-recovery-expiry-restart',
    async () => {
      const u = await fixture.create();
      await login(u);
      await register(u);
      await click('안전하게 보관했습니다');
      await wait(() => has('추가 인증 완료'));
      const expired = await start(u, '새 기기 등록 시작');
      await fixture.expirePending(u);
      await fill('code', fixture.otp(expired));
      await enter();
      await wait(() => has('등록 요청이 만료되었거나'));
      check(await inspect(() => !document.querySelector('.mfa-secret') && !document.querySelector('.mfa-qr')));
      check((await fixture.inspect(u)).factorState === 'ACTIVE');
      const replacement = await start(u, '새 기기 등록 시작'), codes = await confirm(replacement);
      await click('안전하게 보관했습니다');
      await navigate('/security/mfa/recover');
      await fill('password', u.password);
      await fill('recoveryCode', codes[0]);
      await enter();
      await wait(() => has('새 기기 등록 전용 복구 상태'));
      check(await inspect(() => ![...document.querySelectorAll('button')].some(b => b.textContent === '복구 코드 새로 발급')));
      await fixture.expireRecovery(u);
      await accountChanged();
      await wait(() => inspect(() => !document.querySelector('.current-user')));
      await login(u);
      await wait(() => has('비밀번호만으로 새 기기를 등록할 수 없습니다'));
      check(await inspect(() => ![...document.querySelectorAll('form h2')].some(e => e.textContent === '인증 앱 등록 시작')));
      await navigate('/security/mfa/recover');
      await fill('password', u.password);
      await fill('recoveryCode', codes[1]);
      await enter();
      await wait(() => has('새 기기 등록 전용 복구 상태'));
      await register(u);
      check((await fixture.inspect(u)).unusedCurrentCodes === 10);
    });
  if (scope === 'errors') await scenario('mfa-fixed-errors-no-auto-post-network-csrf-503-429',
    async () => {
      const u = await fixture.create();
      await login(u);
      for (const mode of ['network', 'csrf', '503', '429']) {
        await navigate('/security/mfa');
        await wait(() => inspect(() => !!document.querySelector('input[name=password]') && !document.querySelector('button[type=submit]').disabled));
        let count = 0;
        listeners.set('Fetch.requestPaused',
          ({ requestId }) => {
            count++;
            if (mode === 'network') return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' });
            return fulfill(requestId,
              mode === 'csrf' ? 403 : mode === '503' ? 503 : 429,
              {
                error: {
                  code: mode === 'csrf' ? 'CSRF_INVALID' : mode === '503' ? 'SERVICE_NOT_READY' : 'AUTH_RATE_LIMITED',
                  message: 'F17_UNSAFE_SENTINEL'
                }
              },
              mode === '429' ? [{ name: 'Retry-After', value: '42' }] : []);
          });
        await send('Fetch.enable', { patterns: [{ urlPattern: web + '/api/auth/mfa/enrollment/start', requestStage: 'Request' }] });
        await fill('password', u.password, '인증 앱 등록 시작');
        await enter();
        await wait(() => has(mode === 'network'
          ? '자동으로 다시 제출하지 않습니다'
          : mode === 'csrf' ? '인증 요청을 확인하지 못했습니다' : mode === '503' ? '인증 서비스에 연결할 수 없습니다' : '42초 후 직접 다시 시도'));
        await delay(100);
        check(count === 1 && !(await has('F17_UNSAFE_SENTINEL')));
        check(await inspect(() => !document.querySelector('.mfa-secret') && !document.querySelector('.mfa-qr')
          && document.querySelector('input[name=password]').value === ''));
        await send('Fetch.disable');
        listeners.delete('Fetch.requestPaused');
      }
    });
  if (scope === 'late') await scenario('mfa-late-seed-response-canceled-and-not-rendered',
    async () => {
      const u = await fixture.create();
      await login(u);
      let held, networkId, canceled = false, count = 0;
      listeners.set('Network.requestWillBeSent',
        ({ requestId, request }) => { if (request.url.endsWith('/enrollment/start')) networkId = requestId; });
      listeners.set('Network.loadingFailed',
        ({ requestId, canceled: value }) => { if (requestId === networkId && value) canceled = true; });
      listeners.set('Fetch.requestPaused', ({ requestId }) => {
        held = requestId;
        count++;
      });
      await send('Fetch.enable', { patterns: [{ urlPattern: web + '/api/auth/mfa/enrollment/start', requestStage: 'Request' }] });
      await fill('password', u.password, '인증 앱 등록 시작');
      await enter();
      await wait(async () => Boolean(held));
      await enter();
      check(count === 1);
      await accountChanged();
      await wait(() => inspect(() => !!document.querySelector('input[name=password]') && !document.querySelector('button[type=submit]').disabled));
      try {
        await fulfill(held,
          200,
          {
            enrollmentId: 'synthetic-late',
            expiresAt: new Date(Date.now() + 300000).toISOString(),
            secret: 'JBSWY3DPEHPK3PXP',
            otpauthUri: 'otpauth://totp/synthetic',
            qrDataUrl: 'data:image/png;base64,iVBORw0KGgo='
          });
      } catch (e) {
        if (e.message !== 'CDP command failed: Fetch.fulfillRequest') throw e;
        await wait(async () => canceled);
      }
      await delay(100);
      check(await inspect(() => !document.querySelector('.mfa-secret') && !document.querySelector('.mfa-qr')));
      await send('Fetch.disable');
      listeners.delete('Fetch.requestPaused');
    });
  check(!secretLogged && !external && browser.interceptionError === false);
} finally {
  await browser.close();
  try {
    check(await fixture.preserved());
    const budget = await fixture.budget();
    await fixture.close();
    results.push({ name: 'cleanup-preservation-no-secret-console-external-requests', result: 'PASS', budget });
  } catch {
    process.exitCode = 1;
    results.push({ name: 'cleanup-preservation-no-secret-console-external-requests', result: 'FAIL', values: 'hidden' });
  }
}
mkdirSync(new URL('../reports/F17/', import.meta.url), { recursive: true });
const out = { scope, at: new Date().toISOString(), retry: 0, results };
writeFileSync(new URL(`../reports/F17/browser-${scope}${attempt?'-'+attempt:''}.json`, import.meta.url),
  JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify(out));
