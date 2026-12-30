// 데모 서비스 클러스터 시험. 사용법: qa/acceptance/demo-README.md
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { Stop, hex, makeClient, makeReport, target } from './lib.mjs';

const OPTIONS = {
  base: { type: 'string' },
  host: { type: 'string', default: 'space-hub-demo.jsnspace.com' },
  'wait-minutes': { type: 'string', default: '70' }
};
// 샘플 데이터의 고정 ID(backend/src/modules/demo/demo-sample.ts).
const SAMPLE = { building: '40000000-0000-4000-8000-000000000001', space: '40000000-0000-4000-8000-000000000108', name: '한빛 본관' };
const POLL = 10_000;
const NO_RESET = '기다리는 동안 초기화가 없었음';
const report = makeReport();
const { check } = report;
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let options, to, waitMs;

// 데모가 아닌 서비스에는 어떤 쓰기도 보내지 않는다.
async function requireDemo() {
  const session = await makeClient(to, '203.0.113.40').request('auth/session');
  if (session.status !== 200) throw new Stop(`서비스에 연결할 수 없습니다(${session.status}).`);
  if (!session.body?.demo?.nextResetAt) throw new Stop('데모 서비스가 아닙니다. 주소와 port-forward 대상을 확인해 주세요.');
}

async function enter(see, role, client = makeClient(to, '203.0.113.40')) {
  see(await client.request('auth/session'), 200);
  see(await client.request('demo/enter', 'POST', { role }), 200);
  return client;
}

// probe는 세션을 쓰는 요청이라 유휴 만료(30분)를 막는다. 그래서 401은 초기화로 세션이 사라졌다는 뜻이다.
async function waitForReset(probe) {
  const until = Date.now() + waitMs;
  console.log(`대기  초기화를 최대 ${options['wait-minutes']}분 기다립니다. 초기화 Job을 직접 실행해도 됩니다.`);
  for (;;) {
    const status = await probe().catch(() => 0);
    if (status === 401) return true;
    if (Date.now() >= until) return false;
    await pause(Math.min(POLL, Math.max(500, until - Date.now())));
  }
}

const bookingTime = (day, hour, half) => {
  const date = new Date(Date.now() + 9 * 3_600_000 + day * 86_400_000).toISOString().slice(0, 10);
  const at = minutes => `${date}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00+09:00`;
  return { startAt: at(hour * 60 + half * 30), endAt: at(hour * 60 + half * 30 + 30) };
};
const reserve = (client, value) => client.request(`spaces/${SAMPLE.space}/reservations`, 'POST', value, { 'Idempotency-Key': randomUUID() });

async function api() {
  const made = {};
  let member, operator;
  const entered = await check('D-1', '가입 없이 회원과 운영자로 입장', async (see, must) => {
    member = await enter(see, 'MEMBER');
    operator = await enter(see, 'OPERATOR');
    must((await member.request('auth/session')).body.user?.role === 'MEMBER', '회원 역할이 아님');
    must((await operator.request('auth/session')).body.user?.role === 'SUPER_ADMIN', '운영자 역할이 아님');
  });
  if (!entered) return;

  await check('D-2', '회원: 샘플 조회, 예약 생성, 겹치는 예약은 409, 운영자 기능은 거부', async (see, must) => {
    const buildings = see(await member.request('buildings'), 200).body.items;
    must(buildings.some(item => item.id === SAMPLE.building), '샘플 건물이 없음');
    // 다른 체험자와 시간이 겹칠 수 있어 몇 번까지 다른 시간으로 시도한다.
    let created, value;
    for (let attempt = 0; attempt < 6; attempt++) {
      value = { title: `DEMO-CHECK ${hex(3)}`, ...bookingTime(16 + Math.floor(Math.random() * 10), 9 + Math.floor(Math.random() * 10), Math.floor(Math.random() * 2)) };
      created = await reserve(member, value);
      if (created.code !== 'SPACE_TIME_CONFLICT') break;
    }
    made.reservation = see(created, 201).body.reservationId;
    see(await reserve(member, value), 409, 'SPACE_TIME_CONFLICT');
    see(await member.request(`reservations/${made.reservation}`), 200);
    see(await member.request('admin/buildings'), 403);
  });

  await check('D-3', '운영자: 건물 등록과 조회', async see => {
    const created = see(await operator.request('admin/buildings', 'POST', { name: `DEMO-CHECK-${hex(4)}` }), 201).body;
    made.building = created.id ?? created.building?.id;
    see(await operator.request(`admin/buildings/${made.building}`), 200);
  });

  await check('D-4', '막은 기능은 403 DEMO_DISABLED', async see => {
    const visitor = makeClient(to, '203.0.113.40');
    see(await visitor.request('auth/session'), 200);
    for (const path of ['auth/login', 'auth/signup', 'auth/google/start', 'auth/password-reset-requests']) see(await visitor.request(path, 'POST', {}), 403, 'DEMO_DISABLED');
    see(await member.request('auth/password/change', 'POST', {}), 403, 'DEMO_DISABLED');
    see(await operator.request('auth/mfa/recovery-codes/rotate', 'POST', {}), 403, 'DEMO_DISABLED');
    see(await operator.request('admin/slack/status'), 403, 'DEMO_DISABLED');
  });

  await check('D-5', '초기화 뒤 이전 세션이 끝나고 만든 데이터가 사라지며 샘플은 남음', async (see, must) => {
    must(made.reservation && made.building, '앞 단계에서 데이터를 만들지 못함');
    if (!await waitForReset(async () => (await operator.request('auth/me')).status)) return { unverified: NO_RESET };
    see(await operator.request('auth/me'), 401);
    see(await member.request('auth/me'), 401);
    const next = await enter(see, 'OPERATOR');
    see(await next.request(`admin/buildings/${made.building}`), 404);
    see(await next.request(`reservations/${made.reservation}`), 404);
    see(await next.request(`admin/buildings/${SAMPLE.building}`), 200);
    see(await next.request('auth/logout', 'POST'), 204);
  });
}

// 브라우저는 https 주소로 열고, 이 프록시가 port-forward(http)로 넘긴다. Cloudflare 자리를 대신한다.
function startProxy(dir) {
  const server = https.createServer({ key: readFileSync(join(dir, 'edge.key')), cert: readFileSync(join(dir, 'edge.pem')) }, (request, response) => {
    const forward = http.request({ host: '127.0.0.1', port: to.port, method: request.method, path: request.url, headers: { ...request.headers, host: to.host } }, answer => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    forward.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.pipe(forward);
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function browser() {
  const [{ makeCertificates }, { openBrowser }] = await Promise.all([import('../scripts/lib/b7-platform-infra.mjs'), import('../scripts/lib/b8-ui.mjs')]);
  const dir = mkdtempSync(join(tmpdir(), 'space-hub-demo-check-'));
  let ui, server;
  const step = async work => {
    try { return await work(); } catch (error) {
      if (error instanceof Stop) throw error;
      throw new Stop(/^UI_/.test(error?.message ?? '') ? `화면에서 찾지 못함: ${error.message}` : '브라우저 오류');
    }
  };
  try {
    const { spki } = makeCertificates(dir);
    server = await startProxy(dir);
    ui = await openBrowser({ port: server.address().port, spki, artifacts: dir, host: to.host });
    const name = `DEMO-CHECK-${hex(4)}`;

    const opened = await check('B-1', '첫 화면: 역할 선택이 보이고 로그인·가입은 보이지 않음', (see, must) => step(async () => {
      await ui.go('/');
      await ui.waitText('가입 없이');
      must(!await ui.ev(() => /로그인|회원가입/.test(document.body.innerText)), '로그인이나 가입이 보임');
    }));
    if (!opened) return;

    await check('B-2', '회원: 입장하고 화면에서 예약', () => step(async () => {
      await ui.click('회원으로 체험');
      await ui.waitText('운영자로 전환');
      await ui.go('/timetable');
      await pause(800);
      await ui.choose('건물', '누리 별관');
      const day = new Date(Date.now() + 9 * 3_600_000 + (16 + Math.floor(Math.random() * 10)) * 86_400_000).toISOString().slice(0, 10);
      await ui.setDate('이용 날짜', day);
      await ui.click('현황 보기', { scope: 'button' });
      await ui.waitText('마루 회의실');
      await ui.click(`마루 회의실 ${day} `, { scope: 'button', exact: false });
      await pause(800);
      await ui.fill('예약 제목', name);
      await ui.click('예약하기', { scope: 'button' });
      await pause(1500);
      await ui.go('/my-reservations');
      await ui.waitText(name);
    }));

    await check('B-3', '운영자로 전환해 건물 등록, 막은 화면은 첫 화면으로 이동', () => step(async () => {
      await ui.click('운영자로 전환');
      await ui.waitText('회원으로 전환');
      await ui.go('/admin/buildings');
      await ui.waitText(SAMPLE.name);
      await ui.click('새 건물 등록');
      await ui.fill('건물명', name);
      await ui.click('건물 등록 확정');
      await ui.waitText(name);
      await ui.go('/admin/slack');
      await ui.waitFor(() => location.pathname === '/', 'closed page');
    }));

    await check('B-4', '초기화 뒤 안내가 나오고 다시 입장하면 만든 건물이 없음', (see, must) => step(async () => {
      if (!await waitForReset(() => ui.ev(async () => (await fetch('/api/auth/me')).status))) return { unverified: NO_RESET };
      await ui.ev(() => { window.dispatchEvent(new Event('focus')); });
      await ui.waitText('체험이 끝났습니다');
      await ui.click('운영자로 체험');
      await ui.waitText('회원으로 전환');
      await ui.go('/admin/buildings');
      await ui.waitText(SAMPLE.name);
      must(!await ui.hasText(name), '초기화 전 건물이 남아 있음');
      await ui.click('나가기');
      await ui.waitText('가입 없이');
    }));

    await check('B-5', '브라우저 오류와 보안 정책(CSP) 위반이 없음', async (see, must) => {
      const { csp, exceptions, console: messages } = ui.problems;
      must(!csp.length && !exceptions.length && !messages.length, `CSP ${csp.length}, 예외 ${exceptions.length}, 콘솔 오류 ${messages.length}`);
    });
  } finally {
    await ui?.close();
    server?.closeAllConnections();
    server?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

const stages = { api, browser };
try {
  let positionals;
  try { ({ values: options, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true })); }
  catch { throw new Stop('알 수 없는 옵션이 있습니다. qa/acceptance/demo-README.md를 확인해 주세요.'); }
  const stage = positionals[0];
  if (positionals.length !== 1 || !Object.hasOwn(stages, stage)) throw new Stop(`하나를 지정해 주세요: ${Object.keys(stages).join(', ')}`);
  if (!options.base) throw new Stop('--base가 필요합니다.');
  waitMs = Number(options['wait-minutes']) * 60_000;
  if (!(waitMs >= 0 && waitMs <= 180 * 60_000)) throw new Stop('--wait-minutes는 0~180입니다.');
  to = target({ base: options.base, host: options.host, 'ip-header': 'X-Real-IP' });
  await requireDemo();
  await stages[stage]();
  const { PASS, FAIL, UNVERIFIED } = report.counts;
  console.log(`결과(${stage}): 통과 ${PASS}, 실패 ${FAIL}, 확인 불가 ${UNVERIFIED}`);
  process.exitCode = FAIL ? 1 : UNVERIFIED ? 3 : 0;
} catch (error) {
  console.error(`중단: ${error instanceof Stop ? error.message : '예상하지 못한 오류'}`);
  process.exitCode = 2;
}
