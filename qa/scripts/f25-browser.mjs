import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
import { ui03Preview } from '../fixtures/ui03-preview.mjs';
const attempt = Number(process.argv[2]); assert.ok([1, 2, 3, 4].includes(attempt));
const root = resolve(new URL('../..', import.meta.url).pathname);
const artifacts = join(root, 'qa/artifacts/F25');
const output = join(root, `qa/reports/F25/browser-${attempt}.json`);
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
  if(path.endsWith('/reservations')) {
    assert.equal(event.request.method,'POST');
    const body=JSON.parse(event.request.postData), headers=event.request.headers;
    const key=Object.entries(headers).find(([name])=>name.toLowerCase()==='idempotency-key')?.[1];
    assert.match(key,/^[0-9a-f-]{36}$/i);
    postRequests.push({key,body});
    if(postMode==='hold'){heldPost=event;return;}
    if(postMode==='lost') return browser.send('Fetch.failRequest',{requestId:event.requestId,errorReason:'ConnectionClosed'});
    if(postMode==='conflict') return fulfill(event,{error:{code:'SPACE_TIME_CONFLICT'}},409);
    return fulfill(event,{reservationId:'55555555-5555-4555-8555-555555555555',spaceId:space.id,startAt:body.startAt,endAt:body.endAt,status:'CONFIRMED',version:1,warnings:['ORGANIZER_TIME_OVERLAP'],replayed:postMode==='replay'},postMode==='replay'?200:201);
  }
  assert.equal(event.request.method,'GET');
  if(path.endsWith('/timetable')) {
    requestCount++;
    if(statusMode==='error'&&url.searchParams.has('floorId')) return fulfill(event,{error:{code:'SERVICE_NOT_READY'}},503);
    const d=url.searchParams.get('date')??date;
    const at=clock=>new Date(`${d}T${clock}:00+09:00`).toISOString();
    const end=new Date(Date.parse(d+'T00:00:00+09:00')+86400000).toISOString();
    const range=(a,b)=>({startAt:at(a),endAt:at(b)});
    const rows=[space,{...space,id:fixture.spaces[1].id,name:'합성 상담실',type:'CONSULTATION_ROOM'},{...space,id:fixture.spaces[2].id,name:'합성 교육실'}].map(s=>({space:s,operatingIntervals:[{startAt:at('00:00'),endAt:end}],busyIntervals:[{...range('09:00','09:30'),kind:'RESERVED'}],unoccupiedIntervals:[range('00:00','09:00'),{startAt:at('09:30'),endAt:end}]}));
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
  await browser.send('Page.navigate',{url:`http://127.0.0.1:43122/timetable?buildingId=${building.id}&date=${date}&capacity=4&search=1`});await ready();
  if(attempt<3) {
  stage='keyboard-entry-validation-focus-discard';
  await open('10:00',true);assert.ok(await inspect(()=>document.activeElement===document.querySelector('dialog form input:not([type])')));
  stage='whitespace-title-validation';await input('   ');await button('예약하기');await wait(()=>inspect(()=>Boolean(document.querySelector('dialog input[aria-invalid="true"]'))));assert.equal(postRequests.length,0);
  stage='title-entry-and-focus-trap';await input('합성 예약 초안 <script>표시</script>');
  await inspect(()=>document.querySelector('dialog .space-detail-dialog__header button').focus());await key('Tab',true);assert.ok(await inspect(()=>document.querySelector('dialog').contains(document.activeElement)));await key('Tab');assert.ok(await inspect(()=>document.activeElement===document.querySelector('dialog .space-detail-dialog__header button')));
  stage='escape-draft-confirmation';await key('Escape');await wait(()=>inspect(()=>document.querySelector('dialog').textContent.includes('초안을 버릴까요')));await button('계속 작성');assert.ok(await inspect(()=>document.querySelector('dialog form input:not([type])').value.includes('<script>')));
  await discard();assert.ok(await inspect(()=>document.activeElement.classList.contains('timetable-reserve-slot')));
  observations.push({stage,status:'PASS',postRequests:0});
  } else observations.push({reused:'browser-2.json',scope:'keyboard entry, whitespace aria validation, focus trap, Escape draft confirmation, discard and return focus'});
  if(attempt<4) {
  stage='date-time-cross-midnight-and-light-capture';await open('23:30');await select('종료 시간',60);
  await wait(()=>inspect(next=>document.querySelector('dialog').textContent.includes(`다음날 ${next} 00:30 종료`)&&[...document.querySelectorAll('dialog h4')].some(n=>n.textContent===`다음날 ${next}`),extraDate(date)));
  const changed=extraDate(date);
  await inspect(value=>{const node=document.querySelector('dialog input[type="date"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));},changed);
  await wait(()=>inspect(changed=>Boolean([...document.querySelectorAll('dialog h4')].find(n=>n.textContent===changed))&&Boolean(document.querySelector('dialog section[aria-busy="false"]')),changed));
  assert.ok(await inspect(()=>[...document.querySelectorAll('.timetable-table .sr-only')].every(node=>node.getBoundingClientRect().width<=1)));
  await input('합성 야간 예약');await capture('reservation-light-1440.png');await discard();observations.push({stage,status:'PASS',nextDay:changed});
  } else observations.push({reused:'browser-3.json',scope:'date/time change, next-day status, visually hidden calendar labels'});
  stage='conflict-preserves-input-refreshes-status-and-grid';
  substep='conflict-open';await open();
  substep='conflict-title';await input('합성 충돌 유지');
  const controlGeometry=await inspect(()=>[...document.querySelectorAll('dialog .reservation-time-fields select')].map(node=>{const style=getComputedStyle(node),date=document.querySelector('dialog input[type=\"date\"]'),dateStyle=getComputedStyle(date);return {height:node.getBoundingClientRect().height,dateHeight:date.getBoundingClientRect().height,background:style.backgroundColor,dateBackground:dateStyle.backgroundColor,color:style.color,dateColor:dateStyle.color,borderRadius:style.borderRadius,dateBorderRadius:dateStyle.borderRadius};}));
  assert.equal(controlGeometry.length,2);assert.ok(controlGeometry.every(row=>row.height>=44&&row.height===row.dateHeight&&row.background===row.dateBackground&&row.color===row.dateColor&&row.borderRadius===row.dateBorderRadius));
  await capture('reservation-light-1440.png');
  observations.push({stage:'select-style-light-1440',status:'PASS',controls:controlGeometry});
  const before=requestCount;postMode='conflict';
  substep='conflict-submit';await button('예약하기');await wait(()=>inspect(()=>Boolean(document.querySelector('dialog [role="alert"]')?.textContent.includes('선택한 시간'))));
  substep='conflict-refresh';await wait(()=>requestCount>=before+3);await loaded();await ready();assert.equal(await inspect(()=>document.querySelector('dialog form input:not([type])').value),'합성 충돌 유지');observations.push({stage,status:'PASS',refreshRequests:requestCount-before});
  stage='pending-lock-and-success-preserves-filter-scroll';
  await inspect(()=>{const node=document.querySelector('.timetable-scroll');window.__target=Math.max(0,node.scrollHeight-node.clientHeight-10);node.scrollTop=window.__target;});
  const originalUrl=await inspect(()=>location.href);const beforeAsOf=await inspect(()=>document.querySelector('.timetable-page time').dateTime);postMode='hold';
  await button('예약하기');await wait(()=>Boolean(heldPost));assert.ok(await inspect(()=>document.querySelector('dialog fieldset').disabled&&document.querySelector('dialog .space-detail-dialog__header button').disabled));await key('Escape');assert.ok(await inspect(()=>Boolean(document.querySelector('dialog[open]'))));
  const body=JSON.parse(heldPost.request.postData);await fulfill(heldPost,{reservationId:'55555555-5555-4555-8555-555555555555',spaceId:space.id,startAt:body.startAt,endAt:body.endAt,status:'CONFIRMED',version:1,warnings:['ORGANIZER_TIME_OVERLAP'],replayed:false},201);heldPost=null;
  await wait(()=>inspect(()=>!document.querySelector('dialog[open]')&&document.body.textContent.includes('예약이 확정되었습니다.')));await ready();await wait(()=>inspect(before=>document.querySelector('.timetable-page time').dateTime!==before,beforeAsOf));
  assert.equal(await inspect(()=>location.href),originalUrl);const scroll=await inspect(()=>({target:window.__target,actual:document.querySelector('.timetable-scroll').scrollTop}));assert.equal(scroll.actual,scroll.target);assert.ok(await inspect(()=>document.body.textContent.includes('다른 공간의 본인 예약과 시간이 겹칩니다.')));observations.push({stage,status:'PASS',scroll});
  stage='status-failure-distinct-and-recovery';statusMode='error';await open();assert.ok(await inspect(()=>document.querySelector('dialog').textContent.includes('빈 시간으로 간주하지 않습니다.')));assert.ok(await inspect(()=>document.querySelector('dialog button[type="submit"]').disabled));statusMode='normal';await button('현황 새로고침');await loaded();assert.ok(await inspect(()=>!document.querySelector('dialog').textContent.includes('빈 시간으로 간주하지 않습니다.')));await button('예약 닫기');await wait(()=>inspect(()=>!document.querySelector('dialog[open]')));observations.push({stage,status:'PASS'});
  stage='lost-response-same-key-after-midnight';await open();await input('합성 응답 유실');postMode='lost';await button('예약하기');await wait(()=>inspect(()=>Boolean(document.querySelector('dialog [role="alert"]')?.textContent.includes('같은 요청 키'))));const lost=postRequests.at(-1);
  substep='advance-clock-and-explicit-retry';
  await inspect(next=>{
    window.__RealDate=Date;
    const epoch=Date.parse(next+'T00:01:00+09:00');
    window.Date=class extends window.__RealDate {
      constructor(...args){super(...(args.length?args:[epoch]));}
      static now(){return epoch;}
    };
  },extraDate(date));
  postMode='hold';await button('예약하기');await wait(()=>Boolean(heldPost));
  const replayEvidence=await inspect(()=>({noValidate:document.querySelector('dialog form').noValidate,min:document.querySelector('dialog input[type="date"]').min,value:document.querySelector('dialog input[type="date"]').value,rangeUnderflow:document.querySelector('dialog input[type="date"]').validity.rangeUnderflow}));
  assert.ok(replayEvidence.noValidate&&replayEvidence.min===extraDate(date)&&replayEvidence.value<replayEvidence.min&&replayEvidence.rangeUnderflow);
  assert.deepEqual(postRequests.at(-1),lost);
  const replayBody=JSON.parse(heldPost.request.postData);
  await inspect(()=>{window.Date=window.__RealDate;});
  substep='fulfill-original-replay-result';
  await fulfill(heldPost,{reservationId:'55555555-5555-4555-8555-555555555555',spaceId:space.id,startAt:replayBody.startAt,endAt:replayBody.endAt,status:'CONFIRMED',version:1,warnings:[],replayed:true},200);
  heldPost=null;
  await wait(()=>inspect(()=>!document.querySelector('dialog[open]')&&document.body.textContent.includes('예약이 확정되었습니다.')));
  observations.push({stage,status:'PASS',sameKey:true,sameBody:true,replayEvidence});
  stage='actual-account-change-discards-draft';
  substep='prepare-old-account-draft';await ready();await open();await input('이전 합성 회원 초안');
  const sessionBefore=sessionRequests;identity='other';
  substep='broadcast-actual-account-change';
  await inspect(()=>{const channel=new BroadcastChannel('space-hub-auth');channel.postMessage('changed');channel.close();});
  await wait(()=>sessionRequests>sessionBefore);
  await wait(()=>inspect(()=>!document.querySelector('dialog[open]')));
  await ready();await open();
  assert.equal(await inspect(()=>document.querySelector('dialog form input:not([type])').value),'');
  substep='new-account-new-request-key';
  await input('합성 응답 유실');postMode='success';await button('예약하기');
  await wait(()=>inspect(()=>!document.querySelector('dialog[open]')&&document.body.textContent.includes('예약이 확정되었습니다.')));
  assert.notEqual(postRequests.at(-1).key,lost.key);
  observations.push({stage,status:'PASS',differentUserId:true,newRequestKey:true});
  stage='mobile-dark-popup-no-overflow';await pointer('.theme-switch');assert.equal(await inspect(()=>getComputedStyle(document.documentElement).backgroundColor),'rgb(18, 21, 29)');await viewport(390,844,true);await ready();substep='mobile-specific-button';await pointer('.timetable-mobile-reserve button');await loaded();await input('합성 모바일 예약');
  assert.ok(await inspect(()=>{const d=document.querySelector('dialog'),r=d.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&d.scrollWidth<=d.clientWidth&&document.documentElement.scrollWidth<=innerWidth;}));
  const mobileControls=await inspect(()=>[...document.querySelectorAll('dialog .reservation-time-fields select')].map(node=>({height:node.getBoundingClientRect().height,fontSize:getComputedStyle(node).fontSize,background:getComputedStyle(node).backgroundColor})));
  assert.equal(mobileControls.length,2);assert.ok(mobileControls.every(row=>row.height>=44));
  await capture('reservation-dark-390.png');await discard();observations.push({stage,status:'PASS',viewport:390,controls:mobileControls});
  assert.deepEqual(errors,[]);assert.ok(!browser.interceptionError);passed=true;
}catch(error){console.error('F25_BROWSER_FAILED',stage,substep,error.message,error.protocolMessage??'');observations.push({stage,substep,status:'FAIL',failure:error.message,protocolMessage:error.protocolMessage??null});if(browser){observations.push(await inspect(()=>({dialogOpen:Boolean(document.querySelector('dialog[open]')),activeTag:document.activeElement?.tagName,activeClass:document.activeElement?.className,titleLength:document.querySelector('dialog form input:not([type])')?.value.length??null,sectionBusy:document.querySelector('dialog section')?.getAttribute('aria-busy')??null,date:document.querySelector('.discovery-status')?.textContent??null})).catch(()=>({diagnostic:'unavailable'})));await capture(`failure-${attempt}.png`).catch(()=>{});}}
finally{if(browser)await browser.close();writeFileSync(join(artifacts,`diagnostic-${attempt}.json`),JSON.stringify(diagnostics),{mode:0o600});writeFileSync(output,JSON.stringify({attempt,stage,substep,status:passed?'PASS':'FAIL',observations,errors,apiForwarded:0,databaseWrites:0,postRequests:postRequests.length,automaticRetries:0,date:new Date().toISOString()},null,2));}
if(!passed)process.exitCode=1;else console.log('F25 reservation browser PASS',observations.length,'scenarios');
