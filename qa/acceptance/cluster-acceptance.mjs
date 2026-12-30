// 클러스터 수용 시험(P7a). 사용법과 순서: qa/acceptance/README.md
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { Stop, cookies, freshCode, hex, makeClient, makeReport, multipart, openState, readOperatorFile, syntheticPng, target } from './lib.mjs';

const OPTIONS = {
  base: { type: 'string' },
  state: { type: 'string' },
  'operator-file': { type: 'string' },
  host: { type: 'string', default: 'space-hub.jsnspace.com' },
  'ip-header': { type: 'string', default: 'X-Real-IP' },
  'operator-ip': { type: 'string', default: '203.0.113.10' },
  'member-ip': { type: 'string', default: '203.0.113.20' },
  'limit-ip': { type: 'string', default: '203.0.113.30' }
};
const WINDOW = 15 * 60_000;
const ALREADY = '한도보다 먼저 막힘: 같은 15분 안에 이미 시험했으면 다음 구간에 다시 실행';
const report = makeReport();
const { check } = report;
let options, to, state, data;

// ---- 공통 동작 ------------------------------------------------------------------------------------------------------
const need = (value, stage) => { if (!value) throw new Stop(`먼저 ${stage} 단계를 통과해야 합니다.`); return value; };
const newPassword = () => `Synth-${hex(12)}-Aa1`;
const operatorClient = () => makeClient(to, options['operator-ip'], data.operator.session);

async function login(ip, email, password) {
  const client = makeClient(to, ip);
  await client.request('auth/session');
  return { client, response: await client.request('auth/login', 'POST', { email, password }) };
}

async function changePassword(client, current, next) {
  return client.request('auth/password/change', 'POST', { currentPassword: current, newPassword: next, newPasswordConfirmation: next });
}

// 저장된 운영자 세션을 이어 쓰고, 끝났으면 다시 로그인한다. 관리 쓰기는 MFA 확인 뒤 5분이 지나면 재인증한다.
async function operator() {
  need(data.done.mfa, 'mfa');
  let client = operatorClient();
  if ((await client.request('admin/buildings')).status !== 200) {
    const again = await login(options['operator-ip'], data.operator.email, data.operator.password);
    if (again.response.status !== 200) throw new Stop(`운영자 로그인 실패(${again.response.status})`);
    client = again.client;
    data.operator.session = client.session;
    const verified = await client.request('auth/mfa/verify', 'POST', { code: await freshCode(state) });
    if (verified.status !== 200) throw new Stop(`운영자 MFA 확인 실패(${verified.status})`);
  }
  const withReauth = async send => {
    const first = await send();
    if (first.code !== 'MFA_FRESH_REQUIRED') return first;
    const again = await client.request('auth/mfa/reauth', 'POST', { password: data.operator.password, code: await freshCode(state) });
    if (again.status !== 200) throw new Stop(`운영자 재인증 실패(${again.status})`);
    return send();
  };
  return { ...client, request: (...args) => withReauth(() => client.request(...args)), withReauth, once: client.request };
}

async function member(label) {
  const who = need(data.members[label]?.approved && data.members[label], 'booking');
  const client = makeClient(to, options['member-ip'], who.session ?? undefined);
  if (who.session && (await client.request('auth/account/profile')).status === 200) return client;
  const again = await login(options['member-ip'], who.email, who.password);
  if (again.response.status !== 200) throw new Stop(`회원 로그인 실패(${again.response.status})`);
  who.session = again.client.session;
  return again.client;
}

const parsed = response => {
  let body = null;
  try { body = JSON.parse(response.raw.toString('utf8')); } catch { /* JSON이 아님 */ }
  return { status: response.status, headers: response.headers, raw: response.raw, body, code: body?.error?.code };
};
const tomorrow = () => new Date(Date.now() + 9 * 3_600_000 + 86_400_000).toISOString().slice(0, 10);
const slot = (from, until) => ({ startAt: `${tomorrow()}T${from}:00+09:00`, endAt: `${tomorrow()}T${until}:00+09:00` });
const book = (client, value) => client.request(`spaces/${data.ids.space}/reservations`, 'POST', value, { 'Idempotency-Key': randomUUID() });
const photoPath = () => `buildings/${data.ids.building}/floors/${data.ids.floor}/spaces/${data.ids.space}/photos`;

// ---- 단계 -----------------------------------------------------------------------------------------------------------
const stages = {
  // 1. 임시 비밀번호로 로그인하고 세션을 저장한다.
  async login() {
    const input = readOperatorFile(options['operator-file']);
    Object.assign(data.operator, { email: input.email, temporary: input.password });

    await check('준비', '상태 확인 경로 응답(live, ready)', async see => {
      const client = makeClient(to, options['operator-ip']);
      see(await client.request('health/live'), 200);
      see(await client.request('health/ready'), 200);
    });
    await check('T-S4', '틀린 Origin, 빈 CSRF 토큰, 위조 CSRF 토큰으로 로그인하면 거부', async see => {
      const client = makeClient(to, options['operator-ip']);
      see(await client.request('auth/session'), 200);
      const body = { email: `nobody-${hex(6)}@example.invalid`, password: newPassword() };
      see(await client.request('auth/login', 'POST', body, { Origin: 'https://evil.example' }), 403);
      see(await client.request('auth/login', 'POST', body, { 'X-CSRF-Token': '' }), 403);
      see(await client.request('auth/login', 'POST', body, { 'X-CSRF-Token': 'A'.repeat(43) }), 403);
      see(await client.request('auth/login', 'POST', body), 401, 'INVALID_CREDENTIALS');
    });
    data.done.login = await check('T-S4', '최초 운영자 로그인(임시 비밀번호), 비밀번호를 바꾸기 전에는 다른 기능 거부', async see => {
      const { client, response } = await login(options['operator-ip'], input.email, input.password);
      see(response, 200);
      data.operator.session = client.session;
      see(await client.request('buildings'), 403, 'PASSWORD_CHANGE_REQUIRED');
    });
    await check('T-S4', '지금까지 받은 모든 쿠키가 Secure, HttpOnly, SameSite=Lax', async (_see, must) => {
      must(cookies.length > 0, '받은 쿠키가 없음');
      must(cookies.every(cookie => cookie.secure && cookie.httpOnly && cookie.lax), '속성이 빠진 쿠키가 있음');
    });
  },

  // 2. 비밀번호를 바꾸고 새 비밀번호로 다시 로그인한다.
  async password() {
    need(data.done.login, 'login');
    data.done.password = await check('T-S4', '비밀번호 변경 뒤 새 비밀번호로 로그인, 비밀번호 변경 요구가 사라짐', async see => {
      const next = newPassword();
      see(await changePassword(operatorClient(), data.operator.temporary, next), 200);
      data.operator.password = next;
      const { client, response } = await login(options['operator-ip'], data.operator.email, next);
      see(response, 200);
      data.operator.session = client.session;
      see(await client.request('auth/account/profile'), 200);
      see(await client.request('admin/buildings'), 403);
    });
    data.done.reissued = false;
  },

  // 3. 저장된 세션이 계속 살아 있는지 본다. 재발급 Job을 실행하기 직전에 돌린다.
  async session() {
    need(data.done.password, 'password');
    data.done.session = await check('T-S8', '저장해 둔 운영자 세션으로 다시 요청해도 유지', async see => {
      see(await operatorClient().request('auth/account/profile'), 200);
    });
  },

  // 4. 관리자가 BOOTSTRAP_REISSUE=true Job을 실행한 뒤: 같은 세션은 401, 새 임시 비밀번호로 처음부터 다시.
  async reissued() {
    need(data.done.session, 'session');
    const input = readOperatorFile(options['operator-file']);
    if (input.password === data.operator.temporary) throw new Stop('--operator-file에 재발급한 새 임시 비밀번호가 필요합니다.');
    await check('T-S8', '재발급 전에 쓰던 같은 세션은 401', async see => {
      see(await operatorClient().request('auth/account/profile'), 401);
    });
    await check('T-S8', '재발급 전 비밀번호로는 로그인 불가', async see => {
      see((await login(options['operator-ip'], data.operator.email, data.operator.password)).response, 401, 'INVALID_CREDENTIALS');
    });
    data.done.reissued = await check('T-S8', '새 임시 비밀번호로 로그인하고 비밀번호를 다시 변경', async see => {
      const first = await login(options['operator-ip'], data.operator.email, input.password);
      see(first.response, 200);
      see(await first.client.request('buildings'), 403, 'PASSWORD_CHANGE_REQUIRED');
      const next = newPassword();
      see(await changePassword(first.client, input.password, next), 200);
      Object.assign(data.operator, { temporary: input.password, password: next });
      const second = await login(options['operator-ip'], data.operator.email, next);
      see(second.response, 200);
      data.operator.session = second.client.session;
    });
    data.done.session = false;
  },

  // 5. MFA를 등록한다. 등록한 뒤에는 재발급이 거부된다.
  async mfa() {
    need(data.done.password, 'password');
    data.done.mfa = await check('T-S4', 'MFA 등록 전 운영 기능 거부, 등록 뒤 허용', async (see, must) => {
      const client = operatorClient();
      see(await client.request('admin/buildings'), 403);
      const start = see(await client.request('auth/mfa/enrollment/start', 'POST', { password: data.operator.password }), 200);
      must(typeof start.body?.secret === 'string', '등록 정보가 없음');
      data.operator.mfaSecret = start.body.secret;
      see(await client.request('auth/mfa/enrollment/confirm', 'POST', { enrollmentId: start.body.enrollmentId, code: await freshCode(state) }), 200);
      see(await client.request('admin/buildings'), 200);
    });
    await check('T-S8', '새로 로그인하면 MFA 확인 전에는 거부, 확인 뒤 허용', async see => {
      need(data.done.mfa, 'mfa');
      const { client, response } = await login(options['operator-ip'], data.operator.email, data.operator.password);
      see(response, 200);
      see(await client.request('admin/buildings'), 403);
      see(await client.request('auth/mfa/verify', 'POST', { code: await freshCode(state) }), 200);
      data.operator.session = client.session;
      see(await client.request('admin/buildings'), 200);
    });
  },

  // 6. 합성 회원 가입 → 승인 → 공간 준비 → 예약 → 겹치는 예약 409
  async booking() {
    const admin = await operator();
    await check('T-S4', '운영자 쓰기 요청도 틀린 Origin과 위조 CSRF 토큰이면 거부', async see => {
      const body = { name: `P7A-DENIED-${data.runId}` };
      see(await admin.once('admin/buildings', 'POST', body, { Origin: 'https://evil.example' }), 403);
      see(await admin.once('admin/buildings', 'POST', body, { 'X-CSRF-Token': 'A'.repeat(43) }), 403);
    });
    for (const label of ['a', 'b']) {
      if (data.members[label]?.approved) continue;
      await check('T-S2', `합성 회원 ${label.toUpperCase()} 가입 → 승인 전 이용 거부 → 운영자 승인 → 로그인`, async (see, must) => {
        const who = { email: `p7a-${data.runId}-${label}-${hex(2)}@example.invalid`, name: `P7A ${data.runId} ${label}`, password: newPassword() };
        const visitor = makeClient(to, options['member-ip']);
        see(await visitor.request('auth/session'), 200);
        see(await visitor.request('auth/signup', 'POST', { email: who.email, name: who.name, department: 'P7A synthetic', password: who.password, noticeVersion: 'local-signup-v1' }), 201);
        data.members[label] = who;
        const pending = await login(options['member-ip'], who.email, who.password);
        see(pending.response, 200);
        see(await pending.client.request('buildings'), 403);

        let found = null, cursor = null;
        do {
          const query = new URLSearchParams({ status: 'PENDING', limit: '20', ...(cursor ? { cursor } : {}) });
          const page = await admin.request(`admin/membership-applications?${query}`);
          if (page.status !== 200) see(page, 200);
          found = page.body.items.find(item => JSON.stringify(item).includes(who.email));
          cursor = page.body.nextCursor ?? null;
        } while (!found && cursor);
        must(found, '가입 신청이 운영자 목록에 없음');
        see(await admin.request(`admin/membership-applications/${found.id ?? found.applicationId}/approve`, 'POST', { expectedVersion: found.version }), 200);

        const active = await login(options['member-ip'], who.email, who.password);
        see(active.response, 200);
        see(await active.client.request('buildings'), 200);
        Object.assign(who, { approved: true, session: active.client.session });
      });
    }
    if (!data.ids.space) await check('T-S2', '건물 → 층 → 회의실 등록, 운영 시간 설정', async (see, must) => {
      const building = await admin.request('admin/buildings', 'POST', { name: `P7A-${data.runId}-${hex(2)}` });
      see(building, 201);
      data.ids = { building: building.body.id ?? building.body.building?.id };
      state.save();
      const floor = see(await admin.request(`admin/buildings/${data.ids.building}/floors`, 'POST', { name: '1F', sortOrder: 1 }), 201);
      data.ids.floor = floor.body.id ?? floor.body.floor?.id;
      const policy = see(await admin.request(`admin/buildings/${data.ids.building}/operating-policy`), 200);
      const windows = Array.from({ length: 7 }, (_, weekday) => ({ weekday, start: '00:00', end: '24:00' }));
      see(await admin.request(`admin/buildings/${data.ids.building}/operating-policy`, 'PUT', { expectedVersion: policy.body.version ?? 0, mode: 'WEEKLY', windows }), 200);
      const space = see(await admin.request(`admin/buildings/${data.ids.building}/floors/${data.ids.floor}/spaces`, 'POST', { name: `Room ${data.runId}`, type: 'MEETING_ROOM', capacity: 6, guide: null, amenityIds: [] }), 201);
      must(space.body.id ?? space.body.space?.id, '공간 ID가 없음');
      data.ids.space = space.body.id ?? space.body.space?.id;
    });
    data.done.booking = await check('T-S2', '예약 생성 성공, 다른 회원의 겹치는 예약은 409, 이어지는 시간은 성공, 취소한 시간은 다시 예약 가능', async see => {
      need(data.ids.space, 'booking의 공간 준비');
      const [a, b] = [await member('a'), await member('b')];
      const first = see(await book(a, { title: 'P7A first', ...slot('10:00', '11:00') }), 201);
      see(await book(b, { title: 'P7A overlap', ...slot('10:30', '11:30') }), 409, 'SPACE_TIME_CONFLICT');
      const next = see(await book(b, { title: 'P7A next', ...slot('11:00', '11:30') }), 201);
      see(await a.request(`reservations/${first.body.reservationId}/cancel`, 'POST', { version: 1 }), 200);
      see(await b.request(`reservations/${next.body.reservationId}/cancel`, 'POST', { version: 1 }), 200);
      const again = see(await book(b, { title: 'P7A again', ...slot('10:00', '11:00') }), 201);
      see(await b.request(`reservations/${again.body.reservationId}/cancel`, 'POST', { version: 1 }), 200);
    });
  },

  // 7. 사진 업로드 → 조회 → 한도 초과 → 삭제
  async photos() {
    need(data.done.booking, 'booking');
    const admin = await operator(), a = await member('a');
    const version = async () => (await admin.request(`admin/${photoPath()}`)).body?.spaceVersion;
    const upload = async bytes => {
      const form = multipart({ expectedVersion: String(await version()) }, { name: 'room.png', type: 'image/png', bytes });
      return admin.withReauth(async () => parsed(await admin.raw(`admin/${photoPath()}`, 'POST', form.body, form.headers)));
    };
    let photo = null;
    await check('T-S7', '운영자 사진 업로드, 회원 조회(image/webp, no-store, nosniff)', async (see, must) => {
      see(await upload(syntheticPng()), 201);
      const list = see(await a.request(photoPath()), 200);
      photo = list.body.photos.at(-1)?.id;
      must(photo, '업로드한 사진이 목록에 없음');
      const content = see(parsed(await a.raw(`${photoPath()}/${photo}/content`)), 200);
      must(content.headers['content-type'] === 'image/webp' && content.headers['cache-control'] === 'no-store' && content.headers['x-content-type-options'] === 'nosniff', '응답 헤더가 다름');
      must(content.raw.subarray(0, 4).toString() === 'RIFF' && content.raw.subarray(8, 12).toString() === 'WEBP', '이미지 형식이 다름');
    });
    await check('T-S7', '사진 1장 5,000,000바이트 초과는 앱이 413 PHOTO_TOO_LARGE로 거부', async see => {
      see(await upload(Buffer.concat([syntheticPng(), Buffer.alloc(5_000_001)])), 413, 'PHOTO_TOO_LARGE');
    });
    await check('T-S7', '요청 6,000,000바이트 초과(NGINX 한도 8MiB 이내)도 앱이 413 PHOTO_TOO_LARGE로 거부', async see => {
      see(await upload(Buffer.concat([syntheticPng(), Buffer.alloc(6_500_000)])), 413, 'PHOTO_TOO_LARGE');
    });
    await check('T-S7', '회원은 사진을 올릴 수 없음', async see => {
      const form = multipart({ expectedVersion: '1' }, { name: 'room.png', type: 'image/png', bytes: syntheticPng(64, 64) });
      see(parsed(await a.raw(`admin/${photoPath()}`, 'POST', form.body, form.headers)), 403);
    });
    await check('T-S7', '사진 삭제 뒤 조회하면 404', async see => {
      need(photo, '사진 업로드');
      see(await admin.request(`admin/${photoPath()}/${photo}`, 'DELETE', { expectedVersion: await version() }), 200);
      see(parsed(await a.raw(`${photoPath()}/${photo}/content`)), 404, 'PHOTO_NOT_FOUND');
    });
  },

  // 8. 요청 제한. 15분 단위로 세므로 마지막에 돌린다.
  async limits() {
    need(data.done.booking, 'booking');
    // 서버는 매시 0·15·30·45분에 새로 센다. 시험 도중 구간이 바뀌면 결과가 틀리므로 5분보다 적게 남았으면 기다린다.
    const left = WINDOW - Date.now() % WINDOW;
    if (left < 300_000) {
      console.log(`제한 구간이 곧 바뀌어 ${Math.ceil(left / 1000)}초 기다립니다.`);
      await new Promise(resolve => setTimeout(resolve, left + 2000));
    }
    await check('T-S9', '계정별 제한: 틀린 비밀번호 5번은 401, 6번째는 429, 다른 계정은 영향 없음', async see => {
      const email = `nobody-${hex(6)}@example.invalid`;
      for (let count = 0; count < 5; count++) see((await login(options['member-ip'], email, newPassword())).response, 401, 'INVALID_CREDENTIALS');
      see((await login(options['member-ip'], email, newPassword())).response, 429, 'AUTH_RATE_LIMITED');
      see((await login(options['member-ip'], `nobody-${hex(6)}@example.invalid`, newPassword())).response, 401, 'INVALID_CREDENTIALS');
    });
    await check('T-S9', '회원별 제한: 참석자 검색은 15분에 120번까지, 다른 회원은 영향 없음', async (see, must) => {
      const [a, b] = [await member('a'), await member('b')];
      const search = client => client.request('reservation-participants/search', 'POST', { query: 'P7A' });
      let count = 0, last;
      do { last = await search(a); count++; } while (last.status === 200 && count < 130);
      see(last, 429, 'AUTH_RATE_LIMITED');
      must(count <= 121, '제한이 늦게 걸림');
      see(await search(b), 200);
      if (count < 121) return { unverified: ALREADY };
    });
    await check('T-S9', 'IP별 제한: 한 IP의 로그인 시도는 15분에 300번까지, 다른 IP는 영향 없음', async (see, must) => {
      const attempt = async ip => (await login(ip, `nobody-${hex(6)}@example.invalid`, newPassword())).response;
      let count = 0, last;
      do { last = await attempt(options['limit-ip']); count++; } while (last.status === 401 && count < 310);
      see(last, 429, 'AUTH_RATE_LIMITED');
      must(count <= 301, '제한이 늦게 걸림');
      const other = await attempt('203.0.113.31');
      if (other.status === 429) return { unverified: '다른 IP도 막힘: 앞단이 IP 헤더를 덮어써 IP를 구분할 수 없음(README 참고)' };
      see(other, 401, 'INVALID_CREDENTIALS');
      if (count < 301) return { unverified: ALREADY };
    });
  },

  // 9. 이 스크립트가 만든 건물(층·공간·사진·예약 포함)을 지우고 세션을 끝낸다.
  async cleanup() {
    const admin = await operator();
    if (data.ids.building) await check('정리', '이 스크립트가 만든 건물 삭제(층·공간·예약 포함)', async (see, must) => {
      const path = `admin/buildings/${data.ids.building}`;
      const current = see(await admin.request(path), 200);
      must((current.body.name ?? current.body.building?.name ?? '').startsWith(`P7A-${data.runId}-`), '이름이 이 실행의 것이 아니라 삭제하지 않음');
      // 확인 토큰은 세션에 묶여 있고 재인증하면 세션이 바뀌므로, 재인증 뒤에는 미리보기부터 다시 받는다.
      const removed = await admin.withReauth(async () => {
        const preview = see(await admin.once(`${path}/deletion-preview`), 200);
        return admin.once(path, 'DELETE', { confirmationToken: preview.body.confirmationToken });
      });
      see(removed, 204);
      see(await admin.request(path), 404);
      data.ids = {};
      data.done.booking = false;
    });
    await check('정리', '합성 회원과 운영자 로그아웃', async see => {
      for (const label of Object.keys(data.members)) {
        if (!data.members[label].approved) continue;
        see(await (await member(label)).request('auth/logout', 'POST'), 204);
        delete data.members[label].session;
      }
      see(await admin.once('auth/logout', 'POST'), 204);
      data.operator.session = { cookies: {}, csrf: null };
    });
  }
};

// ---- 실행 -----------------------------------------------------------------------------------------------------------
try {
  let positionals;
  try { ({ values: options, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true })); }
  catch { throw new Stop('알 수 없는 옵션이 있습니다. qa/acceptance/README.md를 확인해 주세요.'); }
  const stage = positionals[0];
  if (positionals.length !== 1 || !Object.hasOwn(stages, stage)) throw new Stop(`단계 하나를 지정해 주세요: ${Object.keys(stages).join(', ')}`);
  if (!options.base || !options.state) throw new Stop('--base와 --state가 필요합니다.');
  to = target(options);
  state = openState(options.state);
  data = state.data;
  try { await stages[stage](); } finally { state.save(); }
  const { PASS, FAIL, UNVERIFIED } = report.counts;
  console.log(`결과(${stage}): 통과 ${PASS}, 실패 ${FAIL}, 확인 불가 ${UNVERIFIED}`);
  process.exitCode = FAIL ? 1 : UNVERIFIED ? 3 : 0;
} catch (error) {
  console.error(`중단: ${error instanceof Stop ? error.message : '예상하지 못한 오류'}`);
  process.exitCode = 2;
}
