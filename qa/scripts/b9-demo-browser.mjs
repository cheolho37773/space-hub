// B9 demo screens in real Chrome on disposable containers. Usage: node qa/scripts/b9-demo-browser.mjs --out <dir under .cache>
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pause } from './lib/b7-containers.mjs';
import { createB9 } from './lib/b9-env.mjs';
import { openBrowser } from './lib/b8-ui.mjs';

const arg = (name, fallback) => { const at = process.argv.indexOf(`--${name}`); return at > 0 ? process.argv[at + 1] : fallback; };
const out = resolve(arg('out', '.cache/runs/B9/browser'));
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(out, 'work-'));
const env = createB9(arg('backend', 'space-hub-backend:b9'));
const { demo } = env.sides;
const job = { DATABASE_URL: demo.ownerUrl, APP_PROFILE: 'demo' };
let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log(`PASS ${name}`); };

// Nothing may stick out sideways, and page scripts must stay quiet.
async function healthy(ui, label) {
  const wide = await ui.ev(() => ({ over: document.documentElement.scrollWidth - innerWidth, nodes: [...document.querySelectorAll('.demo-banner *,.demo-role *,.demo-ended *')]
    .filter(node => node.getClientRects().length && node.getBoundingClientRect().right > innerWidth + 1).map(node => node.className || node.tagName).slice(0, 5) }));
  assert.ok(wide.over <= 0 && !wide.nodes.length, `${label}: ${JSON.stringify(wide)}`);
  assert.equal(await ui.ev(() => document.documentElement.dataset.theme), label.includes('dark') ? 'dark' : 'light', label);
  assert.deepEqual([ui.problems.csp, ui.problems.exceptions, ui.problems.console], [[], [], []], label);
}
const tomorrow = new Date(Date.now() + 9 * 3_600_000 + 86_400_000).toISOString().slice(0, 10);
const menu = ui => ui.ev(() => [...document.querySelectorAll('nav a')].map(node => node.textContent.trim()));

try {
  env.network();
  await env.startDatabase(demo);
  assert.equal(env.job('dist/scripts/demo-migrate.js', job).status, 0);
  await env.startApi(demo);
  const edge = await env.startEdge(demo, arg('frontend', 'space-hub-frontend:b9'), work);
  await pause(1500);

  for (const [width, scheme] of [[1440, 'light'], [1440, 'dark'], [390, 'light'], [390, 'dark']]) {
    const tag = `${width}-${scheme}`;
    const ui = await openBrowser({ ...edge, artifacts: work, width, height: width === 390 ? 844 : 900, scheme, mobile: width === 390 });
    const shot = async name => { await pause(350); await healthy(ui, `${tag} ${name}`); await ui.shot(`${tag}-${name}`); };
    try {
      await check(`${tag}: first screen offers two roles and no login`, async () => {
        await ui.go('/');
        // The product ignores the system setting; its own switch stores the theme.
        await ui.ev(theme => { localStorage.setItem('space-hub.theme', theme); }, scheme);
        await ui.go('/');
        await ui.waitText('가입 없이');
        const text = await ui.ev(() => document.body.innerText);
        assert.equal(/로그인|회원가입|가입 신청/.test(text), false);
        await shot('1-entry');
        await ui.go('/timetable');
        await ui.waitText('가입 없이');
        assert.equal(await ui.ev(() => location.pathname), '/');
      });
      await check(`${tag}: member walks through booking screens`, async () => {
        await ui.click('회원으로 체험');
        await ui.waitText('운영자로 전환');
        await shot('2-member-home');
        await ui.go('/timetable');
        await pause(700);
        await ui.choose('건물', '한빛 본관');
        await ui.setDate('이용 날짜', tomorrow);
        await ui.click('현황 보기', { scope: 'button' });
        await ui.waitText('가온 회의실');
        await shot('3-timetable');
        for (const [path, text] of [['/spaces', '공간 찾기'], ['/my-reservations', '내 예약'], ['/buildings', '한빛 본관'], ['/account', '실제 이름을 입력하지 마세요'], ['/privacy', '저장하는 정보']]) {
          await ui.go(path);
          await ui.waitText(text);
          await shot(`4${path.replace('/', '-')}`);
        }
        const text = await ui.ev(() => document.body.innerText);
        assert.equal(/Slack|비밀번호/.test(text), false);
      });
      await check(`${tag}: books and cancels through the screens`, async () => {
        const title = `체험 예약 ${tag}`;
        await ui.go('/timetable');
        await pause(700);
        await ui.choose('건물', '한빛 본관');
        await ui.setDate('이용 날짜', tomorrow);
        await ui.click('현황 보기', { scope: 'button' });
        await ui.waitText('가온 회의실');
        await ui.click(width === 390 ? '13:00 이 시간 예약' : `가온 회의실 ${tomorrow} 13:00 예약`, { scope: 'button' });
        await pause(700);
        await ui.fill('예약 제목', title);
        await ui.click('예약하기', { scope: 'button' });
        await pause(1200);
        await ui.go('/my-reservations');
        await ui.waitText(title);
        await ui.click(title, { scope: 'a,button', exact: false });
        await ui.click('예약 취소', { scope: 'button' });
        await pause(400);
        await ui.click('예약 취소 확정', { scope: 'button' });
        await ui.waitFor(() => !document.body.innerText.includes('예약 취소 확정'), 'cancelled');
      });
      await check(`${tag}: switches to operator; closed screens return home`, async () => {
        await ui.click('운영자로 전환');
        await ui.waitText('회원으로 전환');
        const links = await menu(ui);
        assert.ok(links.includes('건물 관리') && links.includes('회원 관리'));
        assert.equal(links.some(link => /Slack|비밀번호|로그인/.test(link)), false);
        await shot('5-operator-home');
        for (const path of ['/security/mfa', '/admin/slack', '/login', '/admin/password-reset-requests']) {
          await ui.go(path);
          await ui.waitFor(() => location.pathname === '/', `closed ${path}`);
        }
        for (const [path, text] of [['/admin/buildings', '한빛 본관'], ['/admin/members', '김하나'], ['/admin/membership-applications', '서누리'], ['/admin/reservations', '예약 관리'], ['/admin/space-blocks', '차단']]) {
          await ui.go(path);
          await ui.waitText(text);
          await shot(`6${path.replaceAll('/', '-')}`);
        }
      });
      await check(`${tag}: a reset ends the visit with an explanation`, async () => {
        assert.equal(env.job('dist/scripts/demo-reset.js', job).status, 0);
        await ui.ev(() => { window.dispatchEvent(new Event('focus')); });
        await ui.waitText('체험이 끝났습니다');
        assert.equal(await ui.ev(() => location.pathname), '/');
        await shot('7-ended');
        await ui.click('회원으로 체험');
        await ui.waitText('운영자로 전환');
        await ui.click('나가기');
        await ui.waitText('가입 없이');
        assert.equal(await ui.hasText('체험이 끝났습니다'), false);
      });
    } catch (error) {
      await ui.shot(`${tag}-failed`);
      console.error(tag, JSON.stringify(await ui.summary().catch(() => null)), JSON.stringify(ui.problems.network.slice(-6)));
      throw error;
    } finally { await ui.close(); }
  }
  console.log(`RESULT ${passed} checks passed`);
} catch (error) {
  console.error('FAILED:', env.run.scrub(error?.stack ?? String(error)));
  process.exitCode = 1;
} finally {
  env.run.cleanup();
  for (const file of ['ca.key', 'edge.key', 'slack.key']) rmSync(join(work, file), { force: true });
  console.log('leftovers:', env.run.leftovers(), 'screens:', work);
}
