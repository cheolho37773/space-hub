import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const allowedScopes = ['routes', 'real-api', 'layout', 'storage', 'simulated-errors'];
const selected = argv.length ? argv : allowedScopes;
assert.ok(selected.every(scope => allowedScopes.includes(scope)) && new Set(selected).size === selected.length);
const startAt = new Date().toISOString();
const web = 'http://127.0.0.1:5174';
const healthPaths = ['/api/health/live', '/api/health/ready'];
const qa = fileURLToPath(new URL('../', import.meta.url));
const artifacts = join(qa, 'artifacts', 'F03');
mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const profile = mkdtempSync(join(artifacts, 'chrome-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
  '--disable-background-networking', '--disable-component-update', '--disable-sync',
  '--no-first-run', '--no-default-browser-check', 'about:blank',
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const exited = once(chrome, 'exit');
exited.catch(() => {});
const pending = new Map();
const listeners = new Map();
const responseEvents = [];
const requestEvents = new Map();
const loadingFailures = [];
const results = [];
let messageId = 0;
let sessionId;
let chunked = '';
let interceptionError = false;
chrome.stdio[3].on('error', () => {});
chrome.stdio[4].setEncoding('utf8');
chrome.stdio[4].on('data', chunk => {
  chunked += chunk;
  let end;
  while ((end = chunked.indexOf('\0')) >= 0) {
    const message = JSON.parse(chunked.slice(0, end));
    chunked = chunked.slice(end + 1);
    if (message.id) {
      pending.get(message.id)?.(message);
    } else if (message.sessionId === sessionId) {
      const event = listeners.get(message.method);
      if (event) Promise.resolve(event(message.params)).catch(() => { interceptionError = true; });
    }
  }
});
function send(method, params = {}, session = sessionId) {
  const id = ++messageId;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 7000);
    pending.set(id, message => {
      clearTimeout(timer);
      pending.delete(id);
      if (message.error) {
        const error = new Error(`CDP command failed: ${method}`);
        error.navigationInProgress = method === 'Runtime.evaluate' && /execution context|navigat/i.test(message.error.message);
        reject(error);
      }
      else resolve(message.result);
    });
    chrome.stdio[3].write(`${JSON.stringify({ id, method, params, ...(session ? { sessionId: session } : {}) })}\0`);
  });
}
function check(condition, description) { assert.ok(Boolean(condition), description); }
async function inspect(fn, ...args) {
  const expression = `(${fn.toString()})(...${JSON.stringify(args)})`;
  const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('Browser inspection failed');
  return result.result.value;
}
async function waitFor(description, condition, timeout = 8000) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) {
    try { if (await condition()) return; }
    catch (error) { if (!error.navigationInProgress) throw error; }
    await delay(50);
  }
  throw new Error(`Timed out: ${description}`);
}
const at = path => inspect(expected => location.pathname === expected && Boolean(document.querySelector('h1')), path);
const status = (...strings) => inspect(expected => expected.every(value => document.querySelector('main')?.innerText.includes(value)), strings);
async function navigate(path) {
  const before = await inspect(() => performance.timeOrigin);
  const result = await send('Page.navigate', { url: web + path });
  check(!result.errorText, 'Chrome could not navigate to the prepared web');
  await waitFor('document navigation', async () => await at(path) && await inspect(origin => performance.timeOrigin !== origin, before));
}
async function click(selector, name) {
  check(await inspect((target, label) => {
    const element = [...document.querySelectorAll(target)].find(node => {
      const copy = node.cloneNode(true);
      copy.querySelectorAll('[aria-hidden="true"]').forEach(child => child.remove());
      return copy.textContent.trim() === label;
    });
    if (!element) return false;
    element.click();
    return true;
  }, selector, name), `Missing control: ${name}`);
}
const clickStatus = () => click('nav a', '서비스 상태');
const refresh = () => click('main button', '다시 확인');
const waitHealthy = () => waitFor('healthy status', () => status('연결됨', '준비 완료'));
async function scenario(name, run) {
  if (!selected.includes(name)) return;
  const startedAt = new Date().toISOString();
  try { results.push({ name, startedAt, result: 'passed', evidence: await run() }); }
  catch (error) { results.push({ name, startedAt, result: 'failed', reason: error.message }); }
}
async function setup() {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  listeners.set('Network.responseReceived', ({ response }) => {
    const healthPath = healthPaths.find(path => response.url === web + path);
    if (!healthPath) return;
    const rid = Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'x-request-id')?.[1];
    responseEvents.push({ path: healthPath, url: response.url, status: response.status, requestId: rid });
  });
  listeners.set('Network.requestWillBeSent', ({ requestId, request }) => {
    const path = healthPaths.find(value => request.url === web + value);
    if (path) requestEvents.set(requestId, path);
  });
  listeners.set('Network.loadingFailed', ({ requestId, canceled }) => {
    if (requestEvents.has(requestId)) loadingFailures.push({ path: requestEvents.get(requestId), canceled });
  });
  await send('Page.enable');
  await send('Network.enable');
  await send('Network.setCacheDisabled', { cacheDisabled: true });
}

async function verifyErrors() {
  await navigate('/status');
  await waitHealthy();
  const sentinel = 'F03_UNSAFE_RESPONSE_SENTINEL';
  const errorId = 'e83ae2c7-8351-4bb4-be15-81be9fc1bd3f';
  const evidence = [];
  let mode = 'not-ready';
  const held = [];
  const fulfill = (requestId, responseCode, body, id) => send('Fetch.fulfillRequest', {
    requestId, responseCode,
    responseHeaders: [{ name: 'content-type', value: 'application/json' }, ...(id ? [{ name: 'X-Request-ID', value: id }] : [])],
    body: Buffer.from(JSON.stringify(body)).toString('base64'),
  });
  listeners.set('Fetch.requestPaused', async ({ requestId, request }) => {
    if (mode === 'real') return send('Fetch.continueRequest', { requestId });
    if (mode === 'network') return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionRefused' });
    if (request.url.endsWith('/live')) return fulfill(requestId, 200, { status: 'ok' });
    if (mode === 'not-ready') return fulfill(requestId, 503, { error: { code: 'SERVICE_NOT_READY', message: sentinel }, requestId: errorId }, errorId);
    if (mode === 'malformed') return fulfill(requestId, 200, { status: sentinel }, sentinel);
    held.push(requestId);
  });
  await send('Fetch.enable', { patterns: healthPaths.map(path => ({ urlPattern: web + path, requestStage: 'Request' })) });
  const noLeak = () => inspect(value => !document.body.innerText.includes(value), sentinel);
  try {
    await refresh();
    await waitFor('503 distinction', () => status('연결됨', '준비 안 됨'));
    check(await noLeak(), 'Unsanitized 503 response shown');
    evidence.push('503 with connected API and DB not ready');

    mode = 'malformed';
    await refresh();
    await waitFor('invalid response UI', () => status('응답 형식'));
    check(await noLeak(), 'Unsanitized malformed response shown');
    evidence.push('malformed 200 and invalid request ID hidden');

    mode = 'network';
    await refresh();
    await waitFor('connection failure UI', () => status('서비스 연결을 확인할 수 없습니다'));
    evidence.push('transport failure');

    mode = 'hold';
    const timedOut = loadingFailures.length;
    await refresh();
    await waitFor('delayed ready loading UI', async () => held.length === 1 && await status('확인 중'));
    check(await inspect(() => {
      const button = document.querySelector('main button');
      return button && (button.disabled || button.getAttribute('aria-disabled') === 'true');
    }), 'Recheck button enabled while request is active');
    await refresh();
    await waitFor('timeout and aborted request', async () => await status('시간이 초과') && loadingFailures.slice(timedOut).some(item => item.path.endsWith('/ready') && item.canceled));
    check(held.length === 1, 'Duplicate click started overlapping readiness requests');
    evidence.push('loading, duplicate click suppression and timeout cancellation');

    const canceled = loadingFailures.length;
    await refresh();
    await waitFor('request held before navigation', () => held.length === 2);
    await click('nav a', '홈');
    await waitFor('leave route and cancel outstanding ready request', async () => await at('/') && loadingFailures.slice(canceled).some(item => item.path.endsWith('/ready') && item.canceled));
    evidence.push('leaving status cancels pending browser request');

    mode = 'real';
    await clickStatus();
    await waitHealthy();
    await refresh();
    await waitHealthy();
    check(await noLeak() && !interceptionError, 'Recovery rendered stale output or interception failed');
    evidence.push('normal response restored and user recheck succeeds');
    return evidence;
  } finally {
    listeners.delete('Fetch.requestPaused');
    await send('Fetch.disable');
  }
}

try {
  await setup();
  await scenario('routes', async () => {
    await navigate('/');
    await clickStatus();
    await waitFor('status route', () => at('/status'));
    await click('nav a', '홈');
    await waitFor('home route', () => at('/'));
    await navigate('/status');
    const before = await inspect(() => performance.timeOrigin);
    await send('Page.reload');
    await waitFor('status reload', async () => await at('/status') && await inspect(origin => performance.timeOrigin !== origin, before));
    const unknown = '/qa-f03-unregistered-sentinel';
    await navigate(unknown);
    check(await inspect(value => !document.body.innerText.includes(value), unknown), 'Unknown path echoed on screen');
    check(await inspect(() => [...document.querySelectorAll('main a')].some(link => link.getAttribute('href') === '/')), 'Missing recovery link in not-found page');
    await inspect(() => document.querySelector('main a[href="/"]')?.click());
    await waitFor('404 home recovery', () => at('/'));
    return { homeToStatus: true, statusToHome: true, directAndReload: true, unknownRecovered: true };
  });
  await scenario('real-api', async () => {
    await navigate('/');
    const first = responseEvents.length;
    await clickStatus();
    await waitHealthy();
    const actual = responseEvents.slice(first);
    const log = readFileSync(new URL('../../backend/.cache/f02/api-test.log', import.meta.url), 'utf8');
    const records = log.split(/\r?\n/).filter(Boolean).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
    const evidence = healthPaths.map(path => {
      const matches = actual.filter(event => event.path === path && event.status === 200 && /^[a-f0-9-]{36}$/i.test(event.requestId ?? ''));
      check(matches.length > 0, 'Missing same-origin health response or request ID');
      const response = matches[0];
      check(records.some(row => row.requestId === response.requestId && row.route === path && row.status === 200 && row.method === 'GET'), 'Browser response did not match QA backend request record');
      return { ...response, backendPort: 3001, backendLogMatched: true };
    });
    check(await inspect(() => Boolean(document.querySelector('main time[datetime]'))), 'Missing last health check timestamp');
    return evidence;
  });
  await scenario('layout', async () => {
    const widths = [];
    for (const width of [360, 768, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      await navigate('/status');
      await waitHealthy();
      const metrics = await inspect(() => ({
        viewport: innerWidth, content: document.documentElement.scrollWidth,
        visible: [...document.querySelectorAll('nav a, main h1, main button')].every(node => {
          const rect = node.getBoundingClientRect();
          return rect.width > 0 && rect.left >= 0 && rect.right <= innerWidth;
        }),
        liveAnnouncement: Boolean(document.querySelector('[role="status"], [aria-live]')),
      }));
      check(metrics.viewport === width && metrics.content <= width && metrics.visible && metrics.liveAnnouncement, `Layout or announcement at ${width}px`);
      widths.push(metrics);
      if (width !== 768) {
        const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        writeFileSync(join(artifacts, `status-${width}-${startAt.replace(/[:.]/g, '-')}.png`), Buffer.from(data, 'base64'), { flag: 'wx', mode: 0o600 });
      }
    }
    await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 900, deviceScaleFactor: 1, mobile: false });
    await navigate('/status');
    await waitHealthy();
    async function key(keyName, code, number, text) {
      // CDP nativeVirtualKeyCode is platform-specific. Use the portable fields,
      // as Puppeteer's CDP keyboard does, instead of passing a Windows value
      // as the macOS native key code.
      const params = { key: keyName, code, windowsVirtualKeyCode: number };
      const keyDown = text ? { type: 'keyDown', text, unmodifiedText: text } : { type: 'rawKeyDown' };
      await send('Input.dispatchKeyEvent', { ...keyDown, ...params });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
    }
    const order = [];
    for (let i = 0; i < 8; i++) {
      await key('Tab', 'Tab', 9);
      const focus = await inspect(() => {
        const element = document.activeElement;
        const copy = element.cloneNode(true);
        copy.querySelectorAll('[aria-hidden="true"]').forEach(child => child.remove());
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return { name: copy.textContent.trim().slice(0, 55), tag: element.tagName, href: element.getAttribute('href'), visible: (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none', onScreen: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight };
      });
      order.push(focus);
      if (focus.tag === 'BUTTON' && focus.name === '다시 확인') break;
    }
    check(order[0]?.href?.startsWith('#') && order[0].onScreen, 'Skip-to-main link missing as first visible keyboard control');
    check(order.findIndex(item => item.href === '/') >= 1 && order.findIndex(item => item.href === '/status') > order.findIndex(item => item.href === '/'), 'Keyboard navigation order');
    const last = order.at(-1);
    check(last?.tag === 'BUTTON' && last.name === '다시 확인' && last.visible && last.onScreen, 'Visible keyboard focus on retry button');
    await inspect(() => {
      window.__f03KeyEvidence = [];
      const button = document.activeElement;
      for (const type of ['keydown', 'keypress', 'keyup', 'click']) {
        button.addEventListener(type, event => window.__f03KeyEvidence.push({ type, key: event.key, trusted: event.isTrusted }));
      }
    });
    const first = responseEvents.length;
    await key('Enter', 'Enter', 13, '\r');
    try {
      await waitFor('keyboard recheck', () => responseEvents.length >= first + 2);
    } catch (error) {
      const events = await inspect(() => window.__f03KeyEvidence);
      throw new Error(`${error.message}; events=${JSON.stringify(events)}`);
    }
    await waitHealthy();
    const keyboardEvents = await inspect(() => window.__f03KeyEvidence);
    check(keyboardEvents.some(event => event.type === 'click' && event.trusted), 'Keyboard activation did not produce a trusted click');
    return { widths, keyboardFocusOrder: order.map(({ name, tag }) => ({ name, tag })), keyboardEvents, keyboardRecheck: true };
  });
  await scenario('storage', async () => {
    await navigate('/status');
    await waitHealthy();
    const storage = await inspect(() => ({ local: localStorage.length, session: sessionStorage.length, cookie: document.cookie.length }));
    check(Object.values(storage).every(count => count === 0), 'Status UI persisted data to browser storage');
    const stores = await send('Storage.getUsageAndQuota', { origin: web });
    const persisted = stores.usageBreakdown.filter(item => ['indexeddb', 'cache_storage', 'service_workers'].includes(item.storageType));
    check(persisted.every(item => item.usage === 0), 'Status UI persisted IndexedDB or Cache Storage data');
    const dist = new URL('../../frontend/dist/', import.meta.url);
    const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(file => file.isFile());
    check(files.some(file => file.name.endsWith('.js')), 'No built JavaScript found');
    const denied = /postgres(?:ql)?:\/\/|DATABASE_URL|POSTGRES_[A-Z_]*PASSWORD|SLACK_(?:BOT|SIGNING|WEBHOOK)|OAUTH_CLIENT_SECRET|API_PROXY_TARGET|127\.0\.0\.1:300[01]|F02-(?:dev|test)/i;
    for (const file of files) {
      check(!denied.test(readFileSync(join(file.parentPath, file.name), 'utf8')), 'Server configuration or credential pattern found in build');
    }
    const publicExampleStatus = await inspect(async () => (await fetch('/.env.example', { method: 'HEAD', cache: 'no-store', redirect: 'error' })).status);
    check([403, 404].includes(publicExampleStatus), 'Vite served the placeholder environment file');
    return { ...storage, indexedDBAndAppCacheEmpty: true, distFilesChecked: files.length, knownPrivatePatternsFound: 0, placeholderEnvHead: publicExampleStatus };
  });
  // Scenario args let a failed scope be rechecked without invoking passed ones.
  await scenario('simulated-errors', async () => verifyErrors());
} catch (error) {
  results.push({ name: 'browser-setup', result: 'failed', reason: error.message });
} finally {
  if (chrome.exitCode === null && chrome.signalCode === null) {
    try { await send('Browser.close', {}, null); } catch { chrome.kill('SIGTERM'); }
  }
  await Promise.race([exited.catch(() => {}), delay(5000, undefined, { ref: false })]);
  if (chrome.exitCode !== null || chrome.signalCode !== null) rmSync(profile, { recursive: true, force: true });
}
const report = { startedAt: startAt, finishedAt: new Date().toISOString(), qaWeb: web, browser: 'Google Chrome CDP headless', results };
writeFileSync(join(artifacts, `browser-${startAt.replace(/[:.]/g, '-')}.json`), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(report));
if (results.some(row => row.result === 'failed')) process.exitCode = 1;
