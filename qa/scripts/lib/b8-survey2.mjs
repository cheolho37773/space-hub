// Survey part 2: loading/error states, dialogs (focus trap, Esc, focus return), first-run onboarding screens.
import { appendFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import * as api from './b8-api.mjs';
import { freshCode } from './b7-platform-infra.mjs';
import { visit, record, setMode, loginUi, pressTab, pressKey, ROWS, openPersona } from './b8-survey.mjs';

const MEMBER_STATE_ROUTES = ctx => [['my-reservations', '/my-reservations'], ['timetable', '/timetable'], ['spaces', '/spaces'], ['buildings', '/buildings'], ['reservation', `/reservations/${ctx.data.r1}`], ['account', '/account']];
const ADMIN_STATE_ROUTES = [['reservations', '/admin/reservations'], ['buildings', '/admin/buildings'], ['members', '/admin/members'], ['applications', '/admin/membership-applications'], ['slack', '/admin/slack'], ['space-blocks', '/admin/space-blocks'], ['password-resets', '/admin/password-reset-requests']];

// Loading (requests held) and error (requests answered with 500) states; the session call stays real.
export async function runStates(ctx, cfg, c, who) {
  const routes = who === 'admin' ? ADMIN_STATE_ROUTES : MEMBER_STATE_ROUTES(ctx);
  for (const [id, path] of routes) {
    await setMode(c, 'hold');
    await visit(c, `${who}-${id}`, path, { state: 'loading', wait: 900, walk: false }).catch(() => {});
    await setMode(c, 'pass');
    await setMode(c, 'fail');
    await visit(c, `${who}-${id}`, path, { state: 'error', wait: 1500, walk: false });
    await setMode(c, 'pass');
  }
}

// Dialog behaviour: native <dialog>.showModal() should trap focus, close on Esc and give focus back to the trigger.
export async function dialogProbe(c, id, open) {
  const { ui } = c;
  const row = { cfg: c.cfg.name, persona: c.persona, id, state: 'dialog' };
  try {
    await ui.ev(() => { document.addEventListener('click', event => { window.__trigger = event.target.closest('button,a,[role=button]'); }, { capture: true }); });
    await open(ui);
    await delay(700);
    row.opened = await ui.ev(() => { const d = document.querySelector('dialog[open],[role=dialog],[aria-modal=true]'); return d ? { tag: d.tagName, labelled: !!(d.getAttribute('aria-label') || d.getAttribute('aria-labelledby')), modal: d.matches('dialog[open]') ? !!d.matches(':modal') : d.getAttribute('aria-modal') === 'true' } : null; });
    if (!row.opened) throw new Error('dialog not found after opening');
    row.focusInside = await ui.ev(() => !!document.activeElement?.closest('dialog[open],[role=dialog]'));
    const inside = [];
    for (let i = 0; i < 40; i++) { await pressTab(ui); inside.push(await ui.ev(() => !!document.activeElement?.closest('dialog[open],[role=dialog]'))); }
    row.trapHeld = inside.every(Boolean);
    await ui.ev(() => document.querySelector('dialog[open],[role=dialog]')?.scrollTo?.(0, 0));
    const audit = (await import('./b8-survey-checks.mjs')).audit;
    row.audit = await ui.ev(audit);
    const metrics = await ui.browser.send('Page.captureScreenshot', { format: 'png' });
    const { writeFileSync } = await import('node:fs'); const { join } = await import('node:path');
    row.shot = join(c.dir, `dialog-${id}.png`); writeFileSync(row.shot, Buffer.from(metrics.data, 'base64'));
    await pressKey(ui, 'Escape', 'Escape', 27);
    row.closedByEsc = await ui.ev(() => !document.querySelector('dialog[open]'));
    row.focusReturned = await ui.ev(() => { const t = window.__trigger; return !!t && document.activeElement === t; });
    row.focusAfter = await ui.ev(() => (document.activeElement?.getAttribute?.('aria-label') || document.activeElement?.textContent || document.activeElement?.tagName || '').replace(/\s+/g, ' ').trim().slice(0, 40));
  } catch (error) { row.error = error.message.slice(0, 200); }
  row.problems = { csp: ui.problems.csp.length, exceptions: ui.problems.exceptions.length, console: ui.problems.console.length };
  for (const list of Object.values(ui.problems)) list.length = 0;
  appendFileSync(ROWS, JSON.stringify(row) + '\n');
  return row;
}

export async function runDialogs(ctx, cfg, c, who) {
  // filled in after exploring the DOM
  const { dialogScenarios } = await import('./b8-survey3.mjs');
  await dialogScenarios(ctx, cfg, c, who);
}

export async function runOnboarding(ctx, cfg) {
  const { env, adm } = ctx;
  // (1) member who must change the password (temporary-password state set directly in the disposable DB)
  const forced = await api.newMember(env, adm, 'pwf');
  env.ownerSql(`UPDATE app.password_credentials SET "mustChangePassword"=true, "bootstrapTemporary"=true, "temporaryExpiresAt"=now()+interval '1 hour' WHERE "userId"='${forced.id}'`);
  let c = await openPersona(env, cfg, 'onboard-pw');
  await loginUi(c.ui, forced); await delay(800);
  await record(c, 'onboard-password-change-required', 'default');
  await visit(c, 'onboard-password-change-required', '/password-change-required', { state: 'mismatch-error', walk: false, before: async ui => {
    await ui.fill('현재 비밀번호', forced.password); await ui.fill('새 비밀번호', forced.password + 'x'); await ui.fill('새 비밀번호 확인', forced.password + 'y');
    await ui.click('변경', { scope: 'button[type=submit],button', exact: false }); await delay(1000);
  } });
  await c.ui.close();
  // (2) operator without MFA: enrolment, recovery and recovery-code screens
  const op = await api.newMember(env, adm, 'opn');
  const v0 = (await adm.request(`admin/members/${op.id}`)).body.member.statusVersion;
  const grant = await adm.request(`admin/members/${op.id}/role`, 'POST', { expectedVersion: v0, role: 'SUPER_ADMIN', reason: 'survey operator' });
  if (grant.status !== 200) { appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'onboard-mfa', error: 'role grant ' + grant.status + ' ' + grant.code }) + '\n'); return; }
  c = await openPersona(env, cfg, 'onboard-mfa');
  await loginUi(c.ui, op); await delay(1000);
  await record(c, 'onboard-mfa-enrol-after-login', 'default');
  await visit(c, 'onboard-mfa-recover', '/security/mfa/recover');
  await visit(c, 'onboard-account-status-mfa', '/account-status');
  await visit(c, 'onboard-mfa-enrol-started', '/security/mfa', { state: 'started', walk: false, before: async ui => { await ui.fill('비밀번호', op.password); await ui.click('시작', { scope: 'button', exact: false }); await delay(1500); } });
  const secret = await c.ui.ev(() => [...document.querySelectorAll('code,kbd,samp,[data-secret]')].map(n => n.textContent.replace(/\s+/g, '').trim()).find(t => /^[A-Z2-7]{16,}$/.test(t)) ?? null);
  if (secret) {
    env.run.remember(secret);
    const state = {};
    await c.ui.fill('6자리', await freshCode(secret, state));
    await c.ui.click('확인', { scope: 'button[type=submit],button', exact: false }); await delay(1800);
    await record(c, 'onboard-recovery-codes', 'after-enrol', { walk: false });
  } else appendFileSync(ROWS, JSON.stringify({ cfg: cfg.name, id: 'onboard-recovery-codes', error: 'secret not found on the enrolment screen' }) + '\n');
  await c.ui.close();
}
