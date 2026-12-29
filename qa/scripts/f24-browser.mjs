import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]); assert.ok([1, 2, 3, 4, 5].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/F24');
const output = join(root, `qa/reports/F24/browser-${attempt}.json`);
assert.ok(!existsSync(output)); mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const fixture = ui03Preview(), building = fixture.buildings[0], floor = fixture.floors[0];
building.name = '합성 업무 건물'; floor.name = '합성 3층';
const space = { ...fixture.publicSpace(fixture.spaces[0]), name: '합성 회의실', capacity: 8,
  guide: '공간 이용 안내입니다. 사용 후 정리하고 다음 사용자를 배려해 주세요. '.repeat(20), buildingName: building.name, floorName: floor.name };
const date = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
let browser, stage = 'prepare', passed = false, requestCount = 0, mode = 'normal', held, identity = 'member';
let denySession = false;
const errors = [], observations = [], diagnostics = [];
async function inspect(fn, ...args) {
  const result = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error('EVALUATION_FAILED');
  return result.result.value;
}
async function wait(fn) {
  for (let n = 0; n < 150; n++) {
    try { if (await fn()) return; } catch (error) { if (!error.navigationInProgress) throw error; }
    await delay(50);
  }
  throw new Error('WAIT_TIMEOUT');
}
async function pointer(selector) {
  await wait(() => inspect(selector => !!document.querySelector(selector)?.getClientRects().length, selector));
  const point = await inspect(selector => {
    const node = document.querySelector(selector); node.scrollIntoView({ block: 'nearest' });
    const r = node.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  }, selector);
  await mouse(point.x, point.y);
}
async function mouse(x, y) {
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
async function key(key, shift = false) {
  const code = key === 'Escape' ? 27 : 9;
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
}
async function open() {
  await pointer('.discovery-results button[aria-haspopup="dialog"]');
  await wait(() => inspect(() => Boolean(document.querySelector('dialog[open] .operating-result'))
    && Boolean(document.querySelector('dialog[open] .space-photos')?.textContent.includes('등록된 사진이 없습니다.'))));
  assert.ok(await inspect(() => document.querySelector('dialog[open]').contains(document.activeElement)));
}
async function closed() {
  await wait(() => inspect(() => !document.querySelector('dialog[open]') && document.activeElement === document.querySelector('.discovery-results button[aria-haspopup="dialog"]')));
  assert.ok(await inspect(() => document.activeElement === document.querySelector('.discovery-results button[aria-haspopup="dialog"]')));
}
async function capture(name) { writeFileSync(join(artifacts, name), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
async function fulfill(event, body, status = 200) {
  await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
async function respond(event) {
  const url = new URL(event.request.url), path = url.pathname;
  assert.equal(event.request.method, 'GET');
  if (path.endsWith('/timetable')) {
    requestCount++;
    if (mode === 'error') return fulfill(event, { error: { code: 'SERVICE_NOT_READY' } }, 503);
    const d = url.searchParams.get('date') ?? date;
    const at = clock => new Date(`${d}T${clock}:00+09:00`).toISOString();
    const r = (a,b) => ({startAt:at(a),endAt:at(b)});
    const rows = [
      { space: { ...space, name: '합성 3층 회의실', floorName: '3층' }, busyIntervals: [{...r('10:00','10:30'),kind:'RESERVED'},{...r('10:30','11:30'),kind:'RESERVED'},{...r('12:00','13:00'),kind:'BLOCKED'}], unoccupiedIntervals:[r('09:00','10:00'),r('11:30','12:00'),r('13:00','18:00')] },
      { space: {...space,id:fixture.spaces[1].id,name:'합성 4층 상담실',floorName:'4층',type:'CONSULTATION_ROOM'},busyIntervals:[{...r('11:00','11:30'),kind:'RESERVED'},{...r('12:00','13:30'),kind:'RESERVED'}],unoccupiedIntervals:[r('09:00','11:00'),r('11:30','12:00'),r('13:30','18:00')] },
      { space: {...space,id:fixture.spaces[2].id,name:'합성 6층 교육실',floorName:'6층'},busyIntervals:[{...r('10:00','11:30'),kind:'RESERVED'},{...r('11:30','12:00'),kind:'RESERVED'},{...r('12:00','13:00'),kind:'RESERVED'}],unoccupiedIntervals:[r('09:00','10:00'),r('13:00','18:00')] }
    ].map(row=>({...row,operatingIntervals: mode==='closed'?[]:[r('09:00','18:00')],unoccupiedIntervals:mode==='closed'?[]:row.unoccupiedIntervals}));
    const items = mode==='empty'?[]:mode==='paging'?(url.searchParams.has('cursor')?rows.slice(2):rows.slice(0,2)):rows;
    return fulfill(event,{date:d,timeZone:'Asia/Seoul',asOf:new Date(Date.now()+requestCount).toISOString(),items,nextCursor:mode==='paging'&&!url.searchParams.has('cursor')?'synthetic-next':null});
  }
  if (path === '/api/auth/providers') return fulfill(event, { google: { enabled: false } });
  if (path === '/api/auth/session') {
    if (denySession) return fulfill(event, { error: { code: 'SESSION_REQUIRED' } }, 401);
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
async function button(text) {
  await wait(()=>inspect(text=>[...document.querySelectorAll('button')].some(node=>node.textContent.trim()===text&&!node.disabled),text));
  await inspect(text=>[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text&&!node.disabled).click(),text);
}
async function ready(count=3,expectedDate=date) { await wait(()=>inspect((count,date)=>document.querySelectorAll('.timetable-room').length===count && document.querySelector('.discovery-status')?.textContent.startsWith(date),count,expectedDate)); }
try {
  stage='web-preflight';
  assert.equal((await fetch('http://127.0.0.1:43122/timetable',{signal:AbortSignal.timeout(5000)})).status,200);
  browser=await createBrowser(mkdtempSync(join(artifacts,'chrome-')),{timeoutMs:20000,onDiagnostic:row=>{if(diagnostics.length<8)diagnostics.push(row);}});
  await browser.attach();await browser.send('Page.enable');await browser.send('Runtime.enable');
  await browser.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  browser.listeners.set('Fetch.requestPaused',async event=>{
    const url=new URL(event.request.url);
    if(url.origin!=='http://127.0.0.1:43122')return browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});
    if(!url.pathname.startsWith('/api/'))return browser.send('Fetch.continueRequest',{requestId:event.requestId});
    try{await respond(event);}catch(error){errors.push(error.message);await browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'}).catch(()=>{});}
  });
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  stage='vertical-calendar-and-card-geometry';
  await browser.send('Page.navigate',{url:`http://127.0.0.1:43122/timetable?buildingId=${building.id}&date=${date}&search=1`});await ready();
  assert.equal(await inspect(()=>getComputedStyle(document.querySelector('.page h1')).fontSize),'30px');
  if(attempt>=3){
    stage='same-query-scroll-preservation';
    await inspect(()=>{const node=document.querySelector('.timetable-scroll');window.__scrollTarget=Math.max(0,node.scrollHeight-node.clientHeight-10);node.scrollTop=window.__scrollTarget;window.__previousTimetable=node;});
    await wait(()=>inspect(()=>document.querySelector('.timetable-scroll').scrollTop===window.__scrollTarget));
    const beforeQuery=await inspect(()=>document.querySelector('.timetable-page time').dateTime);
    stage='scroll-position-after-refresh';
    await button('시간표 조회');
    await wait(()=>inspect(before=>Boolean(document.querySelector('.timetable-page time'))&&document.querySelector('.timetable-page time').dateTime!==before,beforeQuery));await ready();
    const positions=await inspect(()=>({target:window.__scrollTarget,actual:document.querySelector('.timetable-scroll').scrollTop}));observations.push(positions);
    assert.equal(positions.actual,positions.target);
    observations.push('same query remount preserves inner scroll position');
    stage='today-position';
    const beforeToday=await inspect(()=>document.querySelector('.timetable-page time').dateTime);
    await button('오늘');
    await wait(()=>inspect(before=>Boolean(document.querySelector('.timetable-page time'))&&document.querySelector('.timetable-page time').dateTime!==before,beforeToday));await ready();
    assert.ok(await inspect(()=>{const expected=Math.max(0,(Date.now()-Date.parse(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())+'T00:00:00+09:00'))/60000-120);return Math.abs(document.querySelector('.timetable-scroll').scrollTop-expected)<2;}));
    observations.push('explicit Today action returns to current time');
    observations.push({reused:['browser-1.json calendar geometry','browser-2.json date/error/page/mobile/theme']});
  }else{
  if(attempt===1){
  const geometry=await inspect(()=>[...document.querySelectorAll('.timetable-day')].map(node=>({width:node.getBoundingClientRect().width,height:node.getBoundingClientRect().height,cards:[...node.querySelectorAll('.timetable-event')].map(card=>({top:card.offsetTop,height:card.getBoundingClientRect().height}))})));
  assert.ok(geometry.every(row=>row.height===1440&&row.width>=200));assert.equal(geometry[0].cards[0].top,600);assert.equal(geometry[0].cards[0].height,30);assert.equal(geometry[0].cards[1].height,60);
  assert.equal(await inspect(()=>document.querySelectorAll('.timetable-now').length),3);
  await inspect(()=>{const node=document.querySelector('.timetable-scroll');node.scrollIntoView({block:'center'});node.scrollTop=540;});
  const sticky=await inspect(()=>{const r=document.querySelector('.timetable-scroll').getBoundingClientRect(),h=document.querySelector('.timetable-table thead').getBoundingClientRect(),th=document.querySelector('.timetable-room').getBoundingClientRect();return{root:r.top,header:th.top,table:h.top};});
  assert.ok(sticky.header>=sticky.root);
  await capture('timetable-light-1440.png');observations.push('rooms across columns, time vertical, exact 30/60 minute card heights, current line/sticky room header/common page');
  } else observations.push({reused:'browser-1.json',scope:'calendar geometry and sticky header'});
  stage='date-today-and-keyboard-scroll';
  await button('다음 날짜');await ready(3,new Date(Date.parse(date+'T00:00:00Z')+86400000).toISOString().slice(0,10));assert.equal(await inspect(()=>document.querySelectorAll('.timetable-now').length),0);
  await button('오늘');await ready();assert.equal(await inspect(()=>document.querySelectorAll('.timetable-now').length),3);
  await inspect(()=>document.querySelector('.timetable-scroll').focus());await key('Tab');assert.ok(await inspect(()=>document.activeElement.classList.contains('timetable-room')));
  await pointer('.timetable-room');await wait(()=>inspect(()=>Boolean(document.querySelector('dialog[open] .operating-result'))));await pointer('.space-detail-dialog__header button');
  await wait(()=>inspect(()=>!document.querySelector('dialog[open]')));observations.push('next date/today, keyboard region, existing space popup');
  stage='failure-empty-closure-and-page';
  mode='error';await button('시간표 조회');await wait(()=>inspect(()=>Boolean(document.querySelector('[role=alert]'))));assert.equal(await inspect(()=>document.querySelectorAll('.timetable-room').length),0);
  mode='empty';await button('다시 조회');await wait(()=>inspect(()=>document.body.textContent.includes('조건에 맞는 운영 중 공간이 없습니다.')));
  mode='closed';await button('시간표 조회');await ready();assert.equal(await inspect(()=>document.querySelectorAll('.timetable-open').length),0);assert.ok(await inspect(()=>document.querySelectorAll('.timetable-event').length>0));
  mode='paging';await button('시간표 조회');await ready(2);await button('다음 공간 더 보기');await ready(3);observations.push('error never free, empty space list, closure retains busy, signed page presentation');
  stage='mobile-dark-alternative';
  await pointer('.theme-switch');assert.equal(await inspect(()=>getComputedStyle(document.documentElement).backgroundColor),'rgb(18, 21, 29)');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:1000,deviceScaleFactor:1,mobile:true});
  await inspect(()=>document.querySelector('.timetable-mobile').scrollIntoView({block:'start'}));
  assert.equal(await inspect(()=>getComputedStyle(document.querySelector('.timetable-desktop')).display),'none');
  assert.ok(await inspect(()=>document.documentElement.scrollWidth<=innerWidth&&document.querySelector('.timetable-mobile').textContent.includes('예약됨')));
  await capture('timetable-dark-390.png');observations.push('actual dark theme, mobile room selection and textual intervals without horizontal scrolling');
  }
  assert.deepEqual(errors,[]);assert.ok(!browser.interceptionError);passed=true;
}catch(error){console.error('F24_BROWSER_FAILED',stage,error.message,error.protocolMessage??'');observations.push({failure:error.message,protocolMessage:error.protocolMessage??null});if(browser)await capture(`failure-${attempt}.png`).catch(()=>{});}
finally{if(browser)await browser.close();writeFileSync(join(artifacts,`diagnostic-${attempt}.json`),JSON.stringify(diagnostics),{mode:0o600});writeFileSync(output,JSON.stringify({attempt,stage,status:passed?'PASS':'FAIL',observations,errors,apiForwarded:0,databaseWrites:0,date:new Date().toISOString()},null,2));}
if(!passed)process.exitCode=1;else console.log('F24 timetable browser: PASS;',observations.length,'scenarios');
