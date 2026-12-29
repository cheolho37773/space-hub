// B8 round 3: space-block preview API vs UI, "already blocked" list with a long space name. Usage: node qa/scripts/b8-survey-r3.mjs [--cfg ...]
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareSurvey } from './lib/b8-survey-prelude.mjs';
import { freshCode } from './lib/b7-platform-infra.mjs';
import { CONFIGS, openPersona, record, loginUi, ROWS } from './lib/b8-survey.mjs';
import * as api from './lib/b8-api.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] ?? true); };
const { env, admin, data } = await prepareSurvey();
const longDay = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.longReservation}'`).trim();
const out = row => { appendFileSync(ROWS, JSON.stringify(row) + '\n'); console.log(JSON.stringify(row).slice(0, 500)); };

// API: the same input as the UI must return the conflict
api.resetThrottles(env);
const adm = await api.adminSession(env, admin);
const body = (from, to) => ({ buildingId: data.longBuilding.buildingId, spaceIds: [data.longSpace.spaceId ?? data.longSpace], ...api.slotOf(longDay, from, to) });
const p1 = await adm.request('admin/space-blocks/preview', 'POST', body('09:00', '11:00'));
out({ id: 'r3-api-preview-conflict', status: p1.status, conflicts: p1.body?.conflicts?.length, blockedAlready: p1.body?.blockedAlready?.length, keys: Object.keys(p1.body ?? {}), spaceIdSample: JSON.stringify(body('09:00', '11:00')).slice(0, 200) });
// create a block at 13:00-14:00 so that a second preview shows "already blocked"
const made = await adm.request('admin/space-blocks', 'POST', { ...body('13:00', '14:00'), reason: 'Survey r3 block', cancelReservationIds: [] });
out({ id: 'r3-api-block-create', status: made.status, code: made.code });
const p2 = await adm.request('admin/space-blocks/preview', 'POST', body('13:00', '14:00'));
out({ id: 'r3-api-preview-blocked', status: p2.status, conflicts: p2.body?.conflicts?.length, blockedAlready: p2.body?.blockedAlready?.length });

for (const cfg of CONFIGS.filter(c => !arg('cfg') || arg('cfg').split(',').includes(c.name))) {
  api.resetThrottles(env);
  const c = await openPersona(env, cfg, 'admin-r3'); const ui = c.ui;
  await loginUi(ui, admin);
  const reauth = async () => { await ui.go('/security/mfa'); await delay(900); await ui.fill('현재 비밀번호', admin.pw); await ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState)); await ui.click('중요 작업 재인증', { scope: 'button', exact: true }); await delay(1800); };
  await ui.go('/security/mfa'); await ui.waitText('인증 앱 번호 확인');
  await ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState)); await ui.click('추가 인증', { scope: 'button', exact: true }); await delay(1500);
  const form = async (from, to) => {
    await ui.go('/admin/space-blocks'); await delay(900); await ui.choose('건물', data.longBuildingName); await delay(900);
    await ui.check(data.longSpaceName.slice(0, 16));
    await ui.setDate('시작 날짜', longDay); await ui.select('시작 시각', from); await ui.setDate('종료 날짜', longDay); await ui.select('종료 시각', to);
    await ui.fill('차단 사유', 'Survey block reason, not created');
    await ui.click('미리보기', { scope: 'button' }); await delay(2000);
  };
  for (const [state, from, to, expect] of [['conflict', '09:00', '11:00', '겹치는 예약 1건'], ['already-blocked', '13:00', '14:00', null]]) {
    try {
      await reauth(); await form(from, to);
      const text = await ui.ev(() => document.body.innerText);
      const hasCheckbox = await ui.ev(() => [...document.querySelectorAll('label.admin-confirm input[type=checkbox], .admin-confirm input')].length);
      const note = `expectConflictText=${expect ? text.includes(expect) : 'n/a'} confirmCheckboxes=${hasCheckbox} blockedList=${/이미 차단|차단된/.test(text)}`;
      if (expect && hasCheckbox) await ui.check('운영자 취소됩니다');
      await record(c, 'r3-block-preview', state, { walk: true, note });
      console.log(cfg.name, state, note);
    } catch (e) { out({ cfg: cfg.name, id: 'r3-block-preview', state, error: e.message.slice(0, 200), buttons: '' }); }
  }
  await ui.close();
}
