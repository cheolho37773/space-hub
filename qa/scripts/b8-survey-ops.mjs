// B8 round 2: operator and rarely reached screens that the first survey did not cover (see runs.md coverage table).
// Usage: node qa/scripts/b8-survey-ops.mjs [--cfg 1440-light,...] [--only prefix]
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareSurvey } from './lib/b8-survey-prelude.mjs';
import { freshCode } from './lib/b7-platform-infra.mjs';
import { fakeIdentity } from './lib/b8-env.mjs';
import { CONFIGS, openPersona, record, loginUi, ROWS, setMode } from './lib/b8-survey.mjs';
import { dialogProbe } from './lib/b8-survey2.mjs';
import * as api from './lib/b8-api.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] ?? true); };
const only = arg('only')?.split(',') ?? null;
const wants = id => !only || only.some(prefix => id.startsWith(prefix));
const S = await prepareSurvey();
const { env, adm, admin, fx, data, hold } = S;
const focusClick = (selector, text) => ui => ui.ev((selector, text) => {
  const node = [...document.querySelectorAll(selector)].find(n => n.getClientRects().length > 0 && (!text || (n.getAttribute('aria-label') || n.textContent).includes(text)));
  if (!node) throw new Error('no element ' + selector + ' ' + (text ?? ''));
  node.focus(); node.click();
}, selector, text);
const buttons = ui => ui.summary().then(s => s.buttons.map(b => b.replace(/^\[x\]/, '')).slice(0, 40).join(' | ')).catch(() => '?');

// admin writes and confirmations need an MFA confirmation younger than 5 minutes: confirm again when the last one is older than 2 minutes
let lastMfa = 0;
async function fresh(c) {
  if (c.persona !== 'ops-admin' || Date.now() - lastMfa < 120000) return;
  await c.ui.go('/security/mfa'); await delay(1000);
  await c.ui.fill('현재 비밀번호', admin.pw);
  await c.ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState));
  await c.ui.click('중요 작업 재인증', { scope: 'button', exact: true }); await delay(1800);
  lastMfa = Date.now();
}
// one stage = navigate/act, then record the screen; failures are logged with the visible buttons so the script can be corrected
async function stage(c, id, state, fn, { walk = false } = {}) {
  if (!wants(id)) return;
  try { await fresh(c); await fn(c.ui); await delay(700); await record(c, id, state, { walk }); }
  catch (error) { appendFileSync(ROWS, JSON.stringify({ cfg: c.cfg.name, persona: c.persona, id, state, error: error.message.slice(0, 160), buttons: (await buttons(c.ui)).slice(0, 600), fields: (await c.ui.summary().catch(() => ({ fields: [] }))).fields.join(' | ').slice(0, 300) }) + '\n'); }
}
const go = (ui, path) => async () => { await ui.go(path); await delay(1300); };

const day = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.r1}'`).trim();
const longDay = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.longReservation}'`).trim();
const resetPersons = [];
const mkReset = async who => { const c = env.web(api.nextIp()); await c.request('auth/session'); return c.request('auth/password-reset-requests', 'POST', { email: who.email }); };

for (const cfg of CONFIGS.filter(c => !arg('cfg') || arg('cfg').split(',').includes(c.name))) {
  api.resetThrottles(env);
  // data that must exist per run: pending applicants, reset requests
  const pend = api.person(env, 'ops'); await api.signup(env, pend);
  const pendLong = api.person(env, 'opl'); pendLong.name = env.run.remember(`Applicant ${'W'.repeat(80)}`, 'personal'); await api.signup(env, pendLong);
  await mkReset(fx.m2); await mkReset(data.long);

  // ------------------------------------------------------------------ operator
  let c = await openPersona(env, cfg, 'ops-admin');
  await loginUi(c.ui, admin);
  await c.ui.go('/security/mfa'); await c.ui.waitText('인증 앱 번호 확인');
  await c.ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState));
  await c.ui.click('추가 인증', { scope: 'button', exact: true }); await delay(1500); lastMfa = Date.now();
  const ui = c.ui;
  const pickBuilding = name => async () => { await go(ui, '/admin/buildings')(); await ui.click(name.slice(0, 20), { scope: 'button', exact: false }); await delay(1000); };
  const tab = label => async () => { await ui.click(label, { scope: 'button', exact: true }); await delay(900); };

  for (const [tag, name] of [['long', data.longBuildingName], ['short', data.fxBuildingName]]) {
    await stage(c, 'ops-building-floors', tag, async () => { await pickBuilding(name)(); await tab('층')(); });
    await stage(c, 'ops-building-spaces', tag, async () => { await pickBuilding(name)(); await tab('공간')(); });
    await stage(c, 'ops-building-hours', tag, async () => { await pickBuilding(name)(); await tab('운영 시간·휴무')(); });
    await stage(c, 'ops-building-history', tag, async () => { await pickBuilding(name)(); await tab('변경 이력')(); });
  }
  await stage(c, 'ops-floor-detail', 'long', async () => { await pickBuilding(data.longBuildingName)(); await tab('층')(); await ui.click('1F', { scope: 'button', exact: false }); await delay(1000); });
  await stage(c, 'ops-space-detail', 'long', async () => { await pickBuilding(data.longBuildingName)(); await tab('공간')(); await ui.choose('공간을 조회할 층', '1F'); await delay(1000); await ui.click(data.longSpaceName.slice(0, 16), { scope: 'button', exact: false }); await delay(1000); });
  for (const [tag, name] of [['long', data.longBuildingName], ['short', data.fxBuildingName]]) {
    await stage(c, 'ops-building-delete-page', tag, async () => { await pickBuilding(name)(); });
    if (wants('ops-delete-building')) { try { await fresh(c); await pickBuilding(name)(); await dialogProbe(c, 'ops-delete-building-' + tag, focusClick('button', '건물 삭제')); } catch (e) { appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'ops-delete-building-' + tag, error: e.message.slice(0, 140), buttons: (await buttons(ui)).slice(0, 500) }) + '\n'); } }
  }
  if (wants('ops-delete-floor')) { try { await fresh(c); await pickBuilding(data.longBuildingName)(); await tab('층')(); await ui.click('1F', { scope: 'button', exact: false }); await delay(900); await dialogProbe(c, 'ops-delete-floor', focusClick('button', '층 삭제')); } catch (e) { appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'ops-delete-floor', error: e.message.slice(0, 140), buttons: (await buttons(ui)).slice(0, 500) }) + '\n'); } }
  if (wants('ops-delete-space')) { try { await fresh(c); await pickBuilding(data.longBuildingName)(); await tab('공간')(); await ui.choose('공간을 조회할 층', '1F'); await delay(1000); await ui.click(data.longSpaceName.slice(0, 16), { scope: 'button', exact: false }); await delay(900); await dialogProbe(c, 'ops-delete-space', focusClick('button', '공간 삭제')); } catch (e) { appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'ops-delete-space', error: e.message.slice(0, 140), buttons: (await buttons(ui)).slice(0, 500) }) + '\n'); } }

  // reservations list with rows + cancel dialog
  for (const [tag, name, d] of [['long', data.longBuildingName, longDay], ['short', data.fxBuildingName, day]]) {
    const list = async () => { await go(ui, '/admin/reservations')(); await ui.choose('건물', name); await delay(700); await ui.setDate('시작일', d); await ui.setDate('종료일', d); await ui.click('조회', { scope: 'button', exact: true }); await delay(1800); };
    await stage(c, 'ops-reservations-rows', tag, list, { walk: true });
    if (wants('ops-reservations-cancel')) { try { await fresh(c); await list(); await dialogProbe(c, 'ops-reservations-cancel-' + tag, focusClick('button', '운영자 취소')); } catch (e) { appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'ops-reservations-cancel-' + tag, error: e.message.slice(0, 140), buttons: (await buttons(ui)).slice(0, 500) }) + '\n'); } }
  }
  // space blocks: form, preview with conflicts, confirm state (nothing is created)
  await stage(c, 'ops-block-form', 'empty', go(ui, '/admin/space-blocks'), { walk: true });
  await stage(c, 'ops-block-preview', 'long', async () => {
    await fresh(c);
    await go(ui, '/admin/space-blocks')(); await ui.choose('건물', data.longBuildingName); await delay(900);
    await ui.check(data.longSpaceName.slice(0, 16));
    await ui.setDate('시작 날짜', longDay); await ui.select('시작 시각', '09:00'); await ui.setDate('종료 날짜', longDay); await ui.select('종료 시각', '11:00');
    await ui.fill('차단 사유', 'Survey block reason, not created');
    await ui.click('미리보기', { scope: 'button' }); await delay(1800);
  });
  await stage(c, 'ops-block-preview', 'confirm-checked', async () => { await ui.check('운영자 취소됩니다'); });
  await stage(c, 'ops-block-list', 'default', go(ui, '/admin/space-blocks'));
  // Slack: channel confirm + test message dialog
  await stage(c, 'ops-slack-channel-confirm', 'long', async () => {
    await go(ui, '/admin/slack')(); await ui.fill('채널 ID', 'CQAB8PUBLIC1', { nth: 2 });
    await ui.ev(index => { const input = document.querySelectorAll('input[placeholder="C0123ABCD"]')[index]; [...input.closest('.slack-channel-input').querySelectorAll('button')].find(b => b.textContent.trim() === '확인').click(); }, 2); await delay(1500);
  });
  if (wants('ops-slack-test')) { try { await fresh(c); await go(ui, '/admin/slack')(); await dialogProbe(c, 'ops-slack-test', focusClick('button', '테스트 발송')); } catch (e) { appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'ops-slack-test', error: e.message.slice(0, 140), buttons: (await buttons(ui)).slice(0, 500) }) + '\n'); } }
  // members: suspend and role panels (typed, not applied)
  const member = who => async () => { await go(ui, '/admin/members')(); await ui.fill('이름, 이메일 또는 부서', who.email); await ui.click('회원 검색', { scope: 'button' }); await delay(1300); await ui.click(who.name.slice(0, 14), { scope: 'button', exact: false }); await delay(1000); };
  for (const [tag, who] of [['short', fx.m2], ['long', data.long]]) {
    await stage(c, 'ops-member-suspend', tag, async () => { await member(who)(); await tab('이용 상태')(); await ui.click('이용 정지 시작', { scope: 'button' }); await delay(700); await ui.fill('이용 정지 사유', 'Survey reason text, not applied'); await delay(300); await ui.click('이용 정지 내용 확인', { scope: 'button' }); await delay(800); });
    await stage(c, 'ops-member-role', tag, async () => { await member(who)(); await tab('운영자 권한')(); await delay(500); });
    await stage(c, 'ops-member-role-reason', tag, async () => { await member(who)(); await tab('운영자 권한')(); await ui.click('운영자 지정 시작', { scope: 'button' }); await delay(700); await ui.fill('전체 운영자 지정 사유', 'Survey role reason, not applied'); await delay(300); await ui.click('전체 운영자 지정 내용 확인', { scope: 'button' }); await delay(800); });
  }
  // applications: approve and reject confirmation
  for (const [tag, who] of [['short', pend], ['long', pendLong]]) {
    await stage(c, 'ops-application-approve', tag, async () => { await go(ui, '/admin/membership-applications')(); await ui.click(who.name.slice(0, 14), { scope: 'button,li,article,tr,a', exact: false }); await delay(900); await ui.click('승인 준비', { scope: 'button' }); await delay(800); });
    await stage(c, 'ops-application-reject', tag, async () => { await go(ui, '/admin/membership-applications')(); await ui.click(who.name.slice(0, 14), { scope: 'button,li,article,tr,a', exact: false }); await delay(900); await ui.click('반려 준비', { scope: 'button' }); await delay(800); await ui.fill('반려 사유', 'Survey rejection reason, not applied'); });
  }
  // password reset request list and detail
  await stage(c, 'ops-reset-list', 'with-requests', go(ui, '/admin/password-reset-requests'), { walk: true });
  await stage(c, 'ops-reset-detail', 'short', async () => { await go(ui, '/admin/password-reset-requests')(); await ui.click(fx.m2.name.slice(0, 14), { scope: 'button,li,article,tr,a', exact: false }); await delay(1200); });
  await stage(c, 'ops-reset-detail', 'long', async () => { await go(ui, '/admin/password-reset-requests')(); await ui.click(data.long.name.slice(0, 14), { scope: 'button,li,article,tr,a', exact: false }); await delay(1200); });
  await c.ui.close();

  // ------------------------------------------------------------------ member side
  // login methods with a linked Google account (real UI round trip through the fake Google)
  c = await openPersona(env, cfg, 'ops-link');
  const linker = await api.newMember(env, adm, 'lnk');
  await loginUi(c.ui, linker);
  await stage(c, 'ops-login-methods', 'password-only', go(c.ui, '/security/login-methods'));
  await stage(c, 'ops-login-methods-proof', 'google-proof', async () => {
    await fakeIdentity(env, { sub: `qa-link-${linker.email}`, email: linker.email, ev: true, variant: 'ok' });
    await go(c.ui, '/security/login-methods')();
    await c.ui.click('Google 연결 시작', { scope: 'button' }); await delay(800);
    await c.ui.fill('현재 비밀번호', linker.password); await c.ui.click('현재 비밀번호 확인', { scope: 'button' }); await delay(1500);
    await c.ui.click('Google로 계속하기', { scope: 'button' });
    await c.ui.waitFor(() => location.pathname.startsWith('/security/login-methods/complete'), 'back from Google', [], 200); await delay(1500);
  }, { walk: true });
  await stage(c, 'ops-login-methods-confirm', 'checked', async () => { await c.ui.check('확인했습니다'); });
  await stage(c, 'ops-login-methods-linked', 'after-confirm', async () => { await c.ui.click('확정', { scope: 'button', exact: false }); await delay(2500); });
  await c.ui.close();
  // sign-up through the form -> signup-complete
  c = await openPersona(env, cfg, 'ops-signup');
  const signer = api.person(env, 'sgn');
  await stage(c, 'ops-signup-complete', 'after-signup', async () => {
    await c.ui.go('/signup'); await delay(900);
    await c.ui.fill('이메일', signer.email); await c.ui.fill('이름', signer.name); await c.ui.fill('부서', signer.department);
    await c.ui.fill('비밀번호', signer.password, { nth: 0 }); await c.ui.fill('비밀번호 확인', signer.password);
    await c.ui.check('개인정보').catch(() => {});
    await c.ui.click('가입 신청', { scope: 'button[type=submit],button', exact: false }); await delay(2000);
  }, { walk: true });
  await c.ui.close();
  // recovery codes right after MFA enrolment (operator without MFA)
  c = await openPersona(env, cfg, 'ops-mfa');
  const op = await api.newMember(env, adm, 'opr');
  const v0 = (await adm.request(`admin/members/${op.id}`)).body.member.statusVersion;
  await adm.request(`admin/members/${op.id}/role`, 'POST', { expectedVersion: v0, role: 'SUPER_ADMIN', reason: 'survey operator' });
  await loginUi(c.ui, op); await delay(800);
  await stage(c, 'ops-recovery-codes', 'after-enrolment', async () => {
    await c.ui.go('/security/mfa'); await delay(800);
    await c.ui.fill('비밀번호', op.password); await c.ui.click('시작', { scope: 'button', exact: false }); await delay(1500);
    const secret = await c.ui.ev(() => (document.querySelector('.mfa-secret')?.textContent ?? '').replace(/\s+/g, '').trim());
    if (!/^[A-Z2-7]{16,}$/.test(secret)) throw new Error('secret not found');
    env.run.remember(secret);
    await c.ui.fill('6자리', await freshCode(secret, {}));
    await c.ui.click('새 기기 등록 확정', { scope: 'button', exact: false }); await delay(2000);
  }, { walk: true });
  await c.ui.close();
}
console.log('ops done');
