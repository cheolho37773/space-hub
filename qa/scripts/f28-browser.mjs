import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]);
assert.ok([1, 2, 3].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/B1');
const output = join(root, `qa/reports/B1/browser-${attempt}.json`);
assert.ok(!existsSync(output));
mkdirSync(artifacts, {
  recursive: true, mode: 0o700
});
const baseUrl = process.argv[3] || 'http://127.0.0.1:43122';

const manifest = process.argv[4] ? JSON.parse(readFileSync(process.argv[4], 'utf8')) : null;
if (manifest)
  assert.ok(manifest.ready && manifest.syntheticOnly && manifest.cleanupOwnedOnly && manifest.owned.spaceIds.includes(manifest.targets.primary.spaceId));
const fixture = ui03Preview(), building = fixture.buildings[0], floor = fixture.floors[0];
building.name = '합성 업무 건물';
floor.name = '합성 3층';
const space = {
  ...fixture.publicSpace(fixture.spaces[0]), ...(manifest ? {
    id: manifest.targets.primary.spaceId
  } : {}), name: '합성 회의실', capacity: 4,
  guide: '공간 이용 안내입니다. 사용 후 정리하고 다음 사용자를 배려해 주세요. '.repeat(20), buildingName: building.name, floorName: floor.name
};
const date = new Date(Date.now() + 86400000 + 9 * 3600000).toISOString().slice(0, 10);
let browser, stage = 'prepare', passed = false, requestCount = 0, identity = 'member';
let substep = 'prepare';
const errors = [], observations = [], diagnostics = [];

async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', {
    expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true
  });
  if (result.exceptionDetails)
    throw new Error('EVALUATION_FAILED');
  return result.result.value;
}

async function wait(fn) {
  for (let n = 0; n < 150; n++) {
    try {
      if (await fn())
        return;
    }
    catch (error) {
      if (!error.navigationInProgress)
        throw error;
    }
    await delay(50);
  }
  throw new Error('WAIT_TIMEOUT');
}

async function pointer(selector) {
  substep = 'pointer-visible:' + selector;
  await wait(() => inspect(selector => !!document.querySelector(selector)?.getClientRects().length, selector));
  substep = 'pointer-hit-target:' + selector;
  const point = await inspect(selector => {
    const node = document.querySelector(selector);
    node.scrollIntoView({
      block: 'center', inline: 'nearest'
    });
    const r = node.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return {
      x, y, hit: Boolean(hit && (hit === node || node.contains(hit))), tag: hit?.tagName ?? null
    };
  }, selector);
  assert.ok(point.hit, `POINTER_TARGET_OCCLUDED:${selector}`);
  substep = 'pointer-click:' + selector;
  await mouse(point.x, point.y);
}

async function mouse(x, y) {
  await browser.send('Input.dispatchMouseEvent', {
    type: 'mousePressed', x, y, button: 'left', clickCount: 1
  });
  await browser.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased', x, y, button: 'left', clickCount: 1
  });
}

async function key(key, shift = false) {
  const code = key === 'Escape' ? 27 : key === 'Enter' ? 13 : 9;
  await browser.send('Input.dispatchKeyEvent', {
    type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0, ...(key === 'Enter' ? {
      text: '\r', unmodifiedText: '\r'
    } : {})
  });
  await browser.send('Input.dispatchKeyEvent', {
    type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0
  });
}

async function capture(name) {
  writeFileSync(join(artifacts, name), Buffer.from((await browser.send('Page.captureScreenshot', {
    format: 'png'
  })).data, 'base64'));
}

async function fulfill(event, body, status = 200) {
  await browser.send('Fetch.fulfillRequest', {
    requestId: event.requestId, responseCode: status, responseHeaders: [{
        name: 'Content-Type', value: 'application/json'
      }, {
        name: 'Cache-Control', value: 'no-store'
      }], body: Buffer.from(JSON.stringify(body)).toString('base64')
  });
}
let postMode = 'conflict', statusMode = 'normal', postRequests = [], heldPost, sessionRequests = 0;
const extraDate = d => new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);

async function respond(event) {
  const url = new URL(event.request.url), path = url.pathname;
  if (path === '/api/reservation-participants/search') {
    const body = JSON.parse(event.request.postData);
    searchRequests.push(body);
    if (realMode)
      return forward(event, '/api/reservation-participants/search', body);
    if (body.query === 'hold') {
      heldSearch = event;
      return;
    }
    if (searchMode === 'error')
      return fulfill(event, {
        error: {
          code: 'SERVICE_NOT_READY'
        }
      }, 503);
    if (searchMode === 'rate')
      return fulfill(event, {
        error: {
          code: 'RATE_LIMITED'
        }
      }, 429);
    if (body.query === 'empty')
      return fulfill(event, {
        items: [], nextOffset: null
      });
    return fulfill(event, {
      items: body.offset ? people.slice(19, 21) : people.slice(0, 20), nextOffset: body.offset ? null : 20
    });
  }
  if (path.endsWith('/reservations')) {
    if (realMode)
      return forward(event, `/api/spaces/${manifest.targets.primary.spaceId}/reservations`, JSON.parse(event.request.postData));
    assert.equal(event.request.method, 'POST');
    const body = JSON.parse(event.request.postData), headers = event.request.headers;
    const key = Object.entries(headers).find(([name]) => name.toLowerCase() === 'idempotency-key')?.[1];
    assert.match(key, /^[0-9a-f-]{36}$/i);
    postRequests.push({
      key, body
    });
    if (postMode === 'hold') {
      heldPost = event;
      return;
    }
    if (postMode === 'lost')
      return browser.send('Fetch.failRequest', {
        requestId: event.requestId, errorReason: 'ConnectionClosed'
      });
    if (postMode === 'conflict')
      return fulfill(event, {
        error: {
          code: 'SPACE_TIME_CONFLICT'
        }
      }, 409);
    return fulfill(event, {
      reservationId: '55555555-5555-4555-8555-555555555555', spaceId: space.id, startAt: body.startAt, endAt: body.endAt, status: 'CONFIRMED', version: 1, warnings: ['ORGANIZER_TIME_OVERLAP'], replayed: postMode === 'replay'
    }, postMode === 'replay' ? 200 : 201);
  }
  if (/^\/api\/reservations\/[0-9a-f-]{36}$/i.test(path)) {
    const r = await fetch(manifest.baseUrl + path, { headers: { Origin: manifest.origin, Cookie: manifest.roles.member.cookie }, signal: AbortSignal.timeout(15000) });
    const data = await r.json();
    realObservations.push({ path: 'detail', status: r.status, access: data.access, guestKinds: (data.participants ?? []).filter(x => x.kind === 'GUEST').length });
    return fulfill(event, data, r.status);
  }
  assert.equal(event.request.method, 'GET');
  if (path.endsWith('/timetable')) {
    requestCount++;
    if (statusMode === 'error' && url.searchParams.has('floorId'))
      return fulfill(event, {
        error: {
          code: 'SERVICE_NOT_READY'
        }
      }, 503);
    const d = url.searchParams.get('date') ?? date;
    const at = clock => new Date(`${d}T${clock}:00+09:00`).toISOString();
    const end = new Date(Date.parse(d + 'T00:00:00+09:00') + 86400000).toISOString();
    const range = (a, b) => ({
      startAt: at(a), endAt: at(b)
    });
    const rows = [space, {
        ...space, id: fixture.spaces[1].id, name: '합성 상담실', type: 'CONSULTATION_ROOM'
      }, {
        ...space, id: fixture.spaces[2].id, name: '합성 교육실'
      }].map(s => ({
      space: s, operatingIntervals: [{
          startAt: at('00:00'), endAt: end
        }], busyIntervals: [{
          ...range('09:00', '09:30'),
          kind: 'RESERVED',
          ...(url.searchParams.get('detailLinks') === '1' ? { detailAccess: 'NONE' } : {})
        }], unoccupiedIntervals: [range('00:00', '09:00'), {
          startAt: at('09:30'), endAt: end
        }]
    }));
    return fulfill(event, {
      date: d, timeZone: 'Asia/Seoul', asOf: new Date(Date.now() + requestCount * 1000).toISOString(), items: rows, nextCursor: null
    });
  }
  if (path === '/api/auth/providers')
    return fulfill(event, {
      google: {
        enabled: false
      }
    });
  if (path === '/api/auth/session') {
    sessionRequests++;
    const state = structuredClone(fixture.states.member);
    state.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString();
    state.session.absoluteExpiresAt = new Date(Date.now() + 28800000).toISOString();
    if (identity === 'other') {
      state.user.id = '22222222-2222-4222-8222-222222222222';
      state.user.name = '다른 합성 회원';
      state.csrfToken = 'other-synthetic-csrf';
    }
    return fulfill(event, state);
  }
  if (path === '/api/buildings')
    return fulfill(event, {
      items: [fixture.publicBuilding(building)], nextCursor: null
    });
  if (path === '/api/amenities')
    return fulfill(event, {
      items: fixture.amenities
    });
  if (path === `/api/buildings/${building.id}/floors`)
    return fulfill(event, {
      items: [fixture.publicFloor(floor)], nextCursor: null
    });
  if (path === `/api/buildings/${building.id}/floors/${space.floorId}/spaces/${space.id}`)
    return fulfill(event, {
      space: fixture.publicSpace(space)
    });
  if (path.endsWith('/photos'))
    return fulfill(event, {
      photos: []
    });
  if (path.endsWith('/operating-policy'))
    return fulfill(event, {
      scope: 'SPACE', targetId: space.id, timeZone: 'Asia/Seoul', version: 0, mode: 'INHERIT', windows: [], floorPolicy: {
        version: 0, mode: 'INHERIT', windows: []
      }, buildingPolicy: {
        version: 1, windows: Array.from({
          length: 7
        }, (_, weekday) => ({
          weekday, start: '00:00', end: '24:00'
        }))
      }
    });
  if (path.endsWith('/closures'))
    return fulfill(event, {
      version: 0, from: url.searchParams.get('from'), to: url.searchParams.get('to'), dates: []
    });
  if (path.endsWith('/operating-availability'))
    return fulfill(event, {
      timeZone: 'Asia/Seoul', buildingVersion: 1, floorVersion: 0, policyVersion: 0, days: [{
          date: url.searchParams.get('from'), intervals: [{
              start: '00:00', end: '24:00'
            }], reason: null
        }]
    });
  throw new Error('UNEXPECTED_API_ROUTE:' + path);
}

async function button(text) {
  await wait(() => inspect(text => [...document.querySelectorAll('button')].some(node => node.textContent.trim() === text && !node.disabled), text));
  await inspect(text => [...document.querySelectorAll('button')].find(node => node.textContent.trim() === text && !node.disabled).click(), text);
}

async function ready() {
  await wait(() => inspect(date => document.querySelectorAll('.timetable-room').length === 3 && document.querySelector('.discovery-status')?.textContent.startsWith(date), date));
}

async function loaded() {
  await wait(() => inspect(() => Boolean(document.querySelector('dialog.reservation-dialog[open] section[aria-busy="false"]'))));
}

async function open(minute = '10:00', keyboard = false) {
  substep = 'reservation-open-responsive-layout';
  const mobile = await inspect(() => matchMedia('(max-width: 760px)').matches);
  let selector = `.timetable-reserve-slot[aria-label="${space.name} ${date} ${minute} 예약"]`;
  if (mobile) {
    substep = 'reservation-mobile-select-space';
    await inspect(id => {
      const field = document.querySelector('#timetable-mobile-space');
      field.value = id;
      field.dispatchEvent(new Event('change', { bubbles: true }));
    }, space.id);
    substep = 'reservation-mobile-selected-card-ready';
    await wait(() => inspect((id, name) => document.querySelector('#timetable-mobile-space')?.value === id && document.querySelector('.timetable-mobile-card > button')?.textContent === `${name} 상세 보기`, space.id, space.name));
    substep = 'reservation-mobile-find-time-button';
    const index = await inspect(minute => [...document.querySelectorAll('.timetable-mobile-reserve button')].findIndex(node => node.textContent.trim() === `${minute} 이 시간 예약`), minute);
    assert.ok(index >= 0, 'MOBILE_RESERVATION_TIME_BUTTON_MISSING');
    selector = `.timetable-mobile-reserve button:nth-of-type(${index + 1})`;
  }
  if (keyboard) {
    await inspect(selector => {
      const node = document.querySelector(selector);
      node.scrollIntoView({
        block: 'nearest'
      });
      node.focus();
    }, selector);
    await key('Enter');
  }
  else
    await pointer(selector);
  substep = 'reservation-modal-loading';
  await loaded();
  substep = 'reservation-modal-ready';
  assert.ok(await inspect(() => document.querySelector('dialog[open]').contains(document.activeElement)));
}

async function input(value) {
  await inspect(() => {
    const node = document.querySelector('dialog form input:not([type])');
    node.focus();
    node.select();
  });
  await browser.send('Input.insertText', {
    text: value
  });
  await wait(() => inspect(value => document.querySelector('dialog form input:not([type])').value === value, value));
}

async function select(label, value) {
  await inspect((label, value) => {
    const field = [...document.querySelectorAll('dialog label')].find(n => n.textContent === label);
    const node = document.getElementById(field.htmlFor);
    node.value = String(value);
    node.dispatchEvent(new Event('change', {
      bubbles: true
    }));
  }, label, value);
  await wait(() => inspect((label, value) => {
    const field = [...document.querySelectorAll('dialog label')].find(n => n.textContent === label);
    return document.getElementById(field.htmlFor).value === String(value);
  }, label, value));
}

async function discard() {
  await button('예약 닫기');
  if (await inspect(() => [...document.querySelectorAll('dialog[open] button')].some(node => node.textContent.trim() === '초안 버리고 닫기')))
    await button('초안 버리고 닫기');
  await wait(() => inspect(() => !document.querySelector('dialog[open]')));
}

async function viewport(width, height, mobile) {
  await browser.send('Emulation.setDeviceMetricsOverride', {
    width, height, deviceScaleFactor: 1, mobile
  });
}

const people = Array.from({
  length: 21
}, (_, i) => i + 1).map(n => ({
  id: `55555555-5555-4555-8555-${String(n).padStart(12, '0')}`, name: `합성 회원 ${n}`, department: n === 3 ? null : '합성 부서'
}));
let searchMode = 'normal', heldSearch, realMode = false;
const searchRequests = [], realObservations = [];

async function forward(event, path, body) {
  assert.ok(manifest?.ready && manifest.syntheticOnly && manifest.cleanupOwnedOnly);
  const headers = {
    Origin: manifest.origin, Cookie: manifest.roles.member.cookie, 'X-CSRF-Token': manifest.roles.member.csrf, 'Content-Type': 'application/json'
  };
  if (path.endsWith('/reservations'))
    headers['Idempotency-Key'] = Object.entries(event.request.headers).find(([name]) => name.toLowerCase() === 'idempotency-key')[1];
  const response = await fetch(manifest.baseUrl + path, {
    method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
  });
  const data = await response.json();
  realObservations.push({
    path: path.includes('/search') ? 'search' : 'create', status: response.status, ...(data.reservationId ? {
      reservationId: data.reservationId
    } : {})
  });
  assert.ok([200, 201].includes(response.status));
  return fulfill(event, data, response.status);
}

const picker = '.participant-picker';
const resultList = 'ul[aria-label="회원 검색 결과"]';

async function query(value) {
  stage = 'search-input:' + value;
  await inspect(() => {
    const node = document.querySelector('.participant-picker input');
    node.focus();
    node.select();
  });
  await browser.send('Input.insertText', {
    text: value
  });
  await wait(() => inspect(value => document.querySelector('.participant-picker input').value === value, value));
}

async function searchReady(count) {
  await wait(() => inspect(count => Boolean(!document.querySelector('.participant-picker')?.textContent.includes('회원 검색 중') && document.querySelectorAll('ul[aria-label="회원 검색 결과"] li').length === count), count));
}

async function scenario(name, fn) {
  stage = name;
  await fn();
  observations.push({
    stage: name, status: 'PASS'
  });
}

try {
  stage = 'web-preflight';
  assert.equal((await fetch(baseUrl + '/timetable', {
    signal: AbortSignal.timeout(5000)
  })).status, 200);
  browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')), {
    timeoutMs: 20000, onDiagnostic: row => {
      if (diagnostics.length < 5)
        diagnostics.push({
          kind: row.kind, code: row.code
        });
    }
  });
  await browser.attach();
  await browser.send('Page.enable');
  await browser.send('Runtime.enable');
  await browser.send('Network.enable');
  await browser.send('Fetch.enable', {
    patterns: [{
        urlPattern: '*'
      }]
  });
  browser.listeners.set('Fetch.requestPaused', async (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== baseUrl)
      return browser.send('Fetch.failRequest', {
        requestId: event.requestId, errorReason: 'BlockedByClient'
      });
    if (!url.pathname.startsWith('/api/'))
      return browser.send('Fetch.continueRequest', {
        requestId: event.requestId
      });
    try {
      await respond(event);
    }
    catch (error) {
      errors.push(error.message.slice(0, 120));
      await browser.send('Fetch.failRequest', {
        requestId: event.requestId, errorReason: 'BlockedByClient'
      }).catch(() => {
      });
    }
  });
  await viewport(1440, 1000, false);
  await browser.send('Page.navigate', {
    url: `${baseUrl}/timetable?buildingId=${building.id}&date=${date}&capacity=4&search=1`
  });
  stage = 'timetable-ready';
  await ready();
  let createdId = process.argv[5];
  if (createdId) {
    observations.push({ stage: 'search-empty-then-guest-input-duplicate-warning-badges-create-real-api', status: 'REUSED_PASS', evidence: 'browser-1.json' });
    await open('10:00', true);
    await discard();
  } else await scenario('search-empty-then-guest-input-duplicate-warning-badges-create-real-api', async () => {
    await open('10:00', true);
    await query('empty');
    await searchReady(0);
    assert.ok(await inspect(() => document.querySelector('.participant-picker').textContent.includes('검색 결과가 없습니다')));
    await button('찾는 사람이 없나요? 직접 입력');
    await wait(() => inspect(() => Boolean(document.querySelector('[role="group"] input'))));
    const typeInto = async (selector, value) => {
      await inspect(selector => { const n = document.querySelector(selector); n.focus(); n.select(); }, selector);
      await browser.send('Input.insertText', { text: value });
    };
    const nameSel = '.participant-guest input[id$="-guest-name"]', affSel = '.participant-guest input[id$="-guest-affiliation"]';
    await typeInto(nameSel, '  QA 직접참석자  ');
    await typeInto(affSel, 'QA 협력사');
    await button('직접 입력 추가');
    await wait(() => inspect(() => document.querySelectorAll('ul[aria-label="선택한 참석자"] li').length === 2));
    // same name again -> duplicate warning, not added until confirmed
    await typeInto(nameSel, 'QA 직접참석자');
    await button('직접 입력 추가');
    await wait(() => inspect(() => [...document.querySelectorAll('.participant-guest__confirm')].length === 1));
    assert.ok(await inspect(() => document.querySelectorAll('ul[aria-label="선택한 참석자"] li').length === 2));
    await capture('guest-duplicate-warning-light-1440.png');
    await button('그래도 추가');
    await wait(() => inspect(() => document.querySelectorAll('ul[aria-label="선택한 참석자"] li').length === 3));
    const chips = await inspect(() => [...document.querySelectorAll('ul[aria-label="선택한 참석자"] li')].map(li => li.textContent));
    assert.equal(chips.filter(t => t.includes('직접 입력')).length, 2);
    assert.ok(chips.some(t => t.includes('QA 직접참석자') && t.includes('QA 협력사')));
    assert.equal(await inspect(() => document.querySelectorAll('.participant-badge--guest').length), 2);
    await capture('guest-chips-light-1440.png');
    await input('B1 synthetic UI guests');
    realMode = true;
    await button('예약하기');
    await wait(() => Boolean(realObservations.some(r => r.path === 'create' && r.status === 201)));
    createdId = realObservations.find(r => r.path === 'create' && r.status === 201).reservationId;
    await wait(() => inspect(() => !document.querySelector('dialog[open]')));
  });
  await scenario('detail-shows-guests-with-badge-and-no-storage-leak', async () => {
    assert.ok(createdId);
    await browser.send('Page.navigate', { url: `${baseUrl}/reservations/${createdId}` });
    await wait(() => inspect(() => (document.body?.textContent ?? '').includes('QA 직접참석자')));
    const text = await inspect(() => document.querySelector('main')?.textContent ?? document.body.textContent);
    assert.ok(text.includes('QA 직접참석자 (QA 협력사) · 직접 입력'));
    assert.ok((text.match(/QA 직접참석자/g) ?? []).length >= 2);
    await capture('guest-detail-light-1440.png');
    const storage = await inspect(() => JSON.stringify([localStorage, sessionStorage, location.href]));
    assert.ok(!storage.includes('QA 직접참석자'));
  });
  const createReq = realObservations.length;
  assert.ok(createReq >= 2);
  assert.equal(errors.length, 0);
  assert.equal(browser.interceptionError, false);
  passed = true;
}
catch (error) {
  console.error('B1_BROWSER_FAILED', stage, error.name, String(error.message).slice(0, 180));
  if (browser) {
    try {
      diagnostics.push(await inspect(() => ({
        kind: 'owned-page-state',
        path: location.pathname,
        rooms: document.querySelectorAll('.timetable-room').length,
        dialogOpen: Boolean(document.querySelector('dialog[open]')),
        pickerPresent: Boolean(document.querySelector('.participant-picker')),
        discoveryStatus: document.querySelector('.discovery-status')?.textContent.slice(0, 100),
        alerts: [...document.querySelectorAll('[role="alert"]')].map(node => node.textContent.slice(0, 160))
      })));
      await capture(`failure-${attempt}.png`);
    } catch (diagnosticError) {
      diagnostics.push({ kind: 'failure-capture-unavailable', error: diagnosticError.name });
    }
  }
}
finally {
  if (browser)
    await browser.close();
  writeFileSync(output, JSON.stringify({
    attempt, passed, stage, substep, autoRetries: 0, syntheticOnly: true, observations, realObservations, errors, diagnostics, searchRequests: searchRequests.length, cleanup: 'owned Chrome closed/profile removed by CDP helper'
  }, null, 2));
}
assert.ok(passed, 'B1_BROWSER_NOT_PASSED');
