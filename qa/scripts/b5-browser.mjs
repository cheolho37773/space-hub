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
  // ---- R01 UI: retained channel turns external
  await fetch(man.slackBase + '/__qa/ext?id=CQAB5PUB01&on=1');
  await browser.send('Page.reload'); await delay(2000);
  await wait(() => document.body.innerText.includes('#qa-b5-public'));
  note('R01 toggle a rule to make dirty', await wait(() => { const c = document.querySelector('input[aria-label="예약 생성 운영자 채널"]:not(:disabled)'); if (!c) return false; c.click(); return true; }));
  note('R01 save click', await clickText('설정 저장'));
  note('R01 external warning + confirm required', await wait(() => document.body.innerText.includes('외부 공유 채널') && !![...document.querySelectorAll('button')].find(b => b.innerText.trim() === '설정 저장')?.disabled), (await text()).slice(300, 1200));
  await shot('admin-5-external-warning.png');
  note('R01 error message shown', (await text()).includes('외부'));
  await js(() => document.querySelector('.slack-external input[type=checkbox]').click());
  note('R01 save enabled after confirm', await wait(() => ![...document.querySelectorAll('button')].find(b => b.innerText.trim() === '설정 저장')?.disabled));
  note('R01 save after confirm ok', await clickText('설정 저장') && await wait(() => document.body.innerText.includes('알림 설정을 저장했습니다')), (await text()).slice(-400));
  await shot('admin-6-external-saved.png');
  await fetch(man.slackBase + '/__qa/ext?id=CQAB5PUB01&on=0');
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
  // ---- R05: manual Slack ID, resend keeps it, reload then re-enter
  const postsNow = async () => (await fetch(man.slackBase + '/__qa/posts')).json();
  const grow = async n => { for (let i = 0; i < 80; i++) { const p = await postsNow(); if (p.length > n) return p; await delay(100); } return postsNow(); };
  const backdate = () => fetch('http://127.0.0.1:43198/backdate');
  await go('/account', 'member2');
  note('R05 section idle', await wait(() => document.body.innerText.includes('Slack 계정 연결')));
  note('R05 connect by email fails -> manual form', await clickText('Slack 계정 연결') && await wait(() => !!document.querySelector('form[aria-label="Slack 회원 ID 직접 입력"]')), (await text()).slice(0, 500));
  await typeInto('form[aria-label="Slack 회원 ID 직접 입력"] input', 'UQAB5BRWS2');
  note('R05 start with manual ID', await clickText('이 ID로 연결 시작') && await wait(() => document.body.innerText.includes('6자리 코드')));
  const posts1 = await (await fetch(man.slackBase + '/__qa/posts')).json();
  const n1 = posts1.length;
  await backdate();
  note('R05 resend (no input) succeeds', await clickText('코드 다시 받기') && await wait(() => document.body.innerText.includes('남은 시도 5회')), (await text()).slice(0, 700));
  const posts2 = await grow(n1);
  note('R05 resend DM went to same manual Slack ID', posts2.length === n1 + 1 && posts2.at(-1).channel === 'DQAB5BRWS2', { n1, n2len: posts2.length, last: posts2.at(-1).channel });
  note('R05 no error on resend', !(await js(() => !!document.querySelector('[role=alert]'))));
  await shot('member-4-resend.png');
  await browser.send('Page.reload'); await delay(2000);
  note('R05 after reload code form still pending', await wait(() => document.body.innerText.includes('6자리 코드')));
  note('R05 resend ID input present and empty', await js(() => { const i = document.querySelector('input[placeholder="U0123ABCD"]'); return !!i && i.value === ''; }));
  await js(() => { const d = document.querySelector('.slack-code details'); d.open = true; });
  await typeInto('.slack-code input[placeholder="U0123ABCD"]', 'UQAB5BRWS2');
  await backdate();
  const n2 = (await (await fetch(man.slackBase + '/__qa/posts')).json()).length;
  note('R05 resend with re-entered ID succeeds', await clickText('코드 다시 받기') && await wait(() => document.body.innerText.includes('남은 시도 5회')), (await text()).slice(0, 700));
  const posts3 = await grow(n2);
  note('R05 re-entered ID DM sent', posts3.length === n2 + 1 && posts3.at(-1).channel === 'DQAB5BRWS2', { n2, n3len: posts3.length });
  await shot('member-5-resend-after-reload.png');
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
