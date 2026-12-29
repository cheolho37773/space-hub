// B8 round 2: re-verify S2-01 / S2-02 (long names) and decide S2-03 (skip link). Usage: node qa/scripts/b8-survey-r2.mjs [--seed] [--cfg ...]
import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareSurvey } from './lib/b8-survey-prelude.mjs';
import { freshCode } from './lib/b7-platform-infra.mjs';
import { CONFIGS, openPersona, visit, loginUi, ROWS, shotFull } from './lib/b8-survey.mjs';
import * as api from './lib/b8-api.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? null : (process.argv[i + 1] ?? true); };
const S = await prepareSurvey({ seed: !!arg('seed') });
const { env, admin, fx, data, hold } = S;
const day = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.r1}'`).trim();
const longDay = env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.longReservation}'`).trim();
const log = row => { appendFileSync(ROWS, JSON.stringify(row) + '\n'); console.log(JSON.stringify(row).slice(0, 400)); };

for (const cfg of CONFIGS.filter(c => !arg('cfg') || arg('cfg').split(',').includes(c.name))) {
  api.resetThrottles(env);
  // S2-01: operator Slack settings with the long building name
  let c = await openPersona(env, cfg, 'admin-r2');
  await loginUi(c.ui, admin);
  await c.ui.go('/security/mfa'); await c.ui.waitText('인증 앱 번호 확인');
  await c.ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState));
  await c.ui.click('추가 인증', { scope: 'button', exact: true }); await delay(1500);
  await visit(c, 'r2-admin-slack', '/admin/slack', { state: 'long-building-name' });
  await c.ui.close();
  // S2-02: space search results with long and short names
  c = await openPersona(env, cfg, 'member-r2');
  await loginUi(c.ui, hold.members.m1);
  const search = (building, date) => async ui => { await ui.choose('건물', building); await delay(300); await ui.setDate('이용 날짜', date); await ui.click('검색', { scope: 'button', exact: false }).catch(() => {}); await delay(2200); };
  await visit(c, 'r2-spaces', '/spaces', { state: 'long-names', before: search(data.longBuildingName, longDay) });
  await visit(c, 'r2-spaces', '/spaces', { state: 'short-names', before: search(data.fxBuildingName, day) });
  // S2-03: where is the focus after a route change, and is the skip link on screen?
  const probe = () => c.ui.ev(() => {
    const link = document.querySelector('.skip-link'); const r = link.getBoundingClientRect(); const a = document.activeElement;
    return { active: `${a.tagName.toLowerCase()}#${a.id}.${a.className}`.slice(0, 50), linkTop: Math.round(r.top), linkBottom: Math.round(r.bottom), linkOnScreen: r.bottom > 0 && r.top < innerHeight, linkFocused: a === link, scrollY: Math.round(scrollY) };
  });
  await c.ui.go('/'); await delay(1200);
  await c.ui.click('내 예약', { scope: 'a', exact: false }); await delay(1200);
  const afterRoute = await probe();
  await c.ui.go('/my-reservations'); await delay(1200);
  await c.ui.ev(() => window.scrollTo(0, 300)); await delay(300);
  const afterScroll = await probe();
  const viewportShot = await c.ui.browser.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(c.dir, 'r2-skiplink-viewport.png'), Buffer.from(viewportShot.data, 'base64'));
  const fullShot = await shotFull(c, 'r2-skiplink-fullpage');
  log({ cfg: cfg.name, id: 'r2-S2-03', afterRoute, afterScroll, fullShot });
  await c.ui.close();
}
console.log('r2 done');
