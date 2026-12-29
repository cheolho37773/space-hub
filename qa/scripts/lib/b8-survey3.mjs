// Dialog scenarios for the survey (member timetable dialogs, reservation edit/cancel, account/nav menus).
import { setTimeout as delay } from 'node:timers/promises';
import { appendFileSync } from 'node:fs';
import { dialogProbe } from './b8-survey2.mjs';
import { pressKey, ROWS } from './b8-survey.mjs';

const focusClick = (selector, text) => ui => ui.ev((selector, text) => {
  const node = [...document.querySelectorAll(selector)].find(n => n.getClientRects().length > 0 && (!text || (n.getAttribute('aria-label') || n.textContent).includes(text)));
  if (!node) throw new Error('no element ' + selector + ' ' + (text ?? ''));
  node.focus(); node.click();
}, selector, text);

async function loadTimetable(ui, data, dayOffset) {
  await ui.go('/timetable'); await delay(900);
  await ui.choose('건물', data.fxBuildingName); await delay(300);
  await ui.setDate('이용 날짜', dayOffset);
  await ui.click('현황 보기', { scope: 'button' }); await delay(1800);
}

export async function dialogScenarios(ctx, cfg, c, who) {
  if (who !== 'member') return;
  const { data, fx } = ctx;
  const { ui } = c;
  const day = (await ui.ev(() => null), ctx.env.ownerSql(`SELECT to_char("startAt" AT TIME ZONE 'Asia/Seoul','YYYY-MM-DD') FROM app.reservations WHERE id='${data.r1}'`).trim());
  const free = ctx.env.ownerSql(`SELECT to_char(now() AT TIME ZONE 'Asia/Seoul' + interval '12 days','YYYY-MM-DD')`).trim();
  await loadTimetable(ui, data, free);
  const M = cfg.mobile;
  await dialogProbe(c, 'space-detail', focusClick(M ? '.timetable-mobile-card > button[aria-haspopup=dialog]' : 'button.timetable-room'));
  await dialogProbe(c, 'booking', focusClick(M ? '.timetable-mobile-reserve button[aria-haspopup=dialog]' : 'button[aria-haspopup=dialog]:not(.timetable-room):not([aria-label$="예약 상세 보기"])'));
  await loadTimetable(ui, data, day);
  await dialogProbe(c, 'reservation-detail', focusClick(M ? 'button.timetable-mobile-detail' : 'button[aria-label$="예약 상세 보기"]'));
  await ui.go(`/reservations/${data.r1}`); await delay(1500);
  await dialogProbe(c, 'reservation-edit', async u => { await focusClick('button', '예약 변경')(u); });
  await ui.go(`/reservations/${data.r1}`); await delay(1500);
  await dialogProbe(c, 'reservation-cancel', async u => { await focusClick('button', '예약 취소')(u); });
  // account menu: Esc closes and focus returns
  await ui.go('/'); await delay(1000);
  const row = { cfg: cfg.name, persona: c.persona, id: 'account-menu', state: 'menu' };
  try {
    await focusClick('button.account-trigger')(ui); await delay(400);
    row.expanded = await ui.ev(() => document.querySelector('.account-trigger')?.getAttribute('aria-expanded'));
    await pressKey(ui, 'Escape', 'Escape', 27);
    row.closedByEsc = await ui.ev(() => document.querySelector('.account-trigger')?.getAttribute('aria-expanded') !== 'true');
    row.focusReturned = await ui.ev(() => document.activeElement === document.querySelector('.account-trigger'));
  } catch (error) { row.error = error.message.slice(0, 120); }
  appendFileSync(ROWS, JSON.stringify(row) + '\n');
  if (cfg.mobile) {
    const nav = { cfg: cfg.name, persona: c.persona, id: 'nav-menu', state: 'menu' };
    try {
      await focusClick('button.menu-toggle')(ui); await delay(400);
      nav.expanded = await ui.ev(() => document.querySelector('.menu-toggle')?.getAttribute('aria-expanded'));
      await pressKey(ui, 'Escape', 'Escape', 27);
      nav.closedByEsc = await ui.ev(() => document.querySelector('.menu-toggle')?.getAttribute('aria-expanded') !== 'true');
      nav.focusReturned = await ui.ev(() => document.activeElement === document.querySelector('.menu-toggle'));
    } catch (error) { nav.error = error.message.slice(0, 120); }
    appendFileSync(ROWS, JSON.stringify(nav) + '\n');
  }
}
