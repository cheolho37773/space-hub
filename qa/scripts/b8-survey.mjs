// B8 part 2 screen survey on the held environment (b8-release-check.mjs --phase A,S --hold).
// Usage: node qa/scripts/b8-survey.mjs [--cfg 1440-light,390-dark] [--part pub,member,long,empty,pending,admin,onboard,states,dialogs] [--seed]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { attachEnvironment, LOG_DIR } from './lib/b8-env.mjs';
import * as api from './lib/b8-api.mjs';
import { freshCode } from './lib/b7-platform-infra.mjs';
import { surveyData } from './lib/b8-survey-data.mjs';
import { CONFIGS, openPersona, setMode, visit, record, loginUi } from './lib/b8-survey.mjs';
import { runOnboarding, runStates, runDialogs } from './lib/b8-survey2.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] ?? true); };
const cfgs = CONFIGS.filter(c => !arg('cfg') || arg('cfg').split(',').includes(c.name));
const parts = new Set((arg('part') ?? 'pub,member,long,empty,pending,admin,onboard,states,dialogs').split(','));
const env = attachEnvironment();
const hold = JSON.parse(readFileSync(join(LOG_DIR, 'hold-state.json'), 'utf8'));
const admin = { ...hold.admin, mfaState: { lastStep: Math.floor(Date.now() / 30000) } };
api.resetThrottles(env);
const adm = await api.adminSession(env, admin);
const fx = { building: hold.fixtureBuilding, ...Object.fromEntries(['m1', 'm2', 'm3'].map(k => [k, hold.members[k]])) };
for (const k of ['m1', 'm2', 'm3']) { fx[k].id = api.memberId(env, fx[k]); fx[k].client = await api.memberSession(env, fx[k]); }
const dataFile = join(LOG_DIR, 'survey-data.json');
fx.meeting = env.ownerSql(`SELECT s.id FROM app.spaces s JOIN app.floors f ON f.id=s."floorId" WHERE f."buildingId"='${fx.building.buildingId}' AND s.type='MEETING_ROOM' ORDER BY s."createdAt" LIMIT 1`).trim();
let data;
if (existsSync(dataFile) && !arg('seed')) data = JSON.parse(readFileSync(dataFile, 'utf8'));
else {
  data = await surveyData(env, adm, fx);
  const ids = q => env.ownerSql(q).trim().split('\n');
  data.r1 = ids(`SELECT id FROM app.reservations WHERE "organizerId"='${fx.m1.id}' AND status='CONFIRMED' AND "spaceId" IN (SELECT id FROM app.spaces WHERE type='MEETING_ROOM') AND title NOT LIKE '%sample%' ORDER BY "createdAt" LIMIT 1`)[0];
  data.r2 = ids(`SELECT id FROM app.reservations WHERE "organizerId"='${fx.m1.id}' AND "spaceId" IN (SELECT id FROM app.spaces WHERE type='CONSULTATION_ROOM') ORDER BY "createdAt" LIMIT 1`)[0];
  data.r3 = ids(`SELECT id FROM app.reservations WHERE "organizerId"='${fx.m3.id}' ORDER BY "createdAt" LIMIT 1`)[0];
  data.fxBuildingName = env.ownerSql(`SELECT name FROM app.buildings WHERE id='${fx.building.buildingId}'`).trim();
  writeFileSync(dataFile, JSON.stringify(data), { mode: 0o600 });
}
console.log('seed notes:', data.notes);
const ghost = randomUUID();
const ctxs = { env, adm, admin, fx, data, hold, ghost };

for (const cfg of cfgs) {
  console.log(new Date().toISOString().slice(11, 19), 'config', cfg.name);
  api.resetThrottles(env);

  if (parts.has('pub')) {
    const c = await openPersona(env, cfg, 'public');
    for (const [id, path] of [['home', '/'], ['login', '/login'], ['forgot-password', '/forgot-password'], ['signup', '/signup'], ['signup-complete', '/signup-complete'], ['status', '/status'], ['privacy', '/privacy'],
      ['google-failed', '/auth/google/failed'], ['google-complete', '/auth/google/complete'], ['signup-google', '/signup/google'], ['password-change-required', '/password-change-required'],
      ['account-status', '/account-status'], ['protected-account', '/account'], ['protected-admin', '/admin/members'], ['protected-mfa', '/security/mfa'], ['reservation-anon', `/reservations/${ghost}`], ['not-found', '/no-such-page']]) await visit(c, 'pub-' + id, path);
    await visit(c, 'pub-login', '/login', { state: 'wrong-password', before: async ui => { await ui.fill('이메일', 'nobody@example.com'); await ui.fill('비밀번호', 'Wrong-Passw0rd-x'); await ui.click('로그인', { scope: 'button[type=submit],button' }); await delay(1500); } });
    await visit(c, 'pub-signup', '/signup', { state: 'empty-submit', before: async ui => { await ui.click('가입 신청', { scope: 'button[type=submit],button', exact: false }); } });
    await visit(c, 'pub-forgot-password', '/forgot-password', { state: 'submitted', before: async ui => { await ui.fill('이메일', 'nobody@example.com'); await ui.click('요청', { scope: 'button[type=submit],button', exact: false }); await delay(1200); } });
    await c.ui.close();
  }

  if (parts.has('member')) {
    const c = await openPersona(env, cfg, 'member');
    await loginUi(c.ui, fx.m1);
    for (const [id, path] of [['home', '/'], ['spaces', '/spaces'], ['timetable', '/timetable'], ['buildings', '/buildings'], ['my-reservations', '/my-reservations'], ['reservation-public', `/reservations/${data.r1}`], ['reservation-counseling', `/reservations/${data.r2}`],
      ['reservation-running', `/reservations/${data.live}`], ['reservation-finished', `/reservations/${data.done}`], ['reservation-cancelled', `/reservations/${data.cancelled}`], ['reservation-summary-only', `/reservations/${data.r3}`], ['reservation-not-found', `/reservations/${ghost}`],
      ['account', '/account'], ['account-password', '/account/password'], ['login-methods', '/security/login-methods'], ['login-methods-complete', '/security/login-methods/complete'], ['privacy', '/privacy'], ['status', '/status'], ['account-status-active', '/account-status'],
      ['forbidden-admin-members', '/admin/members'], ['forbidden-admin-reservations', '/admin/reservations'], ['not-found', '/no-such-page']]) await visit(c, 'member-' + id, path);
    for (const tab of ['지난', '취소', '전체']) await visit(c, 'member-my-reservations', '/my-reservations', { state: 'tab-' + tab, walk: false, before: async ui => { await ui.click(tab, { scope: 'button,label,input', exact: false }); await delay(900); } });
    await visit(c, 'member-home', '/', { state: 'account-menu-open', walk: false, before: async ui => { await ui.click('나의 계정', { scope: 'button', exact: false }); await delay(500); } });
    if (cfg.mobile) await visit(c, 'member-home', '/', { state: 'nav-menu-open', walk: false, before: async ui => { await ui.click('메뉴 열기', { scope: 'button' }); await delay(500); } });
    await c.ui.close();
  }

  if (parts.has('long')) {
    const c = await openPersona(env, cfg, 'long');
    await loginUi(c.ui, data.long);
    for (const [id, path] of [['my-reservations', '/my-reservations'], ['reservation', `/reservations/${data.longReservation}`], ['account', '/account'], ['buildings', '/buildings'], ['timetable', '/timetable'], ['spaces', '/spaces']]) await visit(c, 'long-' + id, path);
    await c.ui.close();
  }
  if (parts.has('empty')) {
    const c = await openPersona(env, cfg, 'empty');
    await loginUi(c.ui, data.empty);
    await visit(c, 'empty-my-reservations', '/my-reservations');
    await visit(c, 'empty-my-reservations', '/my-reservations', { state: 'tab-past', walk: false, before: async ui => { await ui.click('지난', { scope: 'button,label,input', exact: false }); await delay(900); } });
    await c.ui.close();
  }
  if (parts.has('pending')) {
    for (const [name, who] of [['pending', data.pending], ['rejected', data.rejected]]) {
      const c = await openPersona(env, cfg, name);
      await loginUi(c.ui, who); await delay(800);
      await record(c, `${name}-after-login`, 'default');
      await visit(c, `${name}-account-status`, '/account-status');
      await c.ui.close();
    }
  }

  if (parts.has('admin')) {
    const c = await openPersona(env, cfg, 'admin');
    await loginUi(c.ui, admin);
    await visit(c, 'admin-mfa-verify', '/security/mfa');
    await c.ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState));
    await c.ui.click('추가 인증', { scope: 'button', exact: true }); await delay(1500);
    const searchAll = async ui => { await ui.fill('이름, 이메일 또는 부서', ' '); await ui.click('회원 검색', { scope: 'button' }); await delay(1200); };
    for (const [id, path] of [['home', '/'], ['buildings', '/admin/buildings'], ['reservations', '/admin/reservations'], ['space-blocks', '/admin/space-blocks'], ['slack', '/admin/slack'], ['members', '/admin/members'],
      ['applications', '/admin/membership-applications'], ['password-resets', '/admin/password-reset-requests'], ['mfa-enrolled', '/security/mfa'], ['mfa-recover', '/security/mfa/recover'], ['recovery-codes', '/security/recovery-codes'],
      ['account', '/account'], ['login-methods', '/security/login-methods'], ['timetable', '/timetable'], ['public-buildings', '/buildings'], ['spaces', '/spaces']]) await visit(c, 'admin-' + id, path);
    await visit(c, 'admin-members', '/admin/members', { state: 'list-and-detail', before: async ui => { await ui.fill('이름, 이메일 또는 부서', data.long.name.slice(0, 12)); await ui.click('회원 검색', { scope: 'button' }); await delay(1200); await ui.click(data.long.name.slice(0, 12), { scope: 'button', exact: false }); await delay(1200); } });
    await visit(c, 'admin-members', '/admin/members', { state: 'status-tab', walk: false, before: async ui => { await ui.fill('이름, 이메일 또는 부서', fx.m1.email); await ui.click('회원 검색', { scope: 'button' }); await delay(1200); await ui.click(fx.m1.name, { scope: 'button', exact: false }); await delay(900); await ui.click('이용 상태', { scope: 'button', exact: true }); await delay(800); } });
    await visit(c, 'admin-members', '/admin/members', { state: 'no-result', walk: false, before: async ui => { await ui.fill('이름, 이메일 또는 부서', 'zzzz-no-such-person'); await ui.click('회원 검색', { scope: 'button' }); await delay(1200); } });
    await visit(c, 'admin-applications', '/admin/membership-applications', { state: 'detail', walk: false, before: async ui => { await ui.click(data.pending.name.slice(0, 8), { scope: 'button,li,article,tr,a', exact: false }); await delay(1200); } });
    await visit(c, 'admin-buildings', '/admin/buildings', { state: 'detail-long', walk: false, before: async ui => { await ui.click(data.longBuildingName.slice(0, 20), { scope: 'button', exact: false }); await delay(1200); } });
    await visit(c, 'admin-buildings', '/admin/buildings', { state: 'deactivate-prep', walk: false, before: async ui => { await ui.click(data.fxBuildingName, { scope: 'button', exact: false }); await delay(1000); await ui.click('운영 중지 준비', { scope: 'button' }); await delay(800); } });
    await visit(c, 'admin-reservations', '/admin/reservations', { state: 'no-result', walk: false, before: async ui => { await ui.fill('검색', 'zzzz-no-such-title'); await ui.click('검색', { scope: 'button', exact: true }).catch(() => {}); await delay(1200); } });
    await visit(c, 'admin-reservations', '/admin/reservations', { state: 'long-text', walk: false, before: async ui => { await ui.fill('검색', data.long.name.slice(0, 12)); await ui.click('검색', { scope: 'button', exact: true }).catch(() => {}); await delay(1200); } });
    if (parts.has('states')) { await runStates(ctxs, cfg, c, 'admin'); }
    if (parts.has('dialogs')) { await runDialogs(ctxs, cfg, c, 'admin'); }
    await c.ui.close();
  }

  if (parts.has('states') || parts.has('dialogs')) {
    const c = await openPersona(env, cfg, 'member2');
    await loginUi(c.ui, fx.m1);
    if (parts.has('states')) await runStates(ctxs, cfg, c, 'member');
    if (parts.has('dialogs')) await runDialogs(ctxs, cfg, c, 'member');
    await c.ui.close();
  }
  if (parts.has('onboard')) await runOnboarding(ctxs, cfg);
}
console.log('survey done');
