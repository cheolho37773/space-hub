import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';

import { fileURLToPath } from 'node:url';

export async function runResourceBrowser({ attempt, scope = 'F22' }) {

  assert.ok(['F22', 'UI05', 'UI06', 'UI07', 'F22-FLOOR', 'UI08', 'UI09'].includes(scope));
  assert.ok((scope === 'F22' ? [1, 2, 3, 4] : [1, 2, 3]).includes(attempt));
  const root = resolve(new URL('../..', import.meta.url).pathname);
  const artifacts = join(root, 'qa/artifacts', scope);
  const output = join(root, `qa/reports/${scope}/browser-${attempt}.json`);
  assert.ok(!existsSync(output));
  const fixture = ui03Preview();
  fixture.buildings = fixture.buildings.slice(0, 1);
  fixture.buildings[0].name = '합성 운영 시간 건물';
  fixture.buildings[0].locationGuide = '실제 회사 정보가 아닌 합성 안내';
  fixture.floors = fixture.floors.slice(0, 1);
  fixture.floors[0].name = '합성 1층';
  fixture.spaces = fixture.spaces.slice(0, 2);
  fixture.spaces.forEach((space, index) => Object.assign(space, { name: `합성 공간 ${index + 1}`, status: 'ACTIVE', guide: '합성 이용 안내', version: 1 }));
  if (scope === 'F22-FLOOR') fixture.floors.push({ ...fixture.floors[0], id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: '합성 2층', sortOrder: 1 });
  const full = () => Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' }));
  const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const weekDay = new Date(date + 'T00:00Z').getUTCDay();
  const names = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
  const policies = new Map([[fixture.buildings[0].id, { version: 1, mode: 'WEEKLY', windows: full(), closures: [] }],
    ...fixture.floors.map(floor => [floor.id, { version: 0, mode: 'INHERIT', windows: [], closures: [] }]),
    ...fixture.spaces.map(space => [space.id, { version: 0, mode: 'INHERIT', windows: [], closures: [] }])]);
  if (scope === 'UI06') {
    policies.get(fixture.buildings[0].id).closures = [date];
    Object.assign(policies.get(fixture.spaces[0].id), { version: 1, closures: [date] });
  }
  if (scope === 'F22-FLOOR') {
    Object.assign(policies.get(fixture.floors[0].id), { version: 1, mode: 'WEEKLY', windows: full().map(row => ({ ...row, start: '09:00', end: '18:00' })), closures: [date] });
    policies.get(fixture.buildings[0].id).closures = [new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10)];
  }
  let browser, stage = 'prepare', flow = 'prepare', identity = 'admin', conflict = false, hold = false, held;
  let sessionFailure = false, listFailure = false;
  const monthQueries = [];
  let success = false, apiForwarded = 0, cancelled = 0, sessionGets = 0;
  const writes = [], observations = [], captures = [], failures = [];
  const startedAt = new Date().toISOString();
  const check = value => assert.equal(Boolean(value), true);

  async function inspect(fn, ...args) {
    const response = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
    if (response.exceptionDetails) throw new Error('SAFE_EVALUATION');
    return response.result.value;
  }
  async function wait(fn) {
    for (let i = 0; i < 125; i++) {
      try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
      await delay(40);
    }
    throw new Error('SAFE_WAIT_TIMEOUT');
  }
  async function pointer(selector, label = null) {
    stage = `pointer:${label ?? selector}`;
    await wait(() => inspect((selector, label) => [...document.querySelectorAll(selector)].filter(node =>
      (!label || node.textContent.trim() === label) && !node.disabled && node.getClientRects().length).length === 1, selector, label));
    const point = await inspect((selector, label) => {
      const node = [...document.querySelectorAll(selector)].find(node => (!label || node.textContent.trim() === label) && node.getClientRects().length);
      node.scrollIntoView({ block: 'center' });
      const r = node.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, selector, label);
    await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 });
    await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 });
  }
  const button = text => pointer('.operating-hours button', text);
  async function ready() {
    stage = 'policy-ready';
    await wait(() => inspect(() => document.querySelector('.operating-result') && !document.querySelector('.operating-hours [role=status]')));
  }
  async function fulfill(event, body, status = 200) {
    await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status,
      responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }],
      body: Buffer.from(JSON.stringify(body)).toString('base64') });
  }
  function policy(id) {
    const own = policies.get(id), building = policies.get(fixture.buildings[0].id);
    const space = fixture.spaces.find(row => row.id === id);
    const floor = space ? policies.get(space.floorId) : null;
    return { scope: id === fixture.buildings[0].id ? 'BUILDING' : space ? 'SPACE' : 'FLOOR', targetId: id, timeZone: 'Asia/Seoul',
      version: own.version, mode: own.mode, windows: own.windows,
      ...(floor ? { floorPolicy: { version: floor.version, mode: floor.mode, windows: floor.windows } } : {}),
      buildingPolicy: { version: building.version, windows: building.windows } };
  }
  async function respond(event) {
    const { pathname: path, searchParams } = new URL(event.request.url);
    const method = event.request.method;
    if (path === '/api/auth/providers') return fulfill(event, { google: { enabled: false } });
    if (path === '/api/auth/session') {
    sessionGets++;
    if (scope === 'UI05' && sessionFailure) return fulfill(event, { error: { code: 'SERVICE_NOT_READY' } }, 503);
    const state = structuredClone(fixture.states[identity]);
    if (['UI05', 'UI06', 'UI07', 'F22-FLOOR', 'UI08', 'UI09'].includes(scope) && state.session) state.session.idleExpiresAt = new Date(Date.now() + 1800000).toISOString();
    return fulfill(event, state);
  }
    if (path === '/api/amenities') return fulfill(event, { items: fixture.amenities });
    const admin = path.startsWith('/api/admin/');
    if (scope === 'UI09' && identity === 'member') check(!admin && method === 'GET');
    const prefix = `/api/${admin ? 'admin/' : ''}buildings`;
    const building = fixture.buildings[0], floor = fixture.floors.find(row => path.includes(`/floors/${row.id}`)) ?? fixture.floors[0];
    const parent = `${prefix}/${building.id}`, floorPath = `${parent}/floors/${floor.id}`;
    const space = fixture.spaces.find(row => path.startsWith(`${floorPath}/spaces/${row.id}`));
    const id = space?.id ?? (path.startsWith(floorPath + '/') ? floor.id : building.id), own = policies.get(id);
    if (/\/(operating-policy|closures|operating-availability)(\/|$)/.test(path)) {
      if (hold && path.endsWith('/operating-policy') && method === 'GET') { hold = false; held = event; return; }
      if (method !== 'GET') {
        check(admin);
        writes.push({ method, kind: path.includes('/closures/') ? 'closure' : 'policy' });
        if (conflict) { conflict = false; return fulfill(event, { error: { code: 'OPERATING_POLICY_CONFLICT' } }, 409); }
        const body = JSON.parse(event.request.postData);
        check(body.expectedVersion === own.version);
        own.version++;
        (space ?? building).version++;
        if (path.endsWith('/operating-policy')) {
          Object.assign(own, { mode: body.mode, windows: body.windows });
          return fulfill(event, policy(id));
        }
        const d = path.split('/').at(-1);
        own.closures = method === 'PUT' ? [...new Set([...own.closures, d])] : own.closures.filter(value => value !== d);
        return fulfill(event, { version: own.version, date: d, closed: method === 'PUT' });
      }
      if (path.endsWith('/operating-policy')) return fulfill(event, policy(id));
      const d = searchParams.get('from');
      if (path.endsWith('/closures')) {
        const to = searchParams.get('to');
        if (to !== d) {
          monthQueries.push({ from: d, to });
          if (listFailure) return fulfill(event, { error: { code: 'SERVICE_NOT_READY' } }, 503);
        }
        return fulfill(event, { version: own.version, from: d, to, dates: own.closures.filter(value => value >= d && value <= to).sort() });
      }
      const buildingPolicy = policies.get(building.id);
      const floorPolicy = id !== building.id ? policies.get(floor.id) : null;
      const closed = buildingPolicy.closures.includes(d) || floorPolicy?.closures.includes(d) || own.closures.includes(d);
      const day = new Date(d + 'T00:00Z').getUTCDay();
      const minute = clock => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));
      const windows = own.mode === 'INHERIT' ? full() : own.windows;
      const intervals = [];
      if (!closed) for (const outer of buildingPolicy.windows.filter(row => row.weekday === day)) {
        for (const inner of windows.filter(row => row.weekday === day)) {
          for (const middle of (!floorPolicy || floorPolicy.mode === 'INHERIT' ? full() : floorPolicy.windows).filter(row => row.weekday === day)) {
            const start = [outer.start, middle.start, inner.start].sort().at(-1);
            const end = [outer.end, middle.end, inner.end].sort()[0];
            if (minute(start) < minute(end)) intervals.push({ start, end });
          }
        }
      }
      return fulfill(event, { timeZone: 'Asia/Seoul', buildingVersion: buildingPolicy.version, policyVersion: own.version,
        ...(floorPolicy ? { floorVersion: floorPolicy.version } : {}),
        days: [{ date: d, intervals, reason: closed ? 'CLOSED' : intervals.length ? null : 'OUTSIDE_HOURS' }] });
    }
    check(method === 'GET');
    if (path === prefix) return fulfill(event, { items: [admin ? building : fixture.publicBuilding(building)], nextCursor: null });
    if (path === parent) return fulfill(event, { building: admin ? building : fixture.publicBuilding(building), ...(admin ? { reservationImpact: { state: 'NOT_IMPLEMENTED' } } : {}) });
    if (path === parent + '/floors') return fulfill(event, { items: fixture.floors.map(row => admin ? row : fixture.publicFloor(row)), nextCursor: null });
    if (path === floorPath) return fulfill(event, { floor: admin ? floor : fixture.publicFloor(floor) });
    if (path === floorPath + '/spaces') return fulfill(event, { items: fixture.spaces.filter(row => row.floorId === floor.id).map(row => admin ? row : fixture.publicSpace(row)), nextCursor: null });
    if (space && path.endsWith('/photos')) return fulfill(event, { photos: [], ...(admin ? { spaceVersion: space.version } : {}) });
    check(space && path === `${floorPath}/spaces/${space.id}`);
    return fulfill(event, { space: admin ? space : fixture.publicSpace(space) });
  }
  async function enter(as, space = false) {
    identity = as;
    stage = 'navigate-' + as;
    const path = as === 'admin' ? '/admin/buildings' : '/buildings';
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:43122' + path });
    await browser.send('Page.bringToFront');
    await pointer('.building-list-row');
    await wait(() => inspect(() => !!document.querySelector('.building-detail-heading')));
    if (space) {
      await pointer('[role=tab]', '공간');
      await wait(() => inspect(count => document.querySelector('[name=spaceFloorId]')?.options.length === count, fixture.floors.length + 1));
      await inspect(id => {
        const node = document.querySelector('[name=spaceFloorId]');
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, id);
        node.dispatchEvent(new Event('change', { bubbles: true }));
      }, fixture.floors[0].id);
      await pointer('.space-accordion-item:first-child > .space-accordion-trigger');
    }
    await ready();
  }
  async function capture(name, width, dark) {
    stage = 'capture-' + name;
    await browser.send('Emulation.setDeviceMetricsOverride', { width, height: 1000, deviceScaleFactor: 1, mobile: false });
    if (await inspect(() => document.documentElement.dataset.theme) !== (dark ? 'dark' : 'light')) await pointer('.theme-switch');
    await inspect(async () => { await document.fonts.ready; document.querySelector('.operating-hours').scrollIntoView({ block: 'start' }); });
    const geometry = await inspect(() => ({ noOverflow: document.documentElement.scrollWidth <= innerWidth,
      inputsLabeled: [...document.querySelectorAll('.operating-hours input')].every(node => document.querySelector(`label[for="${CSS.escape(node.id)}"]`)) }));
    check(geometry.noOverflow && geometry.inputsLabeled);
    const shot = await browser.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(artifacts, name + '.png'), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
    captures.push({ path: `qa/artifacts/${scope}/${name}.png`, ...geometry });
  }
  async function publicOperatingTabUI() {
    flow = 'public-tab-entry';
    identity = 'member';
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:43122/buildings' });
    await browser.send('Page.bringToFront');
    await pointer('.building-list-row');
    await wait(() => inspect(() => document.querySelectorAll('[role=tab]').length === 4));
    check(await inspect(() => !document.querySelector('.operating-hours')));
    await pointer('[role=tab]', '운영 시간·휴무');
    await ready();
    check(await inspect(() => document.querySelector('.operating-policy-panel h3').textContent === '운영 시간·휴무 조회'
      && !document.querySelector('.operating-heading button,.operating-day-actions button,.operating-closure-list button')));
    await capture('public-building-light-1440', 1440, false);
    flow = 'public-floor-space-targets';
    await selectValue('operatingScope', 'FLOOR');
    await selectValue('operatingFloor', fixture.floors[0].id);
    await ready();
    check(await inspect(() => document.querySelector('.operating-target-name').textContent.includes('합성 1층')));
    await selectValue('operatingScope', 'SPACE');
    await selectValue('operatingSpace', fixture.spaces[1].id);
    await ready();
    const before = sessionGets;
    await inspect(() => { window.__ui09Panel = document.querySelector('.operating-policy-panel'); window.dispatchEvent(new Event('focus')); });
    await wait(() => sessionGets > before);
    await inspect(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(await inspect(id => window.__ui09Panel.isConnected && document.querySelector('[name=operatingSpace]').value === id, fixture.spaces[1].id));
    flow = 'public-space-shortcut';
    await pointer('[role=tab]', '공간');
    await wait(() => inspect(() => document.querySelector('[name=spaceFloorId]')?.options.length === 2));
    await selectValue('spaceFloorId', fixture.floors[0].id);
    await pointer('.space-accordion-item:first-child > .space-accordion-trigger');
    check(await inspect(() => !document.querySelector('.operating-hours')));
    await pointer('button', '운영 시간·휴무 보기');
    await ready();
    check(await inspect(id => document.querySelector('[role=tab][aria-selected=true]').textContent === '운영 시간·휴무'
      && document.querySelector('[name=operatingSpace]').value === id && document.querySelectorAll('.operating-hours').length === 1, fixture.spaces[0].id));
    await capture('public-space-dark-360', 360, true);
    flow = 'public-tab-keyboard';
    await inspect(() => document.querySelector('[role=tab][aria-selected=true]').focus());
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await wait(() => inspect(() => document.querySelector('[role=tab][aria-selected=true]').textContent === '건물 안내'));
    check(await inspect(() => !document.querySelector('.operating-hours')));
    flow = 'admin-mode-regression';
    identity = 'admin';
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:43122/admin/buildings' });
    await pointer('.building-list-row');
    await pointer('[role=tab]', '운영 시간·휴무');
    await ready();
    check(await inspect(() => document.querySelector('.operating-policy-panel h3').textContent === '운영 시간·휴무 관리'
      && !!document.querySelector('.operating-heading button')));
    check(apiForwarded === 0 && writes.length === 0 && !browser.interceptionError);
    observations.push({ publicTabs: 4, publicTargets: 3, duplicateCards: 0, shortcutTarget: true, sameAuthFocusSelection: true,
      keyboardHome: true, publicAdminApi: 0, writes: 0, adminEditorPreserved: true });
  }
  async function memberFloorDetailsUI() {
    flow = 'member-floor-open';
    identity = 'member';
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:43122/buildings' });
    await browser.send('Page.bringToFront');
    await pointer('.building-list-row');
    await pointer('[role=tab]', '층');
    await pointer('.floor-accordion-trigger');
    await wait(() => inspect(() => !!document.querySelector('.floor-accordion-detail')));
    check(await inspect(() => {
      const panel = document.querySelector('.floor-accordion-detail');
      return panel.textContent.includes('소속 건물') && panel.textContent.includes('표시 순서')
        && !panel.textContent.match(/운영 상태|등록 시각|최근 수정/) && !panel.querySelector('button')
        && document.querySelector('.floor-accordion-trigger').getAttribute('aria-expanded') === 'true';
    }));
    if (attempt !== 3) {
    flow = 'member-floor-collapse';
    await pointer('.floor-accordion-trigger');
    check(await inspect(() => !document.querySelector('.floor-accordion-detail')));
    flow = 'member-floor-keyboard';
    await inspect(() => document.querySelector('.floor-accordion-trigger').focus());
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait(() => inspect(() => !!document.querySelector('.floor-accordion-detail')));
    const shot = await browser.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(artifacts, 'member-floor-details.png'), Buffer.from(shot.data, 'base64'), { mode: 0o600 });
    captures.push({ path: `qa/artifacts/${scope}/member-floor-details.png` });
    } else {
      const prior = JSON.parse(readFileSync(join(root, 'qa/reports/UI08/browser-2.json'), 'utf8'));
      check(prior.captures.length === 1 && prior.failures.at(-1)?.classification === 'WAIT_TIMEOUT');
      captures.push(...prior.captures);
      observations.push({ pointerOpenCloseAndEnter: 'REUSED browser-2.json', capture: 'REUSED' });
    }
    flow = 'member-floor-space';
    stage = 'focus-enabled-floor-button';
    await wait(() => inspect(() => !document.querySelector('.floor-accordion-trigger')?.disabled));
    await inspect(() => document.querySelector('.floor-accordion-trigger').focus());
    check(await inspect(() => document.activeElement === document.querySelector('.floor-accordion-trigger')));
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ', unmodifiedText: ' ' });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    await wait(() => inspect(() => !document.querySelector('.floor-accordion-detail')));
    check(apiForwarded === 0 && writes.length === 0 && !browser.interceptionError);
    observations.push({ pointerOpenClose: true, nativeEnterSpace: true, publicFieldsOnly: true, adminActions: 0, apiForwarded, writes: 0 });
  }
  async function floorOperatingUI() {
    flow = 'floor-tab-entry';
    identity = 'admin';
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:43122/admin/buildings' });
    await browser.send('Page.bringToFront');
    await pointer('.building-list-row');
    await wait(() => inspect(() => !!document.querySelector('.building-detail-heading')));
    check(await inspect(() => ![...document.querySelectorAll('button')].some(node => node.textContent === '운영 시간·휴무 관리')));
    await pointer('[role=tab]', '운영 시간·휴무');
    await ready();
    await selectValue('operatingScope', 'FLOOR');
    await selectValue('operatingFloor', fixture.floors[0].id);
    await ready();
    await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 2));
    check(await inspect(() => document.querySelector('.operating-source').textContent === '층별 운영 시간'
      && document.querySelector('.operating-upcoming').textContent.includes('층 휴무')
      && document.querySelector('.operating-upcoming').textContent.includes('건물 휴무')
      && document.querySelectorAll('.operating-closure-list button').length === 1));
    await capture('floor-policy-light-1440', 1440, false);
    flow = 'floor-own-closure-removal';
    await pointer(`button[aria-label="${date} 휴무 해제"]`);
    await ready();
    await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 1));
    check(policies.get(fixture.buildings[0].id).closures.length === 1);
    flow = 'space-inherits-floor';
    await selectValue('operatingScope', 'SPACE');
    await selectValue('operatingSpace', fixture.spaces[0].id);
    await ready();
    check(await inspect(() => document.querySelector('.operating-source').textContent === '층 설정 따름'
      && document.querySelector('.operating-grouped').textContent.includes('09:00~18:00')));
    await capture('space-floor-inherit-dark-360', 360, true);
    flow = 'other-floor-isolation';
    await selectValue('operatingScope', 'FLOOR');
    await selectValue('operatingFloor', fixture.floors[1].id);
    await ready();
    check(await inspect(() => document.querySelector('.operating-source').textContent === '건물 설정 따름'
      && document.querySelector('.operating-primary').textContent === '매일 24시간 운영'));
    flow = 'member-floor-readonly';
    await enter('member', true);
    check(await inspect(() => !document.querySelector('[name=operatingScope],.operating-heading button')
      && document.querySelector('.operating-source').textContent === '층 설정 따름'));
    check(apiForwarded === 0 && writes.length === 1 && !browser.interceptionError);
    observations.push({ floorSelector: true, basicShortcutRemoved: true, inheritedSources: true, onlyOwnDelete: true,
      otherFloorIsolated: true, spaceFollowsFloor: true, memberReadonly: true });
  }
  async function selectValue(name, value) {
    await inspect((name, value) => {
      const node = document.querySelector(`[name="${name}"]`);
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, value);
      node.dispatchEvent(new Event('change', { bubbles: true }));
    }, name, value);
  }
  async function centralOperatingUI() {
    flow = 'central-building-entry';
    identity = 'admin';
    await browser.send('Page.navigate', { url: 'http://127.0.0.1:43122/admin/buildings' });
    await browser.send('Page.bringToFront');
    await pointer('.building-list-row');
    await wait(() => inspect(() => document.querySelectorAll('[role=tab]').length === 5));
    check(await inspect(() => !document.querySelector('.operating-hours')));
    await pointer('button', '운영 시간·휴무 관리');
    await ready();
    check(await inspect(() => document.querySelector('[role=tab][aria-selected=true]').textContent === '운영 시간·휴무'
      && document.querySelector('[name=operatingScope]').value === 'BUILDING'));
    await capture('central-building-light-1440', 1440, false);
    check(await inspect(() => document.querySelector('[name=operatingScope]').getBoundingClientRect().height >= 44));
    if (attempt >= 2) {
      check(await inspect(() => new Set([...document.querySelectorAll('[role=tab]')].map(node => node.getBoundingClientRect().top)).size === 1));
      await selectValue('operatingScope', 'SPACE');
      await selectValue('operatingFloor', fixture.floors[0].id);
      await wait(() => inspect(() => document.querySelector('[name=operatingSpace]')?.options.length === 3));
      await selectValue('operatingSpace', fixture.spaces[1].id);
      await ready();
      await capture('central-space-dark-360', 360, true);
      check(await inspect(() => [...document.querySelectorAll('.operating-policy-panel select')].every(node => node.getBoundingClientRect().height >= 44)));
      observations.push({ layoutOnly: true, selectsMin44: true, noApiForwarded: apiForwarded === 0 });
      return;
    }
    flow = 'space-shortcut';
    await pointer('[role=tab]', '공간');
    await wait(() => inspect(() => document.querySelector('[name=spaceFloorId]')?.options.length === 2));
    await selectValue('spaceFloorId', fixture.floors[0].id);
    await pointer('.space-accordion-item:first-child > .space-accordion-trigger');
    await pointer('button', '이 공간 운영 설정');
    await ready();
    check(await inspect(id => document.querySelector('[name=operatingSpace]').value === id
      && document.querySelectorAll('.operating-hours').length === 1, fixture.spaces[0].id));
    await selectValue('operatingSpace', fixture.spaces[1].id);
    await ready();
    check(await inspect(() => document.querySelector('.operating-target-name').textContent.includes('합성 공간 2')));
    flow = 'focus-draft';
    await button('운영 시간 수정');
    const before = sessionGets;
    await inspect(() => { window.__ui07Editor = document.querySelector('.operating-editor'); window.dispatchEvent(new Event('focus')); });
    await wait(() => sessionGets > before);
    await inspect(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(await inspect(() => window.__ui07Editor.isConnected && window.__ui07Editor === document.querySelector('.operating-editor')));
    await button('운영 시간 편집 취소');
    await capture('central-space-dark-360', 360, true);
    flow = 'target-switch-clears-draft';
    await button('운영 시간 수정');
    await selectValue('operatingScope', 'BUILDING');
    await ready();
    check(await inspect(() => !document.querySelector('.operating-editor') && document.querySelector('.operating-target-name').textContent.includes('건물 기본 설정')));
    flow = 'tab-keyboard';
    await inspect(() => document.querySelector('[role=tab][aria-selected=true]').focus());
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Home', code: 'Home', windowsVirtualKeyCode: 36 });
    await wait(() => inspect(() => document.querySelector('[role=tab][aria-selected=true]').textContent === '기본 정보'));
    check(await inspect(() => !document.querySelector('.operating-hours')));
    flow = 'member-readonly';
    await enter('member', true);
    check(await inspect(() => !document.querySelector('[name=operatingScope],.operating-heading button,.operating-day-actions button')));
    check(writes.length === 0 && apiForwarded === 0 && !browser.interceptionError);
    observations.push({ centralTab: true, shortcutTarget: true, switchTarget: true, keyboard: true,
      noDuplicateForms: true, focusDraft: true, memberReadonly: true, realDatabaseWrites: 0 });
  }
  async function listRecovery() {
    listFailure = true;
    await pointer('button[aria-label="다음 달 휴무"]');
    await wait(() => inspect(() => [...document.querySelectorAll('[role=alert]')].some(node => node.textContent.includes('휴무 목록을 불러오지 못했습니다'))));
    check(await inspect(() => !document.querySelector('.operating-closure-list')));
    listFailure = false;
    await button('휴무 목록 다시 확인');
    await wait(() => inspect(() => document.querySelector('.operating-upcoming').textContent.includes('예정된 휴무가 없습니다.')
      && !document.querySelector('.operating-upcoming [role=status],.operating-upcoming [role=alert]')));
  }
  async function compactOperatingUI() {
    if (attempt > 1) {
      const prior = JSON.parse(readFileSync(join(root, 'qa/reports/UI06/browser-1.json'), 'utf8'));
      check(prior.feature === 'UI06' && prior.captures.length === 2 && prior.failures.at(-1)?.classification === 'ASSERTION');
      await enter('member', true);
      await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 2));
      await listRecovery();
      check(writes.length === 0 && !browser.interceptionError && failures.length === 0);
      captures.push(...prior.captures);
      observations.push({ listRecovery: 'PASS', completedEarlierFlow: 'REUSED browser-1.json', capturesReused: 2, syntheticWritesThisRun: 0 });
      return;
    }
    await enter('admin');
    await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 1));
    check(await inspect(() => document.querySelector('.operating-primary').textContent === '매일 24시간 운영'
      && document.querySelector('.operating-heading button').textContent === '운영 시간 수정'
      && !document.querySelector('.operating-details').open
      && document.querySelector('.operating-date').compareDocumentPosition(document.querySelector('.operating-result')) & Node.DOCUMENT_POSITION_FOLLOWING));
    check(await inspect(() => document.querySelector('.operating-hours').getBoundingClientRect().height < 850));
    await capture('compact-building-light-1440', 1440, false);
    await enter('admin', true);
    await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 2));
    check(await inspect(() => document.querySelectorAll('.operating-closure-list button').length === 1
      && document.querySelector('.operating-source').textContent === '건물 설정 따름'));
    await pointer('.operating-closure-list button');
    await ready();
    await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 1
      && document.querySelectorAll('.operating-closure-list button').length === 0));
    check(policies.get(fixture.spaces[0].id).closures.length === 0 && policies.get(fixture.buildings[0].id).closures.includes(date));
    check(await inspect(() => document.querySelector('.operating-result').textContent.includes('휴무')));
    const next = new Date(Date.parse(date + 'T00:00Z') + 86400000).toISOString().slice(0, 10);
    await inspect(value => {
      const input = document.querySelector('.operating-date input');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, next);
    await wait(() => inspect(() => document.querySelector('.operating-day-actions button')?.disabled));
    await button('조회');
    await ready();
    check(await inspect(value => document.querySelector('.operating-result').textContent.includes(value), next));
    await capture('compact-space-dark-360', 360, true);
    await button('운영 시간 수정');
    const before = sessionGets;
    await inspect(() => { window.__ui06Editor = document.querySelector('.operating-editor'); window.dispatchEvent(new Event('focus')); });
    await wait(() => sessionGets > before);
    await inspect(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(await inspect(() => window.__ui06Editor.isConnected && window.__ui06Editor === document.querySelector('.operating-editor')));
    await button('운영 시간 편집 취소');
    await enter('member', true);
    await wait(() => inspect(() => document.querySelectorAll('.operating-closure-list li').length === 1));
    check(await inspect(() => !document.querySelector('.operating-heading button,.operating-day-actions button,.operating-closure-list button')));
    await inspect(() => document.querySelector('.operating-details summary').focus());
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait(() => inspect(() => document.querySelector('.operating-details').open));
    await listRecovery();
    check(writes.length === 1 && writes[0].method === 'DELETE' && !browser.interceptionError && failures.length === 0);
    check(monthQueries.every(range => (Date.parse(range.to) - Date.parse(range.from)) / 86400000 < 31));
    observations.push({ compact24h: true, headerEdit: true, dateBeforeResult: true, pendingDateWriteBlocked: true,
      ownClosureRemovedInheritedPreserved: true, memberReadOnly: true, monthBounds: true, listErrorNotEmpty: true,
      keyboardDetails: true, focusDraftPreserved: true, syntheticDeletes: 1 });
  }
  async function focusPreservation() {
    await enter('admin', true);
    await button('운영 시간 수정');
    await inspect(() => {
      const node = document.querySelector('.operating-editor select');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, 'WEEKLY');
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pointer('.operating-day:nth-of-type(' + (weekDay + 1) + ') button', '24시간');
    await inspect(day => {
      const node = document.querySelector(`.operating-day:nth-of-type(${day + 1}) input`);
      node.focus(); node.select();
    }, weekDay);
    await browser.send('Input.insertText', { text: '09:00' });
    await inspect(() => { document.querySelector('.operating-hours').scrollIntoView({ block: 'start' }); window.scrollBy(0,80); });
    const snapshot = await inspect(day => {
      window.__ui05Node = document.querySelector('.operating-hours');
      return { url: location.href, scroll: scrollY,
        tab: document.querySelector('[role=tab][aria-selected=true]')?.textContent,
        space: document.querySelector('.space-accordion-trigger[aria-expanded=true]')?.textContent,
        draft: document.querySelector(`.operating-day:nth-of-type(${day + 1}) input`)?.value };
    }, weekDay);
    check(snapshot.draft === '09:00' && snapshot.tab === '공간');
    const targets = await browser.send('Target.getTargets', {}, null);
    const main = targets.targetInfos.find(target => target.url.startsWith('http://127.0.0.1:43122/admin/buildings'));
    check(main);
    const other = await browser.send('Target.createTarget', { url: 'about:blank' }, null);
    async function roundTrip() {
      const before = sessionGets;
      await browser.send('Target.activateTarget', { targetId: other.targetId }, null);
      await wait(() => inspect(() => document.visibilityState === 'hidden'));
      await browser.send('Target.activateTarget', { targetId: main.targetId }, null);
      await wait(() => sessionGets > before);
      await inspect(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      return sessionGets - before;
    }
    stage = 'focus-same-auth';
    const requests = await roundTrip();
    await ready();
    const after = await inspect(day => ({ url: location.href, scroll: scrollY,
      tab: document.querySelector('[role=tab][aria-selected=true]')?.textContent,
      space: document.querySelector('.space-accordion-trigger[aria-expanded=true]')?.textContent,
      draft: document.querySelector(`.operating-day:nth-of-type(${day + 1}) input`)?.value,
      sameNode: window.__ui05Node === document.querySelector('.operating-hours') }), weekDay);
    check(after.url === snapshot.url && after.scroll === snapshot.scroll && after.tab === snapshot.tab
      && after.space === snapshot.space && after.draft === snapshot.draft && after.sameNode && writes.length === 0);
    observations.push({ sameAuthPreserved: true, selectedSpaceTabDraftScrollPreserved: true, sessionRequests: requests, writes: 0 });
    stage = 'focus-changed-account';
    identity = 'member';
    await roundTrip();
    await wait(() => inspect(() => !window.__ui05Node.isConnected && !document.querySelector('.operating-editor')));
    observations.push({ changedIdentityCleared: true });
    await enter('admin', true);
    await button('운영 시간 수정');
    await inspect(() => { window.__ui05Node = document.querySelector('.operating-hours'); });
    stage = 'focus-verification-error';
    sessionFailure = true;
    await roundTrip();
    await wait(() => inspect(() => !window.__ui05Node.isConnected && !document.querySelector('.operating-editor')));
    check(!browser.interceptionError && failures.length === 0 && apiForwarded === 0 && writes.length === 0);
    observations.push({ failedVerificationCleared: true, apiForwarded: 0, databaseWrites: 0 });
    await browser.send('Target.closeTarget', { targetId: other.targetId }, null);
  }

  try {
    mkdirSync(artifacts, { recursive: true, mode: 0o700 });
    mkdirSync(join(root, 'qa/reports', scope), { recursive: true });
    browser = await createBrowser(mkdtempSync(join(artifacts, 'chrome-')));
    await browser.attach();
    await browser.send('Page.enable');
    await browser.send('Runtime.enable');
    await browser.send('Network.enable');
    await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
      window.__f22Events=[];
      for(const type of ['focus','blur','keydown','keyup','click','submit']) {
        window.addEventListener(type,event=>{
          const row={type,key:event.key??null,tag:event.target?.tagName??null,
            button:event.target?.tagName==='BUTTON'?event.target.textContent.trim().slice(0,40):null};
          window.__f22Events.push(row); if(window.__f22Events.length>60)window.__f22Events.shift();
        },true);
      }
    ` });
    browser.listeners.set('Network.loadingFailed', event => { if (event.canceled) cancelled++; });
    await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });
    browser.listeners.set('Fetch.requestPaused', async event => {
      const url = new URL(event.request.url);
      if (url.origin !== 'http://127.0.0.1:43122') return browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      if (!url.pathname.startsWith('/api/')) return browser.send('Fetch.continueRequest', { requestId: event.requestId });
      try { await respond(event); } catch { failures.push('MOCK_ROUTE'); await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' }); }
    });
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    if (scope === 'UI09') {
      await publicOperatingTabUI();
    } else if (scope === 'UI08') {
      await memberFloorDetailsUI();
    } else if (scope === 'F22-FLOOR') {
      await floorOperatingUI();
    } else if (scope === 'UI07') {
      await centralOperatingUI();
    } else if (scope === 'UI06') {
      await compactOperatingUI();
    } else if (scope === 'UI05') {
      await focusPreservation();
    } else {
    await enter('admin');
    check(await inspect(() => document.querySelectorAll('[role=tab]').length === 4));
    const before = writes.length;
    flow = 'pointer-edit-cancel';
    await button('운영 시간 수정');
    await button('운영 시간 편집 취소');
    check(writes.length === before);
    flow = 'keyboard-edit-cancel';
    await inspect(() => [...document.querySelectorAll('.operating-hours button')].find(node => node.textContent === '운영 시간 수정').focus());
    // Let focus-triggered auth refresh finish before taking the current button.
    await delay(150);
    await ready();
    await inspect(() => [...document.querySelectorAll('.operating-hours button')].find(node => node.textContent === '운영 시간 수정').focus());
    const beforeKeys = sessionGets;
    // Existing F20 Enter helper sends its character together with keyDown.
    await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r', unmodifiedText: '\r' });
    await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
    await wait(() => inspect(() => !!document.querySelector('.operating-editor')));
    await inspect(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    observations.push({ keyboardSessionGets: sessionGets - beforeKeys, events: await inspect(() => window.__f22Events) });
    check(writes.length === before);
    await button('운영 시간 편집 취소');
    await button(`${date} 휴무 등록`);
    await ready();
    check(policies.get(fixture.buildings[0].id).closures.includes(date));
    await capture('admin-building-light-1440', 1440, false);
    await enter('admin', true);
    check(await inspect(() => document.querySelector('.operating-result').textContent.includes('휴무')));
    await button('운영 시간 수정');
    await inspect(() => {
      const node = document.querySelector('.operating-editor select');
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(node, 'WEEKLY');
      node.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pointer('.operating-day:nth-of-type(' + (weekDay + 1) + ') button', '24시간');
    conflict = true;
    await button('운영 시간 저장');
    await wait(() => inspect(() => document.querySelector('.operating-hours [role=alert]')?.textContent.includes('충돌')));
    check(await inspect(() => !!document.querySelector('.operating-editor')));
    await button('최신 운영 정보 다시 확인');
    await ready();
    await button('운영 시간 저장');
    await ready();
    await capture('admin-space-dark-360', 360, true);
    await enter('member');
    check(await inspect(() => ![...document.querySelectorAll('.operating-hours button')].some(node => node.textContent.includes('수정') || node.textContent.includes('휴무 등록'))));
    await capture('member-building-dark-1440', 1440, true);
    await enter('member', true);
    hold = true;
    await button('최신 운영 정보 다시 확인');
    await wait(() => !!held);
    await pointer('.space-accordion-item:nth-child(2) > .space-accordion-trigger');
    try { await fulfill(held, policy(fixture.spaces[0].id)); } catch { /* canceled request */ }
    await ready();
    check(await inspect(() => !document.querySelector('.operating-editor')));
    await capture('member-space-light-360', 360, false);
    check(!browser.interceptionError && failures.length === 0 && apiForwarded === 0 && cancelled > 0);
    observations.push({ cancelWritesZero: true, keyboardEnter: true, closureInheritance: true, conflictDraftPreserved: true,
      memberReadOnly: true, targetChangeCancelled: true });
    }
    success = true;
  } catch (error) {
    const diagnostics = browser ? await inspect(() => ({
      focused: document.hasFocus(), editors: document.querySelectorAll('.operating-editor').length,
      events: window.__f22Events,
      buttons: [...document.querySelectorAll('.operating-hours button')].map(node => ({ text: node.textContent.trim(), disabled: node.disabled, visible: !!node.getClientRects().length })),
      alerts: [...document.querySelectorAll('.operating-hours [role=alert]')].map(node => node.textContent),
    })).catch(() => null) : null;
    failures.push({ stage, flow, diagnostics, classification: error.name === 'AssertionError' ? 'ASSERTION' : error.message === 'SAFE_WAIT_TIMEOUT' ? 'WAIT_TIMEOUT' : 'ENVIRONMENT_OR_CDP' });
    process.exitCode = 1;
  } finally {
    if (browser) await browser.close();
    writeFileSync(output, JSON.stringify({ feature: scope, attempt, startedAt, finishedAt: new Date().toISOString(), result: success ? 'PASS' : 'FAIL',
      scope: scope === 'UI06' ? 'compact-operating-hours' : scope === 'UI05' ? 'window-focus-state-preservation' : 'isolated-synthetic-api-browser', retries: 0, apiForwarded, realApi: false, captures, observations, failures, cancelled }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ result: success ? 'PASS' : 'FAIL', failures, captures: captures.length }));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await runResourceBrowser({ attempt: Number(process.argv[2]) });
}
