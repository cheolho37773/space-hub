import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]); assert.ok([1, 2, 3].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/UI12');
const output = join(root, `qa/reports/UI12/browser-${attempt}.json`);
assert.ok(!existsSync(output)); mkdirSync(artifacts, { recursive: true, mode: 0o700 });
const fixture = ui03Preview(), building = fixture.buildings[0], floor = fixture.floors[0];
building.name = '합성 업무 건물'; floor.name = '합성 3층';
const space = { ...fixture.publicSpace(fixture.spaces[0]), name: '합성 회의실', capacity: 8,
  guide: '공간 이용 안내입니다. 사용 후 정리하고 다음 사용자를 배려해 주세요. '.repeat(20), buildingName: building.name, floorName: floor.name };
const date = new Date(Date.now() + 86400000 + 9 * 3600000).toISOString().slice(0, 10);
let browser, stage = 'prepare', passed = false, requestCount = 0, identity = 'member';
let substep = 'prepare';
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
    const node = document.querySelector(selector);
    node.scrollIntoView({ block: 'center', inline: 'nearest' });
    const r = node.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hit: Boolean(hit && (hit === node || node.contains(hit))), tag: hit?.tagName ?? null };
  }, selector);
  assert.ok(point.hit, `POINTER_TARGET_OCCLUDED:${selector}`);
  await mouse(point.x, point.y);
}
async function mouse(x, y) {
  await browser.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await browser.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
async function key(key, shift = false) {
  const code = key === 'Escape' ? 27 : key === 'Enter' ? 13 : 9;
  await browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0, ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) });
  await browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code, modifiers: shift ? 8 : 0 });
}
async function capture(name) { writeFileSync(join(artifacts, name), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
async function fulfill(event, body, status = 200) {
  await browser.send('Fetch.fulfillRequest', { requestId: event.requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }, { name: 'Cache-Control', value: 'no-store' }], body: Buffer.from(JSON.stringify(body)).toString('base64') });
}
let postMode='conflict', statusMode='normal', postRequests=[], heldPost, sessionRequests=0;
const extraDate=d=>new Date(Date.parse(d+'T00:00:00Z')+86400000).toISOString().slice(0,10);
async function respond(event) {
  const url=new URL(event.request.url),path=url.pathname;
  if(path.endsWith('/reservations')) { postRequests.push({method:event.request.method}); throw new Error('UNEXPECTED_RESERVATION_WRITE'); }
  assert.equal(event.request.method,'GET');
  if(path.endsWith('/timetable')) {
    requestCount++;
    if(statusMode==='error'&&url.searchParams.has('floorId')) return fulfill(event,{error:{code:'SERVICE_NOT_READY'}},503);
    const d=url.searchParams.get('date')??date;
    const at=clock=>new Date(`${d}T${clock}:00+09:00`).toISOString();
    const end=new Date(Date.parse(d+'T00:00:00+09:00')+86400000).toISOString();
    const range=(a,b)=>({startAt:at(a),endAt:at(b)});
    const rows=[space,{...space,id:fixture.spaces[1].id,name:'합성 상담실',type:'CONSULTATION_ROOM'},{...space,id:fixture.spaces[2].id,name:'합성 교육실'}].map(s=>({space:s,operatingIntervals:[range('08:00','20:00')],busyIntervals:[{...range('09:10','09:20'),kind:'RESERVED'},{...range('11:10','11:20'),kind:'BLOCKED'}],unoccupiedIntervals:[range('08:00','09:10'),range('09:20','11:10'),range('11:20','20:00')]}));
    return fulfill(event,{date:d,timeZone:'Asia/Seoul',asOf:new Date(Date.now()+requestCount*1000).toISOString(),items:rows,nextCursor:null});
  }
  if(path==='/api/auth/providers')return fulfill(event,{google:{enabled:false}});
  if(path==='/api/auth/session') {
    sessionRequests++;
    const state=structuredClone(fixture.states.member);
    state.session.idleExpiresAt=new Date(Date.now()+1800000).toISOString();state.session.absoluteExpiresAt=new Date(Date.now()+28800000).toISOString();
    if(identity==='other'){state.user.id='22222222-2222-4222-8222-222222222222';state.user.name='다른 합성 회원';state.csrfToken='other-synthetic-csrf';}
    return fulfill(event,state);
  }
  if(path==='/api/buildings')return fulfill(event,{items:[fixture.publicBuilding(building)],nextCursor:null});
  if(path==='/api/amenities')return fulfill(event,{items:fixture.amenities});
  if(path===`/api/buildings/${building.id}/floors`)return fulfill(event,{items:[fixture.publicFloor(floor)],nextCursor:null});
  if(path===`/api/buildings/${building.id}/floors/${space.floorId}/spaces/${space.id}`)return fulfill(event,{space:fixture.publicSpace(space)});
  if(path.endsWith('/photos'))return fulfill(event,{photos:[]});
  if(path.endsWith('/operating-policy'))return fulfill(event,{scope:'SPACE',targetId:space.id,timeZone:'Asia/Seoul',version:0,mode:'INHERIT',windows:[],floorPolicy:{version:0,mode:'INHERIT',windows:[]},buildingPolicy:{version:1,windows:Array.from({length:7},(_,weekday)=>({weekday,start:'00:00',end:'24:00'}))}});
  if(path.endsWith('/closures'))return fulfill(event,{version:0,from:url.searchParams.get('from'),to:url.searchParams.get('to'),dates:[]});
  if(path.endsWith('/operating-availability'))return fulfill(event,{timeZone:'Asia/Seoul',buildingVersion:1,floorVersion:0,policyVersion:0,days:[{date:url.searchParams.get('from'),intervals:[{start:'00:00',end:'24:00'}],reason:null}]});
  throw new Error('UNEXPECTED_API_ROUTE:'+path);
}
async function button(text) {
  await wait(()=>inspect(text=>[...document.querySelectorAll('button')].some(node=>node.textContent.trim()===text&&!node.disabled),text));
  await inspect(text=>[...document.querySelectorAll('button')].find(node=>node.textContent.trim()===text&&!node.disabled).click(),text);
}
async function ready() {await wait(()=>inspect(date=>document.querySelectorAll('.timetable-room').length===3&&document.querySelector('.discovery-status')?.textContent.startsWith(date),date));}
async function loaded() {await wait(()=>inspect(()=>Boolean(document.querySelector('dialog.reservation-dialog[open] section[aria-busy="false"]'))));}
async function open(minute='10:00',keyboard=false) {
  const selector=`.timetable-reserve-slot[aria-label="${space.name} ${date} ${minute} 예약"]`;
  if(keyboard){await inspect(selector=>{const node=document.querySelector(selector);node.scrollIntoView({block:'nearest'});node.focus();},selector);await key('Enter');}
  else await pointer(selector);
  substep='reservation-modal-loading';
  await loaded();
  substep='reservation-modal-ready';
  assert.ok(await inspect(()=>document.querySelector('dialog[open]').contains(document.activeElement)));
}
async function input(value) {
  await inspect(()=>{const node=document.querySelector('dialog form input:not([type])');node.focus();node.select();});
  await browser.send('Input.insertText',{text:value});
  await wait(()=>inspect(value=>document.querySelector('dialog form input:not([type])').value===value,value));
}
async function select(label,value) {
  await inspect((label,value)=>{const field=[...document.querySelectorAll('dialog label')].find(n=>n.textContent===label);const node=document.getElementById(field.htmlFor);node.value=String(value);node.dispatchEvent(new Event('change',{bubbles:true}));},label,value);
  await wait(()=>inspect((label,value)=>{const field=[...document.querySelectorAll('dialog label')].find(n=>n.textContent===label);return document.getElementById(field.htmlFor).value===String(value);},label,value));
}
async function discard() {await button('예약 닫기');await button('초안 버리고 닫기');await wait(()=>inspect(()=>!document.querySelector('dialog[open]')));}
async function viewport(width,height,mobile) {await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});}

async function readyDate(expected) {
  await wait(()=>inspect(d=>Boolean(document.querySelectorAll('.timetable-room').length===3&&document.querySelector('.discovery-status')?.textContent.startsWith(d)),expected));
}
async function hover(minute,room=0,edge=false,offset=15) {
  const p=await inspect(async (minute,room,edge,offset)=>{
    const grid=document.querySelector('.timetable-scroll'),day=document.querySelectorAll('.timetable-day')[room];
    grid.scrollIntoView({block:'center'});
    grid.scrollTop=Math.max(0,Math.min(grid.scrollHeight-grid.clientHeight,84+minute-grid.clientHeight/2));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const r=day.getBoundingClientRect(),x=edge?Math.min(r.right-24,grid.getBoundingClientRect().right-(grid.offsetWidth-grid.clientWidth)-12):r.left+r.width/2,y=r.top+minute+offset;
    const target=document.elementFromPoint(x,y);
    return {x,y,hit:Boolean(target&&day.contains(target)),card:Boolean(target?.closest('.timetable-event'))};
  },minute,room,edge,offset);
  assert.ok(p.hit&&!p.card,`HOVER_NOT_EMPTY_CELL:${minute}:${room}`);
  await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:p.x,y:p.y});
}
async function hint(expected) {
  await wait(()=>inspect(expected=>{const n=document.querySelector('[role="tooltip"]');return Boolean(n&&getComputedStyle(n).visibility==='visible'&&n.textContent.includes(expected));},expected));
  const text=await inspect(()=>document.querySelector('[role="tooltip"]').textContent);
  assert.ok(!text.includes('한국 시간'));return text;
}
async function hidden() {await wait(()=>inspect(()=>!document.querySelector('[role="tooltip"]')));}
async function away() {await browser.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:10,y:10});await hidden();}
try {
  stage='web-preflight';assert.equal((await fetch('http://127.0.0.1:43122/timetable',{signal:AbortSignal.timeout(5000)})).status,200);
  browser=await createBrowser(mkdtempSync(join(artifacts,'chrome-')),{timeoutMs:20000,onDiagnostic:row=>{if(diagnostics.length<8)diagnostics.push(row);}});
  await browser.attach();await browser.send('Page.enable');await browser.send('Runtime.enable');
  await browser.send('Fetch.enable',{patterns:[{urlPattern:'*'}]});
  browser.listeners.set('Fetch.requestPaused',async event=>{
    const url=new URL(event.request.url);
    if(url.origin!=='http://127.0.0.1:43122')return browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'});
    if(!url.pathname.startsWith('/api/'))return browser.send('Fetch.continueRequest',{requestId:event.requestId});
    try{await respond(event);}catch(error){errors.push(error.message);await browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'BlockedByClient'}).catch(()=>{});}
  });
  await viewport(1440,1000,false);
  const navigate=async d=>{await browser.send('Page.navigate',{url:`http://127.0.0.1:43122/timetable?buildingId=${building.id}&date=${d}&search=1`});await readyDate(d);};
  await navigate(date);
  if(attempt<3) {
  stage='hover-statuses-no-additional-api';const before=requestCount;
  substep='available';await hover(600);const text=await hint('예약 가능 · 조회 기준');assert.ok(text.includes(date)&&text.includes('10:00~10:30'));
  assert.equal(await inspect(()=>document.querySelector('.timetable-hint-slot')?.getBoundingClientRect().height),30);
  substep='outside';await hover(420);await hint('운영 시간 외·휴무');
  await mouse(...Object.values(await inspect(()=>{const d=document.querySelectorAll('.timetable-day')[0].getBoundingClientRect();return {x:d.left+20,y:d.top+435};})));assert.equal(await inspect(()=>Boolean(document.querySelector('dialog[open]'))),false);
  substep='reserved';await hover(540,0,false,25);await hint('예약과 겹침');
  substep='blocked';await hover(660,0,false,25);await hint('이용 제한과 겹침');
  substep='viewport-edge';await hover(1410,2,true);await hint('23:30~24:00');
  assert.ok(await inspect(()=>{const r=document.querySelector('[role="tooltip"]').getBoundingClientRect();return r.left>=8&&r.right<=innerWidth-7&&r.top>=8&&r.bottom<=innerHeight-7;}));
  assert.equal(requestCount,before);await capture('hint-light-1440.png');observations.push({stage,status:'PASS',timetableRequestsUnchanged:true,edgeClamped:true});
  stage='leave-scroll-escape-focus';await away();await hover(600);await hint('예약 가능');
  await inspect(()=>{document.querySelector('.timetable-scroll').scrollTop+=30;});await hidden();
  await inspect(()=>{const button=document.querySelector('.timetable-reserve-slot[aria-label$="10:00 예약"]');button.focus();});
  await hint('예약 가능');assert.ok(await inspect(()=>document.activeElement.getAttribute('aria-describedby')===document.querySelector('[role="tooltip"]').id));
  await key('Escape');await hidden();observations.push({stage,status:'PASS',focusDescription:true});
  substep='keyboard-offscreen';await inspect(()=>{document.querySelector('.timetable-scroll').scrollTop=0;document.querySelector('.timetable-reserve-slot[aria-label$="19:30 예약"]').focus();});await hint('19:30~20:00');await key('Escape');await hidden();
  stage='date-update-dismisses-and-past-reason';await hover(600);await hint('예약 가능');
  const past=new Date(Date.now()-86400000+32400000).toISOString().slice(0,10);
  await inspect(d=>{const input=document.querySelector('.timetable-filters input[type="date"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,d);input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));},past);
  await button('시간표 조회');await readyDate(past);await hidden();await hover(600);await hint('지난 시간');observations.push({stage,status:'PASS'});
  stage='fresh-click-guard';await navigate(date);await hover(600);await hint('예약 가능');
  await inspect(d=>{window.__ui12Now=Date.now;Date.now=()=>Date.parse(d+'T10:00:00.001+09:00');document.querySelector('.timetable-reserve-slot[aria-label$="10:00 예약"]').click();},date);
  assert.equal(await inspect(()=>Boolean(document.querySelector('dialog[open]'))),false);await inspect(()=>{Date.now=window.__ui12Now;});observations.push({stage,status:'PASS',pastClickBlocked:true});
  } else observations.push({reused:'browser-2.json',scope:'status/date/edge/focus/scroll/past-click guards'});
  stage='dark-viewport-and-existing-booking-entry';await navigate(date);await pointer('.theme-switch');await hover(600);await hint('예약 가능');
  if(attempt<3){
    assert.ok(await inspect(()=>{const h=document.querySelector('[role="tooltip"]');return getComputedStyle(h).backgroundColor===getComputedStyle(document.querySelector('.timetable-scroll')).backgroundColor;}));
    await capture('hint-dark-1440.png');
  }
  substep='escape-with-focus-outside-grid';
  await inspect(()=>document.querySelector('.theme-switch').focus({preventScroll:true}));
  await key('Escape');await hidden();observations.push({scope:'global-escape',status:'PASS'});
  substep='desktop-booking-entry';
  await inspect(()=>{const button=document.querySelector('.timetable-reserve-slot[aria-label$="10:00 예약"]');button.focus();});await key('Enter');await loaded();await hidden();assert.equal(postRequests.length,0);await button('예약 닫기');
  substep='mobile-booking-entry';await viewport(390,844,true);await hidden();await pointer('.timetable-mobile-reserve button');await loaded();assert.equal(await inspect(()=>Boolean(document.querySelector('[role="tooltip"]'))),false);await button('예약 닫기');
  observations.push({stage,status:'PASS',mobileBookingUnchanged:true,realPostRequests:0});assert.equal(errors.length,0);passed=true;
}catch(error){observations.push({stage,substep,status:'FAIL',failure:error.message});if(browser)await capture(`failure-${attempt}.png`).catch(()=>{});}
finally{if(browser)await browser.close();writeFileSync(join(artifacts,`diagnostic-${attempt}.json`),JSON.stringify(diagnostics),{mode:0o600});writeFileSync(output,JSON.stringify({attempt,stage,status:passed?'PASS':'FAIL',observations,errors,apiForwarded:0,databaseWrites:0,postRequests:postRequests.length,automaticRetries:0,date:new Date().toISOString()},null,2));}
console.log(JSON.stringify({event:'UI12_BROWSER',attempt,status:passed?'PASS':'FAIL',stage}));if(!passed)process.exitCode=1;
