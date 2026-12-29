// Screen survey engine: visit a route in a real browser, run the in-page audits, walk the keyboard focus, take a full-page screenshot.
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './b8-ui.mjs';
import { audit, focusables, activeInfo, unreached } from './b8-survey-checks.mjs';
import { LOG_DIR } from './b8-env.mjs';

export const CONFIGS = [
  { name: '1440-light', width: 1440, height: 900, scheme: 'light', mobile: false },
  { name: '1440-dark', width: 1440, height: 900, scheme: 'dark', mobile: false },
  { name: '390-light', width: 390, height: 844, scheme: 'light', mobile: true },
  { name: '390-dark', width: 390, height: 844, scheme: 'dark', mobile: true }
];
export const OUT = join(process.cwd(), 'qa/artifacts/B8/p2');
export const ROWS = join(LOG_DIR, 'survey.jsonl');

export async function openPersona(env, cfg, persona) {
  const dir = join(OUT, cfg.name);
  mkdirSync(dir, { recursive: true });
  const ui = await openBrowser({ port: env.edgePort, fakePort: env.fakePort, spki: env.spki, artifacts: join(dir, '.chrome-' + persona), width: cfg.width, height: cfg.height, scheme: cfg.scheme, mobile: cfg.mobile });
  if (cfg.scheme === 'dark') await ui.browser.send('Page.addScriptToEvaluateOnNewDocument', { source: "try { localStorage.setItem('space-hub.theme', 'dark'); } catch {}" });
  const ctx = { ui, cfg, persona, mode: 'pass', held: [], dir };
  ui.browser.listeners.set('Fetch.requestPaused', params => {
    const send = (method, body) => ui.browser.send(method, body).catch(() => {});
    if (ctx.mode === 'pass' || /\/api\/(auth|health)\//.test(params.request.url)) return send('Fetch.continueRequest', { requestId: params.requestId });
    if (ctx.mode === 'hold') { ctx.held.push(params.requestId); return undefined; }
    return send('Fetch.fulfillRequest', { requestId: params.requestId, responseCode: 500, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: Buffer.from('{"error":{"code":"INTERNAL_ERROR","message":"survey injected failure"}}').toString('base64') });
  });
  return ctx;
}
export async function setMode(ctx, mode) {
  ctx.mode = mode;
  if (mode === 'pass') { await ctx.ui.browser.send('Fetch.disable'); ctx.held = []; }
  else await ctx.ui.browser.send('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }] });
}

const key = name => ctx => ctx;
export async function pressTab(ui, shift = false) {
  const base = { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: shift ? 8 : 0 };
  await ui.browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
  await ui.browser.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
  await delay(40);
}
export async function pressKey(ui, name, code = name, vk = 27) {
  await ui.browser.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: name, code, windowsVirtualKeyCode: vk });
  await ui.browser.send('Input.dispatchKeyEvent', { type: 'keyUp', key: name, code, windowsVirtualKeyCode: vk });
  await delay(250);
}

async function focusWalk(ui, max = 70) {
  await ui.ev(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  const wanted = await ui.ev(focusables); const total = wanted.length;
  const seen = new Map();
  for (let index = 0; index < max; index++) {
    await pressTab(ui);
    const info = await ui.ev(activeInfo);
    if (!info) continue;
    if (info.repeat) break;
    seen.set(info.key + '#' + seen.size, info);
  }
  const items = [...seen.values()];
  const missed = await ui.ev(unreached);
  return { unreachedLabels: missed.slice(0, 8), focusables: total, reached: total - missed.length, capped: seen.size >= max, noIndicator: items.filter(i => !i.indicator).map(i => i.label).slice(0, 5) };
}

export async function shotFull(ctx, name) {
  const { ui } = ctx;
  const file = join(ctx.dir, `${name}.png`);
  try {
    const metrics = await ui.browser.send('Page.getLayoutMetrics');
    const height = Math.min(Math.ceil(metrics.cssContentSize?.height ?? ctx.cfg.height), 5000);
    const { data } = await ui.browser.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: ctx.cfg.width, height: Math.max(height, ctx.cfg.height), scale: 1 } });
    writeFileSync(file, Buffer.from(data, 'base64'));
  } catch (error) { return 'screenshot failed: ' + error.message.slice(0, 60); }
  return file;
}

// Records one screen state. `walk` runs the keyboard focus walk (skip for repeated states).
export async function record(ctx, id, state = 'default', { walk = true, note = '' } = {}) {
  const { ui } = ctx;
  const row = { cfg: ctx.cfg.name, persona: ctx.persona, id, state, note };
  try {
    row.audit = await ui.ev(audit);
    row.shot = await shotFull(ctx, `${id}${state === 'default' ? '' : '--' + state}`.replace(/[^\p{L}\p{N}._-]+/gu, '_'));
    if (walk) row.focus = await focusWalk(ui);
    row.problems = { csp: ui.problems.csp.length, exceptions: ui.problems.exceptions.length, console: ui.problems.console.length, network: ui.problems.network.slice(0, 3) };
    row.problemText = { exceptions: ui.problems.exceptions.slice(0, 2), console: ui.problems.console.slice(0, 2), csp: ui.problems.csp.slice(0, 2) };
  } catch (error) { row.error = error.message.slice(0, 200); }
  for (const list of Object.values(ui.problems)) list.length = 0;
  appendFileSync(ROWS, JSON.stringify(row) + '\n');
  return row;
}

export async function visit(ctx, id, path, { state = 'default', wait = 1400, walk = true, before, note = '' } = {}) {
  try { await ctx.ui.go(path); } catch (error) { appendFileSync(ROWS, JSON.stringify({ cfg: ctx.cfg.name, persona: ctx.persona, id, state, error: 'NAV ' + error.message.slice(0, 120) }) + '\n'); return null; }
  await delay(wait);
  if (before) { try { await before(ctx.ui); await delay(600); } catch (error) { note += ` | before failed: ${error.message.slice(0, 80)}`; } }
  return record(ctx, id, state, { walk, note });
}

export async function loginUi(ui, who) {
  await ui.go('/login');
  await ui.fill('이메일', who.email); await ui.fill('비밀번호', who.password ?? who.pw);
  await ui.click('로그인', { scope: 'button[type=submit],button' });
  await delay(1800);
}
