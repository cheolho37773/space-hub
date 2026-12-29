import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { TARGETS, assertQaPath } from '../../config/targets.mjs';
import { createBrowser } from '../../scripts/lib/cdp.mjs';
import { Blocked, check } from '../../scripts/lib/results.mjs';
import { health, validId } from '../integration/health.test.mjs';

export async function e2e(checks,
  directory) {
  try {
    const response = await fetch(`${TARGETS.web}/status`, { redirect: 'error', signal: AbortSignal.timeout(6000) });
    if (response.status !== 200) throw new Blocked();
  } catch { throw new Blocked(); }
  const profile = mkdtempSync(assertQaPath(join(directory, 'chrome-')));
  let browser;
  try { browser = await createBrowser(profile); } catch { throw new Blocked(); }
  const responses = [];
  const paths = [health.live.path, health.ready.path];
  try {
    const { send, listeners } = browser;
    await browser.attach();
    listeners.set('Network.responseReceived',
      ({ response }) => {
        const path = paths.find(value => response.url === TARGETS.web + value);
        if (path) responses.push({
          path,
          status: response.status,
          requestId: Object.entries(response.headers).find(([key]) => key.toLowerCase() === 'x-request-id')?.[1]
        });
      });
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
    const navigation = await send('Page.navigate', { url: `${TARGETS.web}/status` });
    check(checks, 'status:navigation', !navigation.errorText, 'direct /status succeeds', !navigation.errorText);
    const deadline = performance.now() + 8000;
    let state = {};
    while (performance.now() < deadline) {
      try {
        const evaluated = await send('Runtime.evaluate',
          {
            expression: `(() => { const main = document.querySelector('main'); const time = main?.querySelector('time[datetime]'); return { path: location.pathname, title: Boolean(document.querySelector('h1')), healthy: Boolean(main?.innerText.includes('연결됨') && main?.innerText.includes('준비 완료')), lastChecked: Boolean(time && Number.isFinite(Date.parse(time.dateTime)) && time.textContent.trim()) }; })()`,
            returnByValue: true,
          });
        state = evaluated.result.value ?? {};
      } catch (error) { if (!error.navigationInProgress) throw error; }
      if (state.healthy && state.lastChecked && responses.length >= 2) break;
      await delay(50); // bounded UI readiness observation; no scenario retry
    }
    check(checks,
      'status:route-and-heading',
      state.path === '/status' && state.title,
      'status route with heading',
      state.path === '/status' && Boolean(state.title));
    check(checks, 'status:api-and-db', state.healthy === true, 'connected API and ready DB', Boolean(state.healthy));
    check(checks,
      'status:last-checked',
      state.lastChecked === true,
      'valid visible last-check timestamp',
      Boolean(state.lastChecked));
    const records = readFileSync(new URL('../../../backend/.cache/f02/api-test.log', import.meta.url), 'utf8').split(/\r?\n/).filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } });
    const evidence = paths.map(path => {
      const response = responses.find(value => value.path === path && value.status === 200 && validId(value.requestId));
      check(checks, `${path}:same-origin`, Boolean(response), 'same-origin 200 with UUID v4', Boolean(response));
      const matched = records.some(row => row.requestId === response.requestId && row.route === path && row.status === 200 && row.method === 'GET');
      check(checks, `${path}:backend-log`, matched, 'matching backend request record', matched);
      return { ...response, origin: TARGETS.web, backendPort: 3001, backendLogMatched: matched };
    });
    const screenshot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(assertQaPath(join(directory, 'status.png')),
      Buffer.from(screenshot.data, 'base64'),
      { flag: 'wx', mode: 0o600 });
    return { browser: 'Google Chrome CDP headless', requests: evidence, screenshot: 'status.png' };
  } finally { await browser.close(); }
}
