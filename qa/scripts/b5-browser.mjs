// B5 browser check (1 pass, 1440 light). Needs b5-serve.mjs running (43121) and vite dev (43122).
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createBrowser } from './lib/cdp.mjs';
const root = new URL('../../', import.meta.url).pathname;
const art = join(root, 'qa/artifacts/B5'); mkdirSync(art, { recursive: true, mode: 0o700 });
const man = JSON.parse(readFileSync(join(root, '.cache/runs/B5/serve.json'), 'utf8'));
const WEB = 'http://127.0.0.1:43122';
const steps = [];
const note = (name, ok, detail) => { steps.push({ name, ok: !!ok, ...(ok ? {} : { detail }) }); };
const browser = await createBrowser(mkdtempSync(join(art, 'chrome-')));
const js = async (fn, ...a) => { const r = await browser.send('Runtime.evaluate', { expression: `(${fn})(...${JSON.stringify(a)})`, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error('EVAL'); return r.result.value; };
async function wait(fn, ...a) { for (let i = 0; i < 160; i++) { try { if (await js(fn, ...a)) return true; } catch {} await delay(50); } return false; }
const text = () => js(() => document.body.innerText);
async function clickText(label, scope = 'button') {
  const ok = await wait((l, s) => [...document.querySelectorAll(s)].some(b => b.innerText.trim() === l && !b.disabled), label, scope);
  if (!ok) return false;
  await js((l, s) => [...document.querySelectorAll(s)].find(b => b.innerText.trim() === l && !b.disabled).click(), label, scope);
  return true;
}
async function typeInto(selector, value) {
  await js(s => { const e = document.querySelector(s); e.focus(); }, selector);
  await browser.send('Input.insertText', { text: value });
}
async function shot(name) { writeFileSync(join(art, name), Buffer.from((await browser.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); }
async function go(path, who) {
  await browser.send('Network.clearBrowserCookies');
  await browser.send('Network.setCookie', { name: 'sh_session_dev', value: man[who].cookie.split('=')[1], url: WEB, httpOnly: true });
  await browser.send('Page.navigate', { url: WEB + path });
}
let failure = null;
try {
  await browser.attach();
  await browser.send('Page.enable'); await browser.send('Network.enable'); await browser.send('Runtime.enable');
  await browser.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  // ---- admin
  await go('/admin/slack', 'admin');
  note('admin page loads', await wait(() => document.body.innerText.includes('Slack 알림 설정') && document.body.innerText.includes('연결 상태') && document.body.innerText.includes('기본 공용 채널')), (await text()).slice(0, 300));
  note('TEST env label shown', (await text()).includes('TEST'));
  note('click 다시 확인', await clickText('다시 확인'));
  note('status connected after check', await wait(() => document.body.innerText.includes('qa-b5-team')), (await text()).slice(0, 400));
  await shot('admin-1-connected.png');
  const inputs = '.slack-channel input[placeholder="C0123ABCD"]';
  await typeInto(inputs, 'CQAB5PUB01');
  note('lookup public channel', await clickText('확인') && await wait(() => document.body.innerText.includes('#qa-b5-public')), (await text()).slice(0, 500));
  await js(() => { document.querySelectorAll('.slack-channel input[placeholder="C0123ABCD"]')[0]?.blur(); });
  note('pickers rendered', await js(() => document.querySelectorAll('.slack-channel').length >= 2));
  await js(() => { document.querySelectorAll('.slack-channel input[placeholder="C0123ABCD"]')[1].focus(); });
  await browser.send('Input.insertText', { text: 'CQAB5ADM01' });
  note('lookup admin channel', await wait(() => { const b = [...document.querySelectorAll('.slack-channel')][1].querySelector('button'); if (!b || b.disabled) return false; b.click(); return true; }) && await wait(() => document.body.innerText.includes('#qa-b5-admin')), (await text()).slice(0, 500));
  note('save button enabled', await wait(() => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '설정 저장' && !b.disabled)));
  await shot('admin-2-draft.png');
  note('save click', await clickText('설정 저장'));
  note('saved: dirty cleared and test enabled', await wait(() => [...document.querySelectorAll('button')].some(b => b.innerText.trim() === '테스트 발송' && !b.disabled)), (await text()).slice(-500));
  await shot('admin-3-saved.png');
  // reload to see persisted values
  await browser.send('Page.reload');
  note('persisted after reload', await wait(() => document.body.innerText.includes('#qa-b5-public') && document.body.innerText.includes('#qa-b5-admin')), (await text()).slice(0, 400));
  note('test send dialog opens', await clickText('테스트 발송'));
  await delay(400); await shot('admin-4-test-dialog.png');
  // ---- member
  await go('/account', 'member');
  note('account page Slack section', await wait(() => document.body.innerText.includes('Slack 알림') && document.body.innerText.includes('Slack 계정 연결')), (await text()).slice(0, 400));
  await shot('member-1-idle.png');
  note('start link', await clickText('Slack 계정 연결'));
  note('code form shown', await wait(() => document.body.innerText.includes('6자리 코드')), (await text()).slice(0, 400));
  const posts = await (await fetch(man.slackBase + '/__qa/posts')).json();
  const code = /: (\d{6}) /.exec(posts.at(-1)?.text ?? '')?.[1];
  note('DM code captured from fake Slack', !!code);
  note('code NOT visible on page', !(await text()).includes(code ?? 'x-none'));
  await typeInto('input[autocomplete="one-time-code"]', code === '000000' ? '111111' : '000000');
  note('wrong code submit', await clickText('코드 확인'));
  note('wrong code shows remaining 4', await wait(() => document.body.innerText.includes('남은 시도 4회')), (await text()).slice(0, 600));
  await shot('member-2-code-wrong.png');
  await typeInto('input[autocomplete="one-time-code"]', code);
  note('correct code submit', await clickText('코드 확인'));
  note('linked shows suffix', await wait(() => document.body.innerText.includes('···RWS1') && document.body.innerText.includes('연결됨')), (await text()).slice(0, 600));
  note('mandatory notice shown', (await text()).includes('끌 수 없습니다'));
  await shot('member-3-linked.png');
  await js(() => document.querySelector('.slack-toggle input').click());
  note('DM toggle off persisted', await wait(() => !document.querySelector('.slack-toggle input')?.checked) );
  await browser.send('Page.reload');
  note('DM off after reload', await wait(() => document.querySelector('.slack-toggle input') && !document.querySelector('.slack-toggle input').checked));
  // ---- pending member
  await go('/account', 'pending');
  const ptxt = await wait(() => document.body.innerText.length > 50) && await text();
  note('pending member: no connect button (info only or section absent)', !ptxt.includes('Slack 계정 연결'), ptxt.slice(0, 300));
  await shot('pending-1.png');
} catch (e) { failure = String(e?.message ?? e).slice(0, 200); }
await browser.close().catch(() => {});
const bad = steps.filter(s => !s.ok);
writeFileSync(join(root, '.cache/runs/B5/browser-1.json'), JSON.stringify({ failure, total: steps.length, fail: bad.length, steps }, null, 1));
console.log(JSON.stringify({ failure, total: steps.length, pass: steps.length - bad.length, fail: bad.length, bad }, null, 1));
