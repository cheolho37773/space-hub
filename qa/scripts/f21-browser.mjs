import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';

// Independent DOM extension of the developer UI-state scope; no automatic retries.
const attempt = Number(process.argv[2]);
assert.ok([2, 3, 6].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/F21');
const reports = join(root, 'qa/reports/F21');
let freeze;
let image;
const imagePath = join(artifacts, 'synthetic-room.webp');
const invalidPath = join(artifacts, 'invalid.txt');
const fixture = ui03Preview();
fixture.buildings[0].name = '합성 사진 안내 건물';
fixture.buildings[0].locationGuide = '합성 위치 안내';
fixture.floors[0].name = '합성 1층';
fixture.spaces = fixture.spaces.slice(0, 2);
fixture.spaces.forEach((space, i) => Object.assign(space, {
  name: i ? '다음 합성 공간' : '합성 회의실', status: 'ACTIVE', guide: '합성 공간 이용 안내', capacity: 8
}));
const observations = [];
const captures = [];
const writes = [];
const startedAt = new Date().toISOString();
const diagnostics = { requests: {}, responses: {}, errorCodes: {}, photoReady: [], photoLists: [],
  pageFetch: {}, nativeExceptions: {}, loadingFailures: 0, fixtureFailures: {} };
let browser;
let stage = 'prepare';
let identity = 'admin';
let mode = 'normal';
let errorWrite = null;
let holdNext = false;
let held = null;
let blocked = 0;
let fixtureFault = false;
let cancelled = 0;
let photos = [];
const ids = Array.from({ length: 5 }, (_, i) => `11111111-1111-4111-8111-11111111111${i + 1}`);
const check = value => assert.equal(Boolean(value), true);
function increment(counters, key) {
  counters[key] = (counters[key] ?? 0) + 1;
}
function requestKind(path, method = 'GET') {
  if (/\/photos\/[^/]+\/content$/.test(path)) return 'photo-content';
  if (path.endsWith('/photos/order')) return 'photo-order';
  if (/\/photos\/[^/]+$/.test(path)) return 'photo-delete';
  if (path.endsWith('/photos')) return method === 'GET' ? 'photo-list' : 'photo-upload';
  if (/\/spaces\/[^/]+$/.test(path)) return 'space-detail';
  if (path.endsWith('/spaces')) return 'space-list';
  if (path.endsWith('/deletion-preview')) return 'deletion-preview';
  if (path.startsWith('/api/auth/')) return 'auth';
  return path.startsWith('/api/') ? 'other-api' : 'web-resource';
}
function exceptionKind(error) {
  if (error?.name === 'AssertionError') return 'BOOLEAN_ASSERTION';
  if (error?.message === 'SAFE_WAIT_TIMEOUT') return 'WAIT_TIMEOUT';
  if (error?.message === 'SAFE_EVALUATION') return 'BROWSER_EVALUATION';
  if (error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_MODULE_NOT_FOUND') return 'MODULE_NOT_FOUND';
  if (error?.code === 'ENOENT') return 'MISSING_PREPARATION_FILE';
  return ['TypeError', 'AbortError', 'SyntaxError'].includes(error?.name) ? error.name : 'CDP_OR_ENVIRONMENT';
}
async function samplePageDiagnostics() {
  if (!browser) return;
  try {
    const value = await inspect(() => window.__f21?.fetchDiagnostics ?? {});
    for (const [key, count] of Object.entries(value)) {
      if (/^(photo-(list|content|order|delete|upload)|space-(detail|list)|deletion-preview|auth|other-api|web-resource):(called|resolved|http-[1-5][0-9]{2}|TypeError|AbortError|OtherError|illegal-invocation)$/.test(key)
        && Number.isSafeInteger(count) && count >= 0) diagnostics.pageFetch[key] = Math.max(diagnostics.pageFetch[key] ?? 0, count);
    }
  } catch (error) { increment(diagnostics.nativeExceptions, exceptionKind(error)); }
}
function reset(count = 2) {
  photos = ids.slice(0, count).map(id => ({ id }));
  mode = 'normal';
  errorWrite = null;
}
function photoRows(prefix) {
  return photos.map((photo, position) => ({ id: photo.id, position, width: 640, height: 360,
    byteSize: image.length, contentUrl: `${prefix}/photos/${photo.id}/content` }));
}
async function inspect(fn, ...args) {
  const value = await browser.send('Runtime.evaluate', {
    expression: `(${fn.toString()})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
  });
  if (value.exceptionDetails) throw new Error('SAFE_EVALUATION');
  return value.result.value;
}
async function wait(fn) {
  for (let i = 0; i < 150; i++) {
    try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
    await delay(40);
  }
  throw new Error('SAFE_WAIT_TIMEOUT');
}
async function pointer(selector, label = null) {
  stage = `pointer-ready:${label ?? selector}`;
  await wait(() => inspect((query, text) => [...document.querySelectorAll(query)].filter(node =>
    (text === null || node.textContent.trim() === text) && !node.disabled && node.getClientRects().length).length === 1,
  selector, label));
  const point = await inspect((query, text) => {
    const node = [...document.querySelectorAll(query)].find(node => text === null || node.textContent.trim() === text);
    node.scrollIntoView({ block: 'center' });
    const rect = node.getBoundingClientRect();
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }, selector, label);
  stage = `pointer-click:${label ?? selector}`;
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', buttons: 1, clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', buttons: 0, clickCount: 1 });
}
const button = text => pointer('button', text);
async function photoReady(count = photos.length, allowImageError = false) {
  stage = 'photo-ready';
  const record = { expectedCount: count, allowImageError, samples: 0, first: null, last: null, ready: false };
  diagnostics.photoReady.push(record);
  await wait(async () => {
    const snapshot = await inspect((count, allowImageError) => {
      const section = document.querySelector('.space-photos');
      const preview = section?.querySelector('.space-photo-preview img');
      const busy = section?.textContent.includes('사진을 확인하고 있습니다') ?? false;
      const listCount = section?.querySelectorAll('.space-photo-thumbnails li').length ?? 0;
      const imageReady = !!preview && preview.naturalWidth > 0;
      return { section: !!section, detail: !!document.querySelector('.space-detail-card'),
        selected: !!document.querySelector('.space-accordion-trigger[aria-expanded=true]'), busy,
        listCount, countMatches: listCount === count, imagePresent: !!preview,
        imageComplete: preview?.complete ?? false, naturalWidth: preview?.naturalWidth ?? 0, imageReady,
        ready: !!section && !busy && listCount === count && (!count || allowImageError || imageReady) };
    }, count, allowImageError);
    record.samples++;
    record.first ??= snapshot;
    record.last = snapshot;
    record.ready = snapshot.ready;
    await samplePageDiagnostics();
    return snapshot.ready;
  });
}
async function enter(as = 'admin') {
  identity = as;
  stage = 'navigate-' + as;
  const path = as === 'admin' ? '/admin/buildings' : '/buildings';
  await browser.send('Page.navigate', { url: 'http://127.0.0.1:5175' + path });
  await wait(() => inspect(path => location.pathname === path && document.querySelector('.building-list-row')?.disabled === false, path));
  await pointer('.building-list-row');
  await wait(() => inspect(() => !!document.querySelector('.building-detail-heading')));
  await pointer('[role=tab]', '공간');
  await wait(() => inspect(() => {
    const node = document.querySelector('[name=spaceFloorId]');
    return node && !node.disabled && node.options.length === 2;
  }));
  await inspect(id => {
    const node = document.querySelector('[name=spaceFloorId]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, id);
    node.dispatchEvent(new Event('change', { bubbles: true }));
  }, fixture.floors[0].id);
  await wait(() => inspect(() => document.querySelectorAll('.space-accordion-trigger').length === 2));
  await pointer('.space-accordion-item:first-child > .space-accordion-trigger');
  await photoReady();
}
async function manage() { await button('사진 관리 펼치기'); }
async function selectFile(path = imagePath) {
  stage = 'native-file-input-set';
  const doc = await browser.send('DOM.getDocument');
  const { nodeId } = await browser.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '.space-photos input[type=file]' });
  check(nodeId > 0);
  await browser.send('DOM.setFileInputFiles', { nodeId, files: [path] });
}
async function reload() {
  await button('사진·공간 다시 확인');
  await photoReady();
}
async function fulfill(event, value, status = 200, mime = 'application/json') {
  const kind = requestKind(new URL(event.request.url).pathname, event.request.method);
  increment(diagnostics.responses, `${kind}:${status}`);
  const code = value?.error?.code;
  if (['SPACE_VERSION_CONFLICT', 'PHOTO_PROCESSING_BUSY', 'PHOTO_STORAGE_UNAVAILABLE'].includes(code)) increment(diagnostics.errorCodes, code);
  await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status,
    responseHeaders: [{ name: 'Content-Type', value: mime }, { name: 'Cache-Control', value: 'no-store' }],
    body: (Buffer.isBuffer(value) ? value : Buffer.from(JSON.stringify(value))).toString('base64') });
}
async function respond(event) {
  const request = event.request;
  const path = new URL(request.url).pathname;
  if (path === '/api/auth/providers') return fulfill(event, { google: { enabled: true } });
  if (path === '/api/auth/session') return fulfill(event, fixture.states[identity]);
  if (path === '/api/amenities') return fulfill(event, { items: fixture.amenities });
  const admin = path.startsWith('/api/admin/');
  const prefix = admin ? '/api/admin/buildings' : '/api/buildings';
  const building = fixture.buildings[0];
  const floor = fixture.floors[0];
  const parent = `${prefix}/${building.id}`;
  const floorPath = `${parent}/floors/${floor.id}`;
  const space = fixture.spaces.find(row => path.startsWith(`${floorPath}/spaces/${row.id}`));
  const spacePath = space ? `${floorPath}/spaces/${space.id}` : null;
  if (request.method !== 'GET') {
    check(space && path.includes('/photos'));
    writes.push({ method: request.method, suffix: path.endsWith('/order') ? 'order' : request.method === 'POST' ? 'upload' : 'delete' });
    if (errorWrite === 'lost') return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'ConnectionClosed' });
    if (errorWrite) return fulfill(event, { error: { code: errorWrite, message: '합성 실패' }, requestId: 'synthetic' }, errorWrite === 'SPACE_VERSION_CONFLICT' ? 409 : 503);
    check(Object.keys(request.headers).some(key => key.toLowerCase() === 'x-csrf-token'));
    if (request.method === 'POST') {
      check(Object.entries(request.headers).some(([key, val]) => key.toLowerCase() === 'content-type' && val.startsWith('multipart/form-data; boundary=')));
      photos.push({ id: ids[photos.length] });
    } else if (request.method === 'PUT') {
      const body = JSON.parse(request.postData);
      check(body.expectedVersion === space.version);
      photos = body.photoIds.map(id => ({ id }));
    } else {
      const body = JSON.parse(request.postData);
      check(body.expectedVersion === space.version);
      photos = photos.filter(photo => !path.endsWith('/' + photo.id));
    }
    space.version++;
    return fulfill(event, request.method === 'POST' ? { photo: photoRows(spacePath).at(-1), spaceVersion: space.version }
      : request.method === 'PUT' ? { photos: photoRows(spacePath), spaceVersion: space.version } : { spaceVersion: space.version }, request.method === 'POST' ? 201 : 200);
  }
  if (space && path === `${spacePath}/photos`) {
    if (holdNext) { holdNext = false; held = event; return; }
    if (mode === 'list-error') return fulfill(event, { error: { code: 'PHOTO_STORAGE_UNAVAILABLE', message: '합성 실패' }, requestId: 'synthetic' }, 503);
    const rows = photoRows(spacePath);
    if (mode === 'unsafe-url' && rows.length) rows[0].contentUrl = 'https://example.invalid/secret.webp';
    diagnostics.photoLists.push({ count: rows.length, admin, spaceMatches: fixture.spaces.includes(space),
      versionPositive: Number.isSafeInteger(space.version) && space.version > 0,
      contentPathsMatch: rows.every(row => row.contentUrl === `${spacePath}/photos/${row.id}/content`) });
    return fulfill(event, { photos: rows, ...(admin ? { spaceVersion: space.version } : {}) });
  }
  if (space && path.endsWith('/content')) {
    if (mode === 'content-error') return fulfill(event, { error: { code: 'PHOTO_STORAGE_UNAVAILABLE', message: '합성 실패' }, requestId: 'synthetic' }, 503);
    return fulfill(event, image, 200, 'image/webp');
  }
  if (space && path.endsWith('/deletion-preview')) return fulfill(event, {
    target: { kind: 'SPACE', id: space.id, name: space.name, version: space.version },
    impact: { buildings: 0, floors: 0, spaces: 1, spaceAmenityLinks: 4, reservations: 0, spaceBlocks: 0, spacePhotos: photos.length,
      reservationParticipants: 0, spaceOccupancies: 0, reservationChanges: 0, outboxEvents: 0,
      operatingPolicies: 0, operatingWindows: 0, operatingClosures: 0, operatingPolicyEvents: 0,
      buildingEvents: 0, floorEvents: 0, spaceEvents: 1, hasRelatedData: true },
    confirmationToken: 'synthetic-only', expiresAt: new Date(Date.now() + 60000).toISOString()
  });
  if (path === prefix) return fulfill(event, { items: [admin ? building : fixture.publicBuilding(building)], nextCursor: null });
  if (path === parent) return fulfill(event, { building: admin ? building : fixture.publicBuilding(building), ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) });
  if (path === parent + '/floors') return fulfill(event, { items: [admin ? floor : fixture.publicFloor(floor)], nextCursor: null });
  if (path === floorPath) return fulfill(event, { floor: admin ? floor : fixture.publicFloor(floor) });
  if (path === floorPath + '/spaces') return fulfill(event, { items: fixture.spaces.map(row => admin ? row : fixture.publicSpace(row)), nextCursor: null });
  check(space && path === spacePath);
  return fulfill(event, { space: admin ? space : fixture.publicSpace(space) });
}
async function capture(name, width, dark) {
  stage = 'capture-prepare-' + name;
  await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1100, deviceScaleFactor: 1, mobile: false });
  if (await inspect(() => document.documentElement.dataset.theme) !== (dark ? 'dark' : 'light')) await pointer('.theme-switch');
  await inspect(async () => {
    await document.fonts.ready;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let text;
    while ((text = walker.nextNode())) {
      if (text.textContent.includes('@')) text.parentElement.style.visibility = 'hidden';
    }
    document.querySelector('.space-photos').scrollIntoView({ block: 'start' });
  });
  const geometry = await inspect(() => {
    const section = document.querySelector('.space-photos');
    const controls = [...section.querySelectorAll('button,input[type=file]')].filter(node => node.getClientRects().length);
    return { noOverflow: document.documentElement.scrollWidth <= innerWidth,
      minHeight: Math.min(...controls.map(node => node.getBoundingClientRect().height)),
      privateDomAbsent: !document.querySelector('.mfa-secret,.mfa-qr,.recovery-code-list,.temporary-password'),
      imageDecoded: section.querySelector('figure img')?.naturalWidth === 640 };
  });
  observations.push({ visual: name, geometry });
  check(geometry.noOverflow && geometry.minHeight >= 44 && geometry.privateDomAbsent && geometry.imageDecoded);
  const shot = await browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
  captures.push(`qa/artifacts/F21/${name}.png`);
}
try {
  stage = 'prepare-fingerprint';
  mkdirSync(artifacts, { recursive: true, mode: 0o700 });
  mkdirSync(reports, { recursive: true });
  freeze = JSON.parse(readFileSync(join(root, 'frontend/.cache/F21/source-freeze.json')));
  check(Object.entries(freeze.files).every(([path, hash]) =>
    createHash('sha256').update(readFileSync(join(root, 'frontend', path))).digest('hex') === hash));
  stage = 'prepare-sharp';
  const sharp = createRequire(join(root, 'backend/package.json'))('sharp');
  image = await sharp(Buffer.from('<svg width="640" height="360"><rect width="640" height="360" fill="#acd4d8"/><rect x="100" y="160" width="440" height="100" rx="24" fill="#526879"/><rect x="160" y="70" width="320" height="70" fill="#eef8ea"/><circle cx="60" cy="110" r="30" fill="#d9aa71"/></svg>')).webp().toBuffer();
  writeFileSync(imagePath, image, { mode: 0o600 });
  writeFileSync(invalidPath, 'synthetic invalid image', { mode: 0o600 });
  stage = 'prepare-browser';
  reset();
  browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')));
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Network.enable');
  browser.listeners.set('Network.loadingFailed', event => {
    diagnostics.loadingFailures++;
    if (event.canceled) cancelled++;
  });
  browser.listeners.set('Runtime.exceptionThrown', event => {
    const name = event.exceptionDetails?.exception?.className;
    increment(diagnostics.nativeExceptions, ['TypeError', 'Error', 'DOMException'].includes(name) ? name : 'OtherError');
  });
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__f21={created:[],revoked:[],fetchDiagnostics:{}};
    const c=URL.createObjectURL,r=URL.revokeObjectURL;
    URL.createObjectURL=function(v){const u=c.call(URL,v);window.__f21.created.push(u);return u};
    URL.revokeObjectURL=function(u){window.__f21.revoked.push(u);return r.call(URL,u)};
    const nativeFetch=window.fetch,kindOf=${requestKind.toString()};
    window.fetch=function(input,init){
      'use strict';
      let kind='other-api';
      try{kind=kindOf(new URL(typeof input==='string'?input:input.url,location.href).pathname,init?.method??'GET')}catch{}
      const add=suffix=>{const key=kind+':'+suffix;window.__f21.fetchDiagnostics[key]=(window.__f21.fetchDiagnostics[key]??0)+1};
      const failed=error=>{add(['TypeError','AbortError'].includes(error?.name)?error.name:'OtherError');if(/illegal invocation/i.test(error?.message??''))add('illegal-invocation');throw error};
      add('called');
      try{return Reflect.apply(nativeFetch,this,[input,init]).then(response=>{add('resolved');add('http-'+response.status);return response},failed)}catch(error){return failed(error)}
    };
  ` });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    increment(diagnostics.requests, requestKind(url.pathname, event.request.method));
    if (url.origin !== 'http://127.0.0.1:5175' || !url.pathname.startsWith('/api/') && !['GET', 'HEAD'].includes(event.request.method)) {
      // Locally created blob URLs are handled inside the browser, never forwarded.
      blocked++;
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    } else if (!url.pathname.startsWith('/api/')) await browser.send('Fetch.continueRequest', { requestId: event.requestId });
    else try { await respond(event); } catch (error) {
      fixtureFault = true;
      increment(diagnostics.fixtureFailures, exceptionKind(error));
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
    }
  });
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await enter();
  await manage();
  stage = 'select-without-write';
  const before = writes.length;
  await selectFile();
  await wait(() => inspect(() => document.querySelector('.space-photo-local img')?.naturalWidth === 640));
  check(writes.length === before);
  const local = await inspect(() => document.querySelector('.space-photo-local img').src);
  await button('파일 선택 취소');
  check(await inspect(url => !document.querySelector('.space-photo-local') && window.__f21.revoked.includes(url), local));
  await selectFile(invalidPath);
  await wait(() => inspect(() => document.querySelector('.space-photos').textContent.includes('JPEG·PNG·WebP 파일을 선택')));
  check(writes.length === before);
  await selectFile();
  await wait(() => inspect(() => !!document.querySelector('.space-photo-local img')));
  await button('선택한 사진 업로드');
  await photoReady(3);
  check(writes.length === before + 1);
  await pointer('button[aria-label="1번 사진 아래로"]');
  check(writes.length === before + 1);
  await button('사진 순서 변경 취소');
  await pointer('button[aria-label="1번 사진 아래로"]');
  await button('사진 순서 저장');
  await photoReady(3);
  check(writes.length === before + 2);
  await pointer('button[aria-label="1번 사진 삭제 준비"]');
  check(writes.length === before + 2);
  await button('사진 삭제 취소');
  await pointer('button[aria-label="1번 사진 삭제 준비"]');
  await button('사진 삭제 확정');
  await photoReady(2);
  check(writes.length === before + 3);
  observations.push({ explicitSelectCancelUploadOrderDelete: true, selectedOnlyWrites: 0, nativeFileInput: 'CDP DOM.setFileInputFiles; OS picker not opened' });
  for (const code of ['SPACE_VERSION_CONFLICT', 'PHOTO_PROCESSING_BUSY', 'lost']) {
    errorWrite = code;
    await selectFile();
    await wait(() => inspect(() => !!document.querySelector('.space-photo-local')));
    const beforeFailure = writes.length;
    await button('선택한 사진 업로드');
    await wait(() => inspect(() => document.querySelector('.space-photos').textContent.includes('자동으로 다시 제출하지 않습니다')));
    await delay(200);
    check(writes.length === beforeFailure + 1);
    check(await inspect(() => document.querySelector('.space-photos input[type=file]').disabled && !document.querySelector('.space-photo-local')));
    errorWrite = null;
    await reload();
    observations.push({ failure: code, automaticWrites: 0, explicitReload: true });
  }
  reset(5);
  await reload();
  check(await inspect(() => document.querySelector('.space-photos input[type=file]').disabled && document.querySelector('.space-photos').textContent.includes('사진이 5장')));
  reset(0);
  await reload();
  check(await inspect(() => document.querySelector('.space-photos').textContent.includes('등록된 사진이 없습니다')));
  reset();
  mode = 'list-error';
  await button('사진·공간 다시 확인');
  await wait(() => inspect(() => document.querySelector('.space-photos').textContent.includes('사진을 조회하지 못했습니다')));
  mode = 'unsafe-url';
  await button('사진·공간 다시 확인');
  await wait(() => inspect(() => document.querySelector('.space-photos').textContent.includes('사진을 조회하지 못했습니다')));
  check(blocked === 0);
  mode = 'content-error';
  await button('사진·공간 다시 확인');
  await photoReady(2, true);
  check(await inspect(() => document.querySelector('.space-photos').textContent.includes('이 사진을 불러오지 못했습니다') && !document.querySelector('.space-photos').textContent.includes('등록된 사진이 없습니다')));
  mode = 'normal';
  await reload();
  observations.push({ max5EmptyListFailureUnsafeUrlContentFailure: true });
  await selectFile();
  await wait(() => inspect(() => !!document.querySelector('.space-photo-local img')));
  await pointer('button[aria-label="1번 사진 삭제 준비"]');
  const oldUrls = await inspect(() => [...window.__f21.created]);
  holdNext = true;
  await button('사진·공간 다시 확인');
  await wait(async () => !!held);
  await pointer('.space-accordion-item:nth-child(2) > .space-accordion-trigger');
  await photoReady();
  check(await inspect(urls => urls.every(url => window.__f21.revoked.includes(url)) && !document.querySelector('.space-photo-local,.space-photo-confirm'), oldUrls));
  stage = 'late-held-response-after-space-switch';
  try { await fulfill(held, { photos: photoRows(`/api/admin/buildings/${fixture.buildings[0].id}/floors/${fixture.floors[0].id}/spaces/${fixture.spaces[0].id}`), spaceVersion: fixture.spaces[0].version }); } catch { /* A cancelled interception may no longer exist. DOM and cancellation are checked separately. */ }
  held = null;
  check(await inspect(() => document.querySelectorAll('.space-accordion-trigger')[1].getAttribute('aria-expanded') === 'true' && !document.querySelector('.space-photo-local,.space-photo-confirm')));
  check(cancelled > 0);
  observations.push({ spaceSwitchRevokeDiscard: true, requestCancellationObserved: true, lateResponseNotRendered: true });
  const parentUrls = await inspect(() => [...window.__f21.created]);
  await inspect(() => {
    const node = document.querySelector('[name=spaceFloorId]');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, '');
    node.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(() => inspect(() => !document.querySelector('.space-photos')));
  check(await inspect(urls => urls.every(url => window.__f21.revoked.includes(url)), parentUrls));
  observations.push({ parentSelectionDiscardAndRevoke: true });
  await enter();
  await manage();
  await selectFile();
  await wait(() => inspect(() => !!document.querySelector('.space-photo-local')));
  await pointer('button[aria-label="1번 사진 삭제 준비"]');
  const accountUrls = await inspect(() => [...window.__f21.created]);
  identity = 'member';
  stage = 'actor-broadcast-refresh';
  await inspect(() => { const channel = new BroadcastChannel('space-hub-auth'); channel.postMessage('changed'); channel.close(); });
  await wait(() => inspect(() => !document.querySelector('.space-photo-local,.space-photo-confirm') && !document.querySelector('.space-photo-management')));
  check(await inspect(urls => urls.every(url => window.__f21.revoked.includes(url)), accountUrls));
  observations.push({ actorChangeRevokeDiscard: true });
  await enter();
  await manage();
  await button('공간 삭제');
  await wait(() => inspect(() => document.querySelector('dialog[open] .deletion-impact dd') !== null));
  check(await inspect(count => {
    const rows = [...document.querySelectorAll('dialog .deletion-impact > div')];
    return rows.length === 8 && rows.find(row => row.querySelector('dt').textContent === '공간 사진')?.querySelector('dd').textContent === `${count}건`
      && document.querySelector('dialog').textContent.includes('물리 파일 정리는 지연');
  }, photos.length));
  await pointer('dialog button', '취소');
  observations.push({ deletionImpact9AndPhotoCountAndCleanupDelay: true });
  // Native keyboard focus activation, with actual focus state recorded.
  const focus = await inspect(() => {
    const node = [...document.querySelectorAll('.space-photos button')].find(node => node.textContent === '사진 관리 접기');
    node.scrollIntoView({ block: 'center' }); node.focus();
    return { focused: document.activeElement === node, documentFocused: document.hasFocus(), enabled: !node.disabled };
  });
  check(Object.values(focus).every(Boolean));
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await wait(() => inspect(() => !document.querySelector('.space-photo-management')));
  await manage();
  observations.push({ nativeFocusEnter: focus });
  await capture('admin-1440-light', 1440, false);
  await capture('admin-360-dark', 360, true);
  await enter('member');
  check(await inspect(() => !document.querySelector('.space-photo-management') && ![...document.querySelectorAll('.space-photos button')].some(node => node.textContent.includes('사진 관리'))));
  await capture('member-1440-dark', 1440, true);
  await capture('member-360-light', 360, false);
  check(captures.length === 4 && !fixtureFault && !browser.interceptionError && blocked === 0);
} catch (failure) {
  process.exitCode = 1;
  observations.push({ failureStage: stage, classification: exceptionKind(failure) });
} finally {
  await samplePageDiagnostics();
  if (browser) {
    try { await browser.close(); }
    catch (error) {
      process.exitCode = 1;
      observations.push({ failureStage: 'browser-cleanup', classification: exceptionKind(error) });
    }
  }
  const result = { feature: 'F21', attempt, scope: 'UI-file-state-permission-transition', visualAttempt: captures.length ? 1 : 0,
    startedAt, finishedAt: new Date().toISOString(), result: process.exitCode ? 'FAIL' : 'PASS', retries: 0,
    observations, captures, writes, diagnostics, sourceFingerprint: freeze?.files ?? null,
    blockedExternalRequests: blocked, fixtureFault, cancellationEvents: cancelled,
    realApiWrites: 0, realDatabase: false, nativeOsPickerVerified: false };
  const text = JSON.stringify(result, null, 2) + '\n';
  check(fixture.privateValues.every(value => !text.includes(value)));
  writeFileSync(join(reports, `browser-${attempt}.json`), text);
  console.log(text);
}
