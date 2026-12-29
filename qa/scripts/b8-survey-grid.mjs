// Survey add-on: result states that need a filled filter (timetable grid with reservations, space search results, admin building tree).
// Usage: node qa/scripts/b8-survey-grid.mjs [--cfg ...]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { attachEnvironment, LOG_DIR } from './lib/b8-env.mjs';
import * as api from './lib/b8-api.mjs';
import { freshCode } from './lib/b7-platform-infra.mjs';
import { CONFIGS, openPersona, visit, loginUi } from './lib/b8-survey.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : process.argv[i + 1]; };
const env = attachEnvironment();
const hold = JSON.parse(readFileSync(join(LOG_DIR, 'hold-state.json'), 'utf8'));
const data = JSON.parse(readFileSync(join(LOG_DIR, 'survey-data.json'), 'utf8'));
const admin = { ...hold.admin, mfaState: { lastStep: Math.floor(Date.now() / 30000) } };
const day = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.r1}'`).trim();
const longDay = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.longReservation}'`).trim();
for (const cfg of CONFIGS.filter(c => !arg('cfg') || arg('cfg').split(',').includes(c.name))) {
  api.resetThrottles(env);
  const c = await openPersona(env, cfg, 'grid');
  await loginUi(c.ui, hold.members.m1);
  const load = (building, date) => async ui => { await ui.choose('건물', building); await delay(300); await ui.setDate('이용 날짜', date); await ui.click('현황 보기', { scope: 'button' }); await delay(2200); };
  await visit(c, 'grid-timetable', '/timetable', { state: 'with-reservations', before: load(data.fxBuildingName, day) });
  await visit(c, 'grid-timetable', '/timetable', { state: 'long-names', before: load(data.longBuildingName, longDay) });
  await visit(c, 'grid-timetable', '/timetable', { state: 'empty-day', walk: false, before: load(data.fxBuildingName, env.ownerSql(`SELECT to_char(now() AT TIME ZONE 'Asia/Seoul' + interval '20 days','YYYY-MM-DD')`).trim()) });
  await visit(c, 'grid-spaces', '/spaces', { state: 'results', before: async ui => { await ui.choose('건물', data.fxBuildingName); await delay(300); await ui.setDate('이용 날짜', day); await ui.click('현황 보기', { scope: 'button,input[type=submit]', exact: false }).catch(() => {}); await ui.click('검색', { scope: 'button', exact: false }).catch(() => {}); await delay(2200); } });
  await visit(c, 'grid-spaces', '/spaces', { state: 'long-names', walk: false, before: async ui => { await ui.choose('건물', data.longBuildingName); await delay(300); await ui.setDate('이용 날짜', longDay); await ui.click('현황 보기', { scope: 'button', exact: false }).catch(() => {}); await ui.click('검색', { scope: 'button', exact: false }).catch(() => {}); await delay(2200); } });
  await c.ui.close();
}
console.log('grid done');
