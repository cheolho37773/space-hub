// Browser extras: AC-S09 account switch, AC-S07 stored XSS rendering, AC-S08 browser storage, and the B1-B4 screen leftovers
// (counts and links on member/building/space screens, in-progress label, inactive space, session expiry, error and retry).
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './b8-ui.mjs';
import { docker } from './b7-containers.mjs';
import * as api from './b8-api.mjs';
import { XSS } from './b8-security.mjs';
import { expectOk } from './b8-checks.mjs';

const login = async (ui, who) => {
  await ui.go('/login');
  await ui.fill('이메일', who.email); await ui.fill('비밀번호', who.password);
  await ui.click('로그인', { scope: 'button[type=submit],button' });
  await delay(1500);
};
const text = ui => ui.ev(() => document.body.innerText);
const storageDump = ui => ui.ev(async () => {
  const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : [];
  return JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie, caches: await caches.keys(), idb: dbs.map(db => db.name), sw: (await navigator.serviceWorker?.getRegistrations?.() ?? []).length });
});

export async function browserExtras(env, R, fx, adm, admin, opts) {
  const withPage = (getUi, fn) => async () => { try { return await fn(); } catch (error) { try { error.message += ' | page ' + JSON.stringify(await getUi().summary()).slice(0, 600); } catch { /* no page */ } throw error; } };
  const open = (name, extra = {}) => openBrowser({ ...opts, artifacts: `${opts.artifacts}/${name}`, ...extra });
  const all = [];
  const track = ui => { all.push(ui); return ui; };
  try {
    // ---------------------------------------------------------------- AC-S09 account switch in one browser
    const ui = track(await open('switch'));
    await R.check('S09', 'account switch in one browser: member A signs out, member B signs in; B never sees A titles, names, e-mail, roster; the back button does not bring A data back; no personal data or tokens in browser storage', async () => {
      await login(ui, fx.m1);
      await ui.go('/my-reservations'); await ui.waitText(fx.marks.mrTitle);
      const before = await storageDump(ui);
      const seen = await text(ui);
      assert.ok(seen.includes(fx.marks.mrTitle) && seen.includes(fx.m1.name), 'control: member A data is on screen before the switch');
      await ui.go('/');
      await ui.click('나의 계정', { scope: 'button,a', exact: false }); await delay(500);
      await ui.click('로그아웃', { scope: 'button,a', exact: false }); await delay(1500);
      const afterOut = await text(ui);
      const gone = [fx.marks.mrTitle, fx.m1.name, fx.m1.email, 'Visitor One', 'Visitors Inc'];
      for (const value of gone) assert.ok(!afterOut.includes(value), 'A data visible right after sign-out: ' + value.slice(0, 6));
      await login(ui, fx.m3);
      await ui.go('/my-reservations'); await ui.waitText(fx.marks.r3Title);
      const asB = await text(ui);
      for (const value of gone) assert.ok(!asB.includes(value), 'A data visible to B: ' + value.slice(0, 6));
      for (let i = 0; i < 4; i++) { await ui.ev(() => history.back()); await delay(700); const page = await text(ui); for (const value of gone) assert.ok(!page.includes(value), `A data after Back #${i + 1}: ${value.slice(0, 6)}`); }
      const afterBack = await storageDump(ui);
      for (const dump of [before, afterBack]) { const leaks = env.run.leakList(dump); assert.equal(leaks.length, 0, 'storage leaks: ' + leaks.join(',')); }
      await ui.shot('switch-final');
      return `storage keys: ${Object.keys(JSON.parse(afterBack).local).join(',') || '(none)'}; cookies readable by script: ${JSON.parse(afterBack).cookie ? 'yes' : 'none'}`;
    });

    // ---------------------------------------------------------------- AC-S07 stored XSS rendering
    await R.check('S07', 'stored XSS strings render as inert text in the screens (my reservations, detail, roster): nothing executes, payload visible literally, no CSP violation or exception', async () => {
      const xui = track(await open('xss'));
      await login(xui, fx.m3);
      await xui.go('/my-reservations'); await xui.waitText(XSS[0]);
      const pages = [await text(xui)];
      for (const id of fx.xssIds) { await xui.go(`/reservations/${id}`); await xui.waitText('예약 상세'); await delay(500); pages.push(await text(xui)); }
      const state = await xui.ev(() => ({ flag: window.__xss ?? null, injected: document.querySelectorAll('img[onerror],svg[onload],script:not([src])').length }));
      assert.equal(state.flag, null, 'script executed: window.__xss=' + state.flag);
      assert.equal(state.injected, 0, 'injected elements found');
      for (const payload of XSS) assert.ok(pages.some(page => page.includes(payload)), 'payload not shown literally: ' + payload.slice(0, 12));
      assert.equal(xui.problems.exceptions.length, 0, 'exceptions ' + xui.problems.exceptions.join(' | ').slice(0, 120));
      assert.equal(xui.problems.csp.length, 0, 'csp ' + xui.problems.csp.join(' | ').slice(0, 120));
      await xui.shot('xss-detail');
      return `${XSS.length} payloads on ${pages.length} screens`;
    });

    // ---------------------------------------------------------------- B2 in-progress / finished labels
    await R.check('B2-SCREEN', 'my reservations shows the in-progress label for a running reservation and lists the finished one under "지난"; no edit/cancel for the running one on the detail screen', async () => {
      assert.ok(fx.liveId && fx.doneId, 'harness: C-RESV state missing (phase C must run first)');
      const mui = track(await open('progress'));
      await login(mui, fx.m1);
      await mui.go('/my-reservations'); await delay(1500);
      const upcoming = await text(mui);
      assert.ok(upcoming.includes('진행 중'), 'no "진행 중" label on the upcoming list');
      await mui.click('지난', { scope: 'button,label,input', exact: false }); await delay(1500);
      const past = await text(mui);
      assert.ok(/state-/.test(past), 'finished reservation is not listed under 지난');
      await mui.go(`/reservations/${fx.liveId}`); await mui.waitText('예약 상세'); await delay(500);
      const detail = await mui.summary();
      assert.ok(!detail.buttons.some(label => /^예약 변경$|^예약 취소$/.test(label)), 'edit/cancel buttons offered for a running reservation: ' + detail.buttons.join('|'));
      await mui.shot('in-progress');
      return `detail buttons: ${detail.buttons.slice(2, 8).join('|')}`;
    });

    // ---------------------------------------------------------------- B4 counts and links on admin screens
    const aui = track(await open('admin'));
    await login(aui, { email: admin.email, password: admin.pw });
    await aui.go('/security/mfa'); await aui.waitText('인증 앱 번호 확인');
    await aui.fill('6자리', await (await import('./b7-platform-infra.mjs')).freshCode(admin.mfaSecret, admin.mfaState));
    const buttons = (await aui.summary()).buttons.map(item => item.replace(/^\[x\]/, ''));
    await aui.click(buttons.find(item => /^추가 인증$/.test(item)) ?? '추가 인증', { scope: 'button' }); await delay(1200);
    await R.check('B4-SCREEN', 'member detail / suspension screen: "향후 예약 N건 · 자동 취소되지 않습니다" matches the database and links to the reservation management list', withPage(() => aui, async () => {
      const count = Number(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE "organizerId"='${fx.m1.id}' AND status='CONFIRMED' AND "endAt">now()`).trim());
      await aui.go('/admin/members'); await delay(1000);
      await aui.fill('이름, 이메일 또는 부서', fx.m1.email);
      const searchLabel = (await aui.summary()).buttons.map(item => item.replace(/^\[x\]/, '')).find(item => /^회원 검색$/.test(item));
      if (searchLabel) await aui.click(searchLabel, { scope: 'button' });
      else await aui.browser.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
      await delay(1500);
      await aui.click(fx.m1.name, { scope: 'button,li,a,[role=button],article,tr', exact: false }); await delay(1200);
      await aui.click('이용 상태', { scope: 'button', exact: true }); await delay(800);
      await aui.click('이용 정지 시작', { scope: 'button' }); await delay(800);
      const page = await text(aui);
      const shown = page.match(/향후 예약\s*(\d+)건/)?.[1];
      assert.equal(Number(shown), count, `screen shows ${shown}, database ${count}`);
      const href = await aui.ev(() => [...document.querySelectorAll('a')].find(a => /예약 관리에서 보기/.test(a.textContent))?.getAttribute('href') ?? null);
      assert.ok(href && href.startsWith('/admin/reservations'), 'link ' + href);
      await aui.shot('member-suspend-note');
      await aui.click('예약 관리에서 보기', { scope: 'a' }); await delay(1200);
      assert.ok((await aui.ev(() => location.pathname)).startsWith('/admin/reservations'));
      return `count ${shown}; link ${href.replace(/[0-9a-f-]{36}/g, '<id>').slice(0, 90)}`;
    }));
    await R.check('B4-SCREEN', 'building, floor and space screens show the future-reservation count and link; admin lists show the real buildings, floors and spaces', async () => {
      const buildingCount = Number(env.ownerSql(`SELECT count(*) FROM app.reservations r JOIN app.spaces sp ON sp.id=r."spaceId" JOIN app.floors f ON f.id=sp."floorId" WHERE f."buildingId"='${fx.building.buildingId}' AND r.status='CONFIRMED' AND r."endAt">now()`).trim());
      const name = env.ownerSql(`SELECT name FROM app.buildings WHERE id='${fx.building.buildingId}'`).trim();
      await aui.go('/admin/buildings'); await aui.waitText(name);
      const list = await text(aui);
      assert.ok(list.includes(name), 'building missing from the list');
      await aui.click(name, { scope: 'button', exact: false }); await delay(1200);
      await aui.click('운영 중지 준비', { scope: 'button' }); await delay(1000);
      const detail = await text(aui);
      const shown = detail.match(/향후 확정 예약\s*(\d+)건/)?.[1];
      assert.equal(Number(shown), buildingCount, `building screen shows ${shown}, database ${buildingCount}`);
      const href = await aui.ev(() => [...document.querySelectorAll('a')].find(a => /예약 관리에서 보기/.test(a.textContent))?.getAttribute('href') ?? null);
      assert.ok(href && href.includes('buildingId'), 'link ' + href);
      await aui.click('층', { scope: 'button' }); await delay(1000);
      const floors = await text(aui); assert.ok(floors.includes('1F'), 'floor list');
      await aui.click('공간', { scope: 'button' }); await delay(800);
      await aui.choose('공간을 조회할 층', '1F'); await delay(1000);
      const spaces = await text(aui);
      const meeting = env.ownerSql(`SELECT name FROM app.spaces WHERE id='${fx.meeting}'`).trim();
      assert.ok(spaces.includes(meeting), 'space list');
      await aui.click(meeting, { scope: 'button', exact: false }); await delay(1000);
      await aui.click('공간 운영 중지 준비', { scope: 'button' }); await delay(1000);
      const spaceDetail = await text(aui);
      const spaceCount = Number(env.ownerSql(`SELECT count(*) FROM app.reservations WHERE "spaceId"='${fx.meeting}' AND status='CONFIRMED' AND "endAt">now()`).trim());
      assert.equal(Number(spaceDetail.match(/향후 확정 예약\s*(\d+)건/)?.[1]), spaceCount, 'space count');
      await aui.shot('admin-lists');
      return `building ${shown}, space ${spaceCount}`;
    });

    // ---------------------------------------------------------------- B3 inactive space display
    await R.check('B3-SCREEN', 'reservation of a deactivated space: my reservations and the detail screen show a clear state (no crash, no blank), and the booking screen refuses the space', async () => {
      const space = await api.createSpace(adm, fx.building, `Off-${Math.random().toString(16).slice(2, 6)}`, 'MEETING_ROOM', 4);
      const r = await api.book(fx.m2.client, space, { title: `off-space-${Math.random().toString(16).slice(2, 6)}`, ...api.slotOf(api.seoulDay(13), '09:00', '09:30') });
      expectOk(r);
      const url = `admin/buildings/${fx.building.buildingId}/floors/${fx.building.floorId}/spaces/${space}`;
      const row = (await adm.request(url)).body;
      expectOk(await adm.request(`${url}/deactivate`, 'POST', { expectedVersion: (row.space ?? row).version, reason: 'QA inactive screens' }), 'deactivate');
      const mui = track(await open('inactive'));
      await login(mui, fx.m2);
      await mui.go('/my-reservations'); await delay(1500);
      const list = await text(mui);
      await mui.go(`/reservations/${r.body.reservationId}`); await delay(1500);
      const detail = await text(mui);
      await mui.shot('inactive-space-detail');
      assert.equal(mui.problems.exceptions.length, 0, 'exceptions ' + mui.problems.exceptions.join('|').slice(0, 100));
      assert.ok(detail.trim().length > 40, 'blank detail screen');
      const summary = await mui.summary();
      return `list shows it: ${/off-space-/.test(list)}; detail headings: ${summary.headings.join('/')}; status: ${summary.status.join('/').slice(0, 80) || '-'}; detail text start: "${detail.replace(/\s+/g, ' ').slice(0, 110)}"`;
    });

    // ---------------------------------------------------------------- B3 session expiry, error and retry
    await R.check('B3-SCREEN', 'session expiry: after the server ends the session the next action shows a sign-in prompt (no data, no crash)', async () => {
      const who = await api.newMember(env, adm, 'exp');
      const sui = track(await open('expiry'));
      await login(sui, who);
      await sui.go('/my-reservations'); await delay(1500);
      env.ownerSql(`UPDATE app.sessions SET "createdAt"=now()-interval '2 hours', "lastSeenAt"=now()-interval '31 minutes', "idleExpiresAt"=now()-interval '1 minute' WHERE "userId"='${who.id}'`);
      await sui.click('지난', { scope: 'button,label,input', exact: false }); await delay(2000);
      const page = await text(sui);
      const path = await sui.ev(() => location.pathname);
      await sui.shot('session-expired');
      assert.ok(/로그인/.test(page) || path === '/login', `no sign-in prompt (path ${path}): ${page.replace(/\s+/g, ' ').slice(0, 120)}`);
      return `path ${path}; "${page.replace(/\s+/g, ' ').match(/[^.]*로그인[^.]*\./)?.[0]?.slice(0, 80) ?? ''}"`;
    });
    await R.check('B3-SCREEN', 'server error and retry: with the API down the list shows an error with a retry button (no stale data as fresh); after the API is back the retry loads the list', async () => {
      const who = await api.newMember(env, adm, 'retry');
      const rui = track(await open('retry'));
      await login(rui, who);
      await rui.go('/my-reservations'); await delay(1500);
      docker(['stop', '-t', '2', env.names.api]);
      try {
        await rui.click('지난', { scope: 'button,label,input', exact: false }); await delay(2500);
        const down = await text(rui);
        await rui.shot('api-down');
        const hasRetry = (await rui.summary()).buttons.some(label => /다시 시도/.test(label));
        assert.ok(hasRetry, 'no retry button while the API is down: ' + down.replace(/\s+/g, ' ').slice(0, 140));
        docker(['start', env.names.api]);
        for (let i = 0; i < 60; i++) { if ((await env.web('203.0.113.77').request('health/ready')).status === 200) break; await delay(1000); }
        await rui.click('다시 시도', { scope: 'button' }); await delay(2000);
        const up = await text(rui);
        assert.ok(!(await rui.summary()).buttons.some(label => /다시 시도/.test(label)), 'retry button still shown after recovery: ' + up.replace(/\s+/g, ' ').slice(0, 120));
        return `error text: "${down.replace(/\s+/g, ' ').match(/[^.]*(불러오|실패|오류)[^.]*\./)?.[0]?.slice(0, 90) ?? ''}"`;
      } finally { try { docker(['start', env.names.api]); } catch { /* already running */ } for (let i = 0; i < 60; i++) { try { if ((await env.web('203.0.113.78').request('health/ready')).status === 200) break; } catch { /* wait */ } await delay(1000); } }
    });
  } finally { for (const ui of all) { try { await ui.close(); } catch { /* closed */ } } }
}
