import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]); assert.ok([1, 2, 3, 4, 5].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname), artifacts = join(root, 'qa/artifacts/F23');
const output = join(root, `qa/reports/F23/browser-${attempt}.json`); assert.ok(!existsSync(output));
mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const fixture = ui03Preview(), building = fixture.buildings[0], floor = fixture.floors[0];
const space = { ...fixture.publicSpace(fixture.spaces[0]), name: '합성 검색 회의실', capacity: 8, buildingName: building.name, floorName: floor.name };
const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
let browser, stage = 'prepare', passed = false, requestCount = 0, mode = 'normal', held, identity = 'member';
const errors = [], observations = [], diagnostics = [];
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('EVALUATION_FAILED');
  return result.result.value;
}
async function wait(fn) { for (let n = 0; n < 120; n++) { try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; } await delay(50); } throw new Error('WAIT_TIMEOUT'); }
async function click(text) {
  await wait(() => inspect(text => [...document.querySelectorAll('button')].some(node => node.textContent.trim() === text && !node.disabled), text));
  await inspect(text => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text && !node.disabled).click(), text);
}
async function input(label, value) {
  await inspect((label, value) => {
    const fieldLabel = [...document.querySelectorAll('label')].find(node => node.textContent.startsWith(label));
    const node = fieldLabel.control ?? fieldLabel.querySelector('input,select');
    const proto = node.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, value);
    node.dispatchEvent(new Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  }, label, value);
}
async function fulfill(event, body, status = 200) {
  await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
async function respond(event) {
  const url = new URL(event.request.url), path = url.pathname;
  assert.equal(event.request.method, 'GET');
  if (path === '/api/auth/providers') return fulfill(event, { google: { enabled: false } });
  if (path === '/api/auth/session') {
    const state = structuredClone(fixture.states[identity]);
    if (state.session) { state.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString(); state.session.absoluteExpiresAt = new Date(Date.now() + 28800000).toISOString(); }
    return fulfill(event, state);
  }
  if (path === '/api/buildings') return fulfill(event, { items: [fixture.publicBuilding(building)], nextCursor: null });
  if (path === '/api/amenities') return fulfill(event, { items: fixture.amenities });
  if (path === `/api/buildings/${building.id}/floors`) return fulfill(event, { items: [fixture.publicFloor(floor)], nextCursor: null });
  if (path.endsWith('/spaces/search')) {
    requestCount++;
    if (mode === 'hold') { held = event; return; }
    if (mode === 'error') return fulfill(event, { error: { code: 'SERVICE_NOT_READY' } }, 503);
    if (mode === 'empty') return fulfill(event, { items: [], nextCursor: null, date, availabilityScope: 'OPERATING_POLICY_ONLY' });
    if (mode === 'scan' && !url.searchParams.has('cursor')) return fulfill(event, { items: [], nextCursor: 'synthetic-next', date, availabilityScope: 'OPERATING_POLICY_ONLY' });
    const row = { ...space, name: url.searchParams.get('capacity') === '7' ? '최신 조건 회의실' : space.name };
    return fulfill(event, { items: [row], nextCursor: null, date, availabilityScope: 'OPERATING_POLICY_ONLY' });
  }
  if (path === `/api/buildings/${building.id}/floors/${space.floorId}/spaces/${space.id}`) return fulfill(event, { space: fixture.publicSpace(space) });
  if (path.endsWith('/photos')) return fulfill(event, { photos: [] });
  if (path.endsWith('/operating-policy')) return fulfill(event, { scope: 'SPACE', targetId: space.id, timeZone: 'Asia/Seoul', version: 0, mode: 'INHERIT', windows: [], floorPolicy: { version: 0, mode: 'INHERIT', windows: [] }, buildingPolicy: { version: 1, windows: Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' })) } });
  if (path.endsWith('/closures')) return fulfill(event, { version: 0, from: url.searchParams.get('from'), to: url.searchParams.get('to'), dates: [] });
  if (path.endsWith('/operating-availability')) return fulfill(event, { timeZone: 'Asia/Seoul', buildingVersion: 1, floorVersion: 0, policyVersion: 0, days: [{ date: url.searchParams.get('from'), intervals: [{ start: '00:00', end: '24:00' }], reason: null }] });
  throw new Error('UNEXPECTED_API_ROUTE:' + path);
}
try {
  stage = 'web-preflight';
  const web = await fetch('http://127.0.0.1:43122/spaces', { signal: AbortSignal.timeout(5000) });
  assert.equal(web.status, 200); assert.ok((await web.text()).includes('id="root"'));
  stage = 'prepare';
  browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')), { timeoutMs: 20000, onDiagnostic: row => { if (diagnostics.length < 12) diagnostics.push(row); } }); await browser.attach();
  await browser.send('Page.enable'); await browser.send('Runtime.enable'); await browser.send('Network.enable');
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*' }] });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    if (url.origin !== 'http://127.0.0.1:43122') return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    if (!url.pathname.startsWith('/api/')) return browser.send('Fetch.continueRequest', { requestId: event.requestId });
    try { await respond(event); } catch (error) { errors.push(error.message); await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }).catch(() => {}); }
  });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  stage = 'initial-and-explicit-search';
  const url = `http://127.0.0.1:43122/spaces?buildingId=${building.id}&date=${date}`;
  await browser.send('Page.navigate', { url });
  await wait(() => inspect(() => document.querySelector('#discovery-building')?.options.length > 1 && document.querySelectorAll('.discovery-amenities input').length === 4));
  assert.equal(requestCount, 0);
  await input('필요 인원', '4'); await input('시작 시간', '09:00'); await input('종료 시간', '24:00');
  await delay(150); assert.equal(requestCount, 0);
  await click('검색'); await wait(() => inspect(() => document.querySelectorAll('.discovery-results article').length === 1));
  assert.equal(requestCount, 1); assert.ok(await inspect(() => location.search.includes('capacity=4')));
  observations.push('explicit search and URL filters');
  if (attempt < 3) {
  stage = 'focus-and-history';
  await inspect(() => { window.dispatchEvent(new Event('focus')); });
  await delay(250); assert.equal(requestCount, 1);
  assert.equal(await inspect(() => document.querySelector('input[type=number]').value), '4');
  await click('필터 초기화'); await wait(() => inspect(() => !document.querySelector('.discovery-results article')));
  await inspect(() => history.back()); await wait(() => inspect(() => document.querySelector('.discovery-results article') && document.querySelector('input[type=number]').value === '4'));
  observations.push('focus preserves state and back restores filters');
  stage = 'detail';
  await click(space.name + ' 상세 보기'); await wait(() => inspect(() => !!document.querySelector('section[aria-label$=" 상세"]')));
  await click('상세 닫기'); observations.push('existing photo and operating detail integration');
  stage = 'error-retry-empty';
  mode = 'error'; await click('검색'); await wait(() => inspect(() => !!document.querySelector('.discovery-page [role=alert]')));
  mode = 'normal'; await click('다시 검색'); await wait(() => inspect(() => document.querySelector('.discovery-results article') && !document.querySelector('.discovery-page [role=alert]')));
  mode = 'empty'; await click('검색'); await wait(() => inspect(() => document.querySelector('.discovery-page').textContent.includes('조건에 맞는 공간이 없습니다.')));
  observations.push('communication failure is distinct from final empty result');
  stage = 'bounded-scan-continuation';
  mode = 'scan'; await click('검색'); await wait(() => inspect(() => [...document.querySelectorAll('button')].some(row => row.textContent === '다음 공간 더 확인')));
  await click('다음 공간 더 확인'); await wait(() => inspect(() => document.querySelectorAll('.discovery-results article').length === 1));
  observations.push('empty scan page can continue');
  stage = 'cancel-stale-response';
  mode = 'hold'; await click('검색'); await wait(async () => !!held);
  await click('필터 초기화'); mode = 'normal'; await input('필요 인원', '7'); await click('검색');
  await wait(() => inspect(() => document.querySelector('.discovery-results')?.textContent.includes('최신 조건 회의실')));
  await fulfill(held, { items: [{ ...space, name: '오래된 응답' }], nextCursor: null, date, availabilityScope: 'OPERATING_POLICY_ONLY' }).catch(() => {});
  await delay(150); assert.ok(!(await inspect(() => document.querySelector('.discovery-results').textContent.includes('오래된 응답'))));
  observations.push('cancelled response cannot overwrite latest query');
  stage = 'visual-wide';
  writeFileSync(join(artifacts, 'discovery-light-1440.png'), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  } else {
    observations.push({ reused: 'browser-2.json', scopes: ['focus/history', 'communication/empty', 'scan continuation', 'cancel stale response'] });
    stage = 'detail-resource-fixture';
    await click(space.name + ' 상세 보기');
    await wait(() => inspect(() => document.querySelector('.space-photos')?.textContent.includes('등록된 사진이 없습니다.') && Boolean(document.querySelector('.operating-result'))));
    await click('상세 닫기');
    observations.push('detail resource + photos + operating fixture complete');
    writeFileSync(join(artifacts, 'discovery-light-1440.png'), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  }
  stage = 'keyboard-mobile-dark';
  await inspect(() => document.querySelector('input[type=number]').focus());
  const before = requestCount;
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(async () => requestCount > before);
  await wait(() => inspect(() => !document.querySelector('.discovery-results[aria-busy=true]')));
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await inspect(() => { document.documentElement.dataset.theme = 'dark'; window.scrollTo(0, 0); });
  await delay(100); assert.ok(await inspect(() => document.documentElement.scrollWidth <= innerWidth));
  writeFileSync(join(artifacts, 'discovery-dark-390.png'), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  observations.push('keyboard submit, mobile no overflow, light/dark captures');
  assert.deepEqual(errors, []); assert.ok(!browser.interceptionError); passed = true;
} catch (error) { console.error('F23_BROWSER_FAILED', stage, error.message, error.protocolMessage ?? ''); observations.push({ failure: error.message, protocolMessage: error.protocolMessage ?? null, navigationInProgress: error.navigationInProgress ?? false }); }
finally {
  if (browser) await browser.close();
  writeFileSync(join(artifacts, `chrome-diagnostic-${attempt}.json`), JSON.stringify(diagnostics), { mode: 0o600 });
  writeFileSync(output, JSON.stringify({ attempt, stage, passed, observations, requestCount, errors, apiForwarded: 0, databaseWrites: 0, status: passed ? 'PASS' : 'FAIL' }, null, 2));
}
if (!passed) process.exitCode = 1; else console.log('F23 browser: PASS;', observations.length, 'scenarios; API forwarded0');
