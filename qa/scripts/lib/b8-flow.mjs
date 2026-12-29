// B8-01: the whole core flow in real browsers (headless Chrome, 1440x900, light, HTTPS, no shim).
// Three browser profiles: admin, member A (direct sign-up), member B (fake Google sign-up). Steps are text/label based.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { openBrowser } from './b8-ui.mjs';
import { totp, freshCode } from './b7-platform-infra.mjs';
import { fakeIdentity, fakeMessages } from './b8-env.mjs';
import * as api from './b8-api.mjs';

const submit = async (ui, pattern, exclude = /로그인|계정|취소|이동/) => {
  const label = (await ui.summary()).buttons.map(item => item.replace(/^\[x\]/, '')).find(item => pattern.test(item) && !exclude.test(item));
  if (!label) throw new Error(`UI_NO_BUTTON ${pattern}`);
  await ui.click(label, { scope: 'button' });
};
const loginAs = async (ui, email, password) => {
  await ui.go('/login');
  await ui.fill('이메일', email);
  await ui.fill('비밀번호', password);
  await ui.click('로그인', { scope: 'button[type=submit],button' });
  await delay(1200);
};
const adminMfa = async (ui, admin) => {
  await ui.go('/security/mfa');
  await ui.waitText('인증 앱 번호 확인');
  await ui.fill('6자리', await freshCode(admin.mfaSecret, admin.mfaState));
  await submit(ui, /^추가 인증$/, /$^/);
  await delay(1000);
};

export function flowSteps({ ui, mA, mB, env, data }) {
  const s = [];
  const add = (name, run, group) => s.push({ name, run, group });
  const { admin, building, memberA, memberB } = data;

  // ---- 1. administrator onboarding (as proven in B7) ------------------------------------------------------------
  if (!data.resume) {
    add('admin: login with the temporary password', async () => { await loginAs(ui, admin.email, admin.temp); await ui.waitText('비밀번호 최초 변경'); }, 'onboarding');
    add('admin: change the temporary password', async () => {
      await ui.fill('현재 비밀번호', admin.temp); await ui.fill('새 비밀번호', admin.pw); await ui.fill('새 비밀번호 확인', admin.pw);
      await submit(ui, /변경/); await ui.waitText('다시 로그인');
    }, 'onboarding');
    add('admin: login with the new password and open the MFA setup', async () => { await loginAs(ui, admin.email, admin.pw); await ui.go('/security/mfa'); await ui.waitText('추가 인증을 설정하세요'); }, 'onboarding');
    add('admin: MFA enrolment (secret shown once, TOTP confirmed)', async () => {
      await ui.fill('비밀번호', admin.pw); await submit(ui, /등록 시작|시작|확인/);
      await ui.waitFor(() => !!document.querySelector('.mfa-secret'), 'secret shown');
      admin.mfaSecret = env.run.remember(await ui.ev(() => document.querySelector('.mfa-secret').textContent.trim()));
      admin.mfaState.lastStep = Math.floor(Date.now() / 30000);
      await ui.fill('인증', totp(admin.mfaSecret));
      await submit(ui, /등록 확정/);
      await ui.waitFor(() => /복구 코드|등록되었|완료/.test(document.body.innerText), 'enrolment result');
    }, 'onboarding');
    add('admin: acknowledge the one-time recovery codes', async () => { await ui.click('안전하게 보관했습니다'); await delay(800); }, 'onboarding');
  } else {
    add('admin: login (password + MFA code)', async () => { await loginAs(ui, admin.email, admin.pw); await adminMfa(ui, admin); }, 'onboarding');
  }

  // ---- 2. building, floors, rooms, photo, hours -----------------------------------------------------------------
  add('admin: register a building', async () => {
    await ui.go('/admin/buildings'); await delay(800);
    await ui.click('새 건물 등록'); await ui.fill('건물명', building.name); await ui.click('건물 등록 확정');
    await ui.waitText(building.name); await delay(800);
  }, 'setup');
  add('admin: register floor 1F', async () => {
    await ui.click(building.name, { scope: 'button', exact: false }); await delay(600);
    await ui.click('층', { scope: 'button' }); await delay(800);
    await ui.click('층 등록'); await ui.fill('층 이름', building.floor); await ui.click('층 등록 확정');
    await ui.waitText('층을 등록했습니다'); await delay(600);
  }, 'setup');
  add('admin: register the meeting room', async () => {
    await ui.click('공간', { scope: 'button' }); await delay(600);
    await ui.choose('공간을 조회할 층', building.floor);
    await ui.click('공간 등록'); await ui.fill('공간 이름', building.meeting); await ui.fill('정원', '8');
    await ui.click('공간 등록 확정'); await ui.waitText(building.meeting); await delay(600);
  }, 'setup');
  add('admin: register the counseling room', async () => {
    await ui.click('공간 등록'); await ui.fill('공간 이름', building.counsel); await ui.choose('공간 유형', '상담실'); await ui.fill('정원', '4');
    await ui.click('공간 등록 확정'); await ui.waitText(building.counsel); await delay(600);
  }, 'setup');
  add('admin: upload a photo of the meeting room', async () => {
    await ui.click(building.meeting, { scope: 'button', exact: false }); await delay(600);
    await ui.click('사진 관리 펼치기', { scope: 'button', exact: false });
    await ui.upload(data.imagePath); await ui.click('선택한 사진 업로드');
    await ui.waitFor(() => /업로드했습니다|등록했습니다|사진 1|1번 사진/.test(document.body.innerText) || !!document.querySelector('.space-photo-thumbnails img'), 'photo uploaded', [], 200);
    await delay(600);
  }, 'setup');
  add('admin: set the operating hours (every day 00:00-24:00)', async () => {
    await ui.click('운영 시간·휴무', { scope: 'button' }); await delay(900);
    await ui.click('운영 시간 수정'); await delay(700);
    await submit(ui, /저장|확정|적용/, /취소|삭제|이전|다음|새로/); await delay(1200);
  }, 'setup');

  add('admin: Slack settings (check connection, default and admin channel, save, test message)', async () => {
    await ui.go('/admin/slack'); await ui.waitText('연결 상태'); await delay(800);
    await ui.click('다시 확인', { scope: 'button' }); await delay(1200);
    await ui.waitText('CONNECTED').catch(() => ui.waitText('연결됨'));
    const channel = async (index, id) => {
      await ui.fill('채널 ID', id, { nth: index });
      await ui.ev(index => { const input = document.querySelectorAll('input[placeholder="C0123ABCD"]')[index]; [...input.closest('.slack-channel-input').querySelectorAll('button')].find(b => b.textContent.trim() === '확인').click(); }, index);
      await delay(1500);
    };
    await channel(0, 'CQAB8PUBLIC1'); await channel(1, 'CQAB8ADMIN1');
    const saveDisabled = (await ui.summary()).buttons.includes('[x]설정 저장');
    if (!saveDisabled) { await ui.click('설정 저장', { scope: 'button' }); await ui.waitText('알림 설정을 저장했습니다'); await delay(500); } else data.slackPreSaved = true;
    await ui.click('테스트 발송', { scope: 'button' }); await delay(500);
    await ui.click('다음', { scope: 'button' }); await delay(400);
    await ui.click('발송', { scope: 'button', exact: true }); await delay(1500);
  }, 'slack-admin');

  // ---- 3. sign-up, review ----------------------------------------------------------------------------------------
  add('member A: direct sign-up on the sign-up screen', async () => {
    await mA.go('/signup');
    await mA.fill('이메일', memberA.email); await mA.fill('이름', memberA.name); await mA.fill('부서', memberA.department);
    await mA.fill('비밀번호', memberA.password); await mA.fill('비밀번호 확인', memberA.password);
    await mA.click('가입 신청', { scope: 'button[type=submit],button' });
    await mA.waitFor(() => location.pathname === '/signup-complete' || /접수/.test(document.body.innerText), 'sign-up accepted');
  }, 'signup');
  add('member B: Google sign-up through the fake Google (consent, profile form, application)', async () => {
    await fakeIdentity(env, { sub: `qa-ui-${memberB.email}`, email: memberB.email, ev: true, variant: 'ok' });
    await mB.go('/login');
    await mB.click('Google로 계속하기', { scope: 'button' });
    await mB.waitFor(() => location.pathname.startsWith('/auth/google/complete') || location.pathname.startsWith('/signup/google'), 'back from Google', [], 200);
    await mB.waitText('서비스 가입 정보');
    await mB.fill('이름', memberB.name); await mB.fill('부서', memberB.department);
    await submit(mB, /가입 신청/, /취소|로그인/);
    await mB.waitText('승인');
  }, 'signup');
  const reviewClick = async (name, ...labels) => {
    await ui.go('/admin/membership-applications');
    await ui.waitText(name);
    await ui.click(name, { scope: 'button,li,a,[role=button],article', exact: false }); await delay(500);
    for (const label of labels) { await ui.click(label); await delay(500); }
  };
  add('admin: approve member A on the review screen', async () => {
    await reviewClick(memberA.name, '승인 준비', '승인 확정');
    await ui.waitFor(() => !document.body.innerText.includes('승인하시겠습니까'), 'approval applied'); await delay(800);
  }, 'review');
  add('admin: reject member B with a reason', async () => {
    await ui.go('/admin/membership-applications'); await ui.waitText(memberB.name);
    await ui.click(memberB.name, { scope: 'button,li,a,[role=button],article', exact: false }); await delay(500);
    await ui.click('반려 준비'); await delay(400);
    await ui.fill('반려 사유', data.rejectReason);
    await ui.click('반려 확정'); await delay(1000);
    await ui.waitFor(() => !document.body.innerText.includes('반려 확정'), 'rejection applied');
  }, 'review');
  add('member B: sees the rejection reason and re-applies with a corrected profile', async () => {
    await fakeIdentity(env, { sub: `qa-ui-${memberB.email}`, email: memberB.email, ev: true, variant: 'ok' });
    await mB.go('/login');
    await mB.click('Google로 계속하기', { scope: 'button' });
    await mB.waitText('반려');
    if (!(await mB.hasText(data.rejectReason))) throw new Error('UI_REJECTION_REASON_NOT_SHOWN');
    await mB.click('정보 수정 후 재신청', { scope: 'button,a' }); await delay(500);
    await mB.fill('이름', memberB.name2); await mB.click('재신청 내용 확인'); await delay(400);
    await mB.click('재신청 확정'); await delay(1200);
    memberB.name = memberB.name2;
  }, 'review');
  add('admin: approves the re-application', async () => {
    await reviewClick(memberB.name, '승인 준비', '승인 확정'); await delay(1000);
  }, 'review');

  add('member B: signs in with Google after the approval', async () => {
    await fakeIdentity(env, { sub: `qa-ui-${memberB.email}`, email: memberB.email, ev: true, variant: 'ok' });
    await mB.go('/login');
    await mB.click('Google로 계속하기', { scope: 'button' });
    await mB.waitFor(() => !location.pathname.startsWith('/auth/google') && location.pathname !== '/login', 'signed in', [], 200);
    await delay(800);
  }, 'review');

  // ---- 4. member books ---------------------------------------------------------------------------------------------
  add('member A: logs in and opens the space search', async () => { await loginAs(mA, memberA.email, memberA.password); await mA.go('/spaces'); await delay(1000); }, 'booking');
  add('member A: links Slack with the DM code (Slack 계정 연결 -> code from the DM -> 코드 확인)', async () => {
    await mA.go('/account'); await mA.waitText('Slack 알림'); await delay(600);
    const mark = (await fakeMessages(env)).length;
    await mA.click('Slack 계정 연결', { scope: 'button' }); await delay(1500);
    let code = null;
    for (let i = 0; i < 20 && !code; i++) { code = (await fakeMessages(env)).slice(mark).filter(m => /^D/.test(m.channel) && /연결 확인 코드/.test(m.text)).at(-1)?.text.match(/(\d{6})/)?.[1]; if (!code) await delay(500); }
    if (!code) throw new Error('UI_NO_DM_CODE');
    await mA.fill('확인 코드', code); await mA.click('코드 확인', { scope: 'button' });
    await mA.waitText('연결됨');
  }, 'slack-member');
  add('member A: opens the booking dialog for the meeting room', async () => {
    await mA.go('/spaces'); await delay(800);
    await mA.choose('건물', building.name); await mA.choose('층', building.floor);
    await mA.setDate('이용 날짜', data.day); await mA.choose('시작 시간', '10:00'); await mA.choose('종료 시간', '10:30');
    await mA.click('검색', { scope: 'button' }); await mA.waitText(building.meeting); await delay(500);
    await mA.click(`${building.meeting} 예약하기`, { scope: 'button,a' }); await delay(900);
    await mA.click(`${building.meeting} ${data.day} 10:00 예약`, { scope: 'button' }); await delay(900);
  }, 'booking');
  add('member A: adds a member participant and a direct-entry guest, then books', async () => {
    await mA.fill('예약 제목', data.title);
    await mA.fill('회원 이름·부서 검색', memberB.name); await delay(1500);
    await mA.click('참석자 선택', { scope: 'button', exact: false }); await delay(500);
    await mA.click('찾는 사람이 없나요? 직접 입력', { scope: 'button' }); await delay(400);
    await mA.fill('이름 (필수)', data.guest.name); await mA.fill('소속 (선택)', data.guest.affiliation);
    await mA.click('직접 입력 추가', { scope: 'button' }); await delay(500);
    await mA.click('예약하기', { scope: 'button' });
    await mA.waitFor(() => /예약했습니다|예약이 확정|확정되었|예약됨/.test(document.body.innerText) || !document.body.innerText.includes('예약 닫기'), 'booking result', [], 200);
    await delay(800);
  }, 'booking');
  add('member A: sees the booking in my reservations with the roster', async () => {
    await mA.go('/my-reservations'); await mA.waitText(data.title);
    await mA.click(data.title, { scope: 'a,button', exact: false }); await delay(800);
  }, 'booking');
  add('member B (participant): sees the reservation in my reservations', async () => {
    await mB.go('/my-reservations'); await mB.waitText(data.title);
  }, 'booking');
  add('member A: changes the reservation to 11:00-11:30 and moves it to the counseling room', async () => {
    await mA.go('/my-reservations'); await mA.waitText(data.title);
    await mA.click(data.title, { scope: 'a,button', exact: false }); await delay(800);
    await mA.click('예약 변경', { scope: 'button' }); await delay(800);
    await mA.choose('공간', `${building.floor} · ${building.counsel} · 상담실 · 최대 4명`); await delay(900);
    await mA.choose('시작 시간', '11:00'); await mA.choose('종료 시간', '11:30 · 30분'); await delay(400);
    await mA.click('변경 저장', { scope: 'button' }); await delay(1500);
    await mA.waitFor(() => !document.body.innerText.includes('변경 저장'), 'edit saved');
  }, 'booking');
  add('member B: time-conflict screen (B opens the 14:00 slot, A takes it through the API, B submits)', async () => {
    await mB.go('/spaces'); await delay(600);
    await mB.choose('건물', building.name); await mB.choose('층', building.floor);
    await mB.setDate('이용 날짜', data.day); await mB.choose('시작 시간', '14:00'); await mB.choose('종료 시간', '14:30');
    await mB.click('검색', { scope: 'button' }); await mB.waitText(building.meeting); await delay(500);
    await mB.click(`${building.meeting} 예약하기`, { scope: 'button,a' }); await delay(900);
    await mB.click(`${building.meeting} ${data.day} 14:00 예약`, { scope: 'button' }); await delay(900);
    await mB.fill('예약 제목', `race ${data.title}`);
    data.ids = data.ids ?? { meeting: env.ownerSql(`SELECT id FROM app.spaces WHERE name='${building.meeting}'`).trim() };
    const taken = await api.book(await api.memberSession(env, memberA), data.ids.meeting, { title: 'took the slot first', ...api.slotOf(data.day, '14:00', '14:30') });
    if (taken.status !== 201) throw new Error('SETUP_RACE ' + taken.status + ' ' + taken.code);
    await mB.click('예약하기', { scope: 'button' }); await delay(2000);
    const page = await mB.ev(() => document.body.innerText.replace(/\s+/g, ' '));
    data.conflictText = page.match(/[^.]*(이미|겹|충돌|점유|이용 제한|예약할 수 없|다른 예약)[^.]*\./)?.[0]?.trim() ?? '';
    data.conflictSeen = data.conflictText.length > 0;
    await mB.shot('time-conflict');
  }, 'booking');
  add('member A: cancels the reservation with a reason', async () => {
    await mA.go('/my-reservations'); await mA.waitText(data.title);
    await mA.click(data.title, { scope: 'a,button', exact: false }); await delay(800);
    await mA.click('예약 취소', { scope: 'button' }); await delay(500);
    await mA.fill('취소 사유', 'QA cancel by organizer');
    await mA.click('예약 취소 확정', { scope: 'button' }); await delay(1200);
    await mA.waitText('취소');
  }, 'booking');
  // ---- 5. maintenance block over a reservation, forced cancellation, Slack linking ------------------------------------
  add('setup (API): member A books 12:00 and 13:00 so that the operator has reservations to block and cancel', async () => {
    const client = await api.memberSession(env, memberA);
    data.ids = { meeting: env.ownerSql(`SELECT id FROM app.spaces WHERE name='${building.meeting}'`).trim(), counsel: env.ownerSql(`SELECT id FROM app.spaces WHERE name='${building.counsel}'`).trim() };
    for (const [from, to, key] of [['12:00', '12:30', 'block'], ['13:00', '13:30', 'force']]) {
      const r = await api.book(client, data.ids.meeting, { title: `${key} target ${data.title}`, ...api.slotOf(data.day, from, to) });
      if (r.status !== 201) throw new Error('SETUP_BOOKING ' + r.status + ' ' + r.code);
      data[key + 'Id'] = r.body.reservationId;
    }
  }, 'block');
  add('admin: creates a maintenance block over the 12:00 reservation (preview shows 1 conflict, confirm, create)', async () => {
    await ui.go('/admin/space-blocks'); await delay(800);
    await ui.choose('건물', building.name); await delay(900);
    await ui.check(building.meeting);
    await ui.setDate('시작 날짜', data.day); await ui.select('시작 시각', '12:00');
    await ui.setDate('종료 날짜', data.day); await ui.select('종료 시각', '12:30');
    await ui.fill('차단 사유', data.blockReason);
    await ui.click('미리보기', { scope: 'button' });
    await ui.waitText('겹치는 예약 1건');
    await ui.check('운영자 취소됩니다');
    await ui.click('차단 생성', { scope: 'button', exact: false, nth: 0 });
    await ui.waitText('차단을 만들었습니다');
  }, 'block');
  add('admin: force-cancels the 13:00 reservation from the reservation list with a reason', async () => {
    await ui.go('/admin/reservations'); await delay(800);
    await ui.choose('건물', building.name); await ui.setDate('시작일', data.day); await ui.setDate('종료일', data.day);
    await ui.click('조회', { scope: 'button' }); await delay(1200);
    await ui.click('운영자 취소', { scope: 'button', exact: false });
    await ui.fill('취소 사유', data.forceReason);
    await ui.click('운영자 취소 확정', { scope: 'button' });
    await ui.waitText('운영자 취소했습니다');
  }, 'block');
  return s;
}

export async function runSteps(steps, record, { ui, others = [] }) {
  let ok = true;
  for (const [index, step] of steps.entries()) {
    if (!ok && step.group === 'onboarding') continue;
    try { await step.run(); record(step.name, 'PASS'); }
    catch (error) {
      const pages = [];
      for (const [label, browser] of [['admin', ui], ...others]) { try { pages.push(`${label}: ${JSON.stringify(await browser.summary()).slice(0, 650)}`); await browser.shot(`failure-${index}-${label}`); } catch { /* ignore */ } }
      record(step.name, 'FAIL', `${String(error.message).slice(0, 160)} | ${pages.join(' || ')}`);
      ok = false;
      return { ok, failedAt: index, group: step.group };
    }
  }
  return { ok, failedAt: null };
}
export { openBrowser, fakeMessages };

// ---- DB comparison after the UI run ---------------------------------------------------------------------------------
export async function compareWithDatabase(env, R, data, fakeMessages) {
  const { building, memberA, memberB } = data;
  const q = sql => env.ownerSql(sql).trim();
  await R.check('A-DB', 'database matches the screens: building, 1F, meeting room and counseling room (types, capacity), photo attached, operating hours 7 days', () => {
    assert.equal(q(`SELECT count(*) FROM app.buildings WHERE name='${building.name}'`), '1');
    assert.equal(q(`SELECT string_agg(sp.name||':'||sp.type::text||':'||sp.capacity||':'||sp.status::text, ',' ORDER BY sp.name) FROM app.spaces sp JOIN app.floors f ON f.id=sp."floorId" JOIN app.buildings b ON b.id=f."buildingId" WHERE b.name='${building.name}'`),
      [`${building.counsel}:CONSULTATION_ROOM:4:ACTIVE`, `${building.meeting}:MEETING_ROOM:8:ACTIVE`].sort().join(','));
    assert.ok(Number(q(`SELECT count(*) FROM app.space_photos ph JOIN app.spaces sp ON sp.id=ph."spaceId" WHERE sp.name='${building.meeting}'`)) >= 1, 'photo row');
    assert.ok(Number(q(`SELECT count(*) FROM app.photo_storage_objects WHERE state='ATTACHED'`)) >= 1, 'photo object');
    assert.equal(q(`SELECT count(*) FROM app.operating_windows w JOIN app.operating_policies p ON p.id=w."policyId" JOIN app.buildings b ON b.id=p."buildingId" WHERE b.name='${building.name}' AND w."startMinute"=0 AND w."endMinute"=1440`), '7');
  });
  await R.check('A-DB', 'members: A direct sign-up ACTIVE; B Google sign-up has one Google identity, status ACTIVE after reject + re-application with the corrected name; review history shows rejection reason and two rounds', () => {
    assert.equal(q(`SELECT status::text FROM app.users WHERE email='${memberA.email.toLowerCase()}'`), 'ACTIVE');
    assert.equal(q(`SELECT status::text||','||name FROM app.users WHERE email='${memberB.email.toLowerCase()}'`), `ACTIVE,${memberB.name}`);
    assert.equal(q(`SELECT count(*) FROM app.provider_identities p JOIN app.users u ON u.id=p."userId" WHERE u.email='${memberB.email.toLowerCase()}' AND p.provider='GOOGLE'`), '1');
    const reviews = q(`SELECT string_agg(r.round||'/'||r.status::text||':'||coalesce(r."rejectionReason",'-'), ' | ' ORDER BY r.round) FROM app.membership_reviews r JOIN app.users u ON u.id=r."userId" WHERE u.email='${memberB.email.toLowerCase()}'`);
    assert.ok(reviews.includes(data.rejectReason) && /APPROVED/.test(reviews), 'reviews: ' + reviews);
    return reviews.replace(data.rejectReason, '<reason>');
  });
  await R.check('A-DB', 'the UI reservation: moved to the counseling room at 11:00-11:30 (KST), roster = organizer + member B + direct-entry guest, cancelled by the organizer with the reason', () => {
    const row = q(`SELECT r.status::text||','||sp.name||','||to_char(r."startAt" AT TIME ZONE 'Asia/Seoul','HH24:MI')||'-'||to_char(r."endAt" AT TIME ZONE 'Asia/Seoul','HH24:MI')||','||r.visibility::text||','||coalesce(r."cancelSource"::text,'-')||','||coalesce(r."cancelReason",'-') FROM app.reservations r JOIN app.spaces sp ON sp.id=r."spaceId" WHERE r.title='${data.title}'`);
    assert.equal(row, `CANCELLED,${building.counsel},11:00-11:30,PRIVATE,SELF,QA cancel by organizer`);
    const roster = q(`SELECT string_agg(p.kind::text||':'||coalesce(p."displayName", u.name), ' | ' ORDER BY p.kind::text, coalesce(p."displayName", u.name)) FROM app.reservation_participants p JOIN app.reservations r ON r.id=p."reservationId" LEFT JOIN app.users u ON u.id=p."memberId" WHERE r.title='${data.title}'`);
    assert.ok(roster.includes(`GUEST:${data.guest.name}`) && roster.includes(`MEMBER:${memberB.name}`) && roster.includes(`MEMBER:${memberA.name}`), 'roster ' + roster);
    assert.equal(q(`SELECT count(*) FROM app.reservation_changes c JOIN app.reservations r ON r.id=c."reservationId" WHERE r.title='${data.title}'`) > '0', true, 'change history');
    return roster.replace(data.guest.name, '<guest>');
  });
  await R.check('A-DB', 'the maintenance block (ACTIVE, reason) cancelled the 12:00 reservation (source BLOCK) and the operator cancelled the 13:00 one with the reason (source ADMIN)', () => {
    assert.equal(q(`SELECT count(*) FROM app.space_blocks WHERE reason='${data.blockReason}' AND status='ACTIVE'`), '1');
    assert.equal(q(`SELECT status::text||','||coalesce("cancelSource"::text,'-') FROM app.reservations WHERE id='${data.blockId}'`), 'CANCELLED,BLOCK');
    assert.equal(q(`SELECT status::text||','||coalesce("cancelSource"::text,'-')||','||coalesce("cancelReason",'-') FROM app.reservations WHERE id='${data.forceId}'`), `CANCELLED,ADMIN,${data.forceReason}`);
  });
  await R.check('A-DB', 'Slack: member A linked (one link row), channels saved; the fake Slack received the expected messages (admin channel sign-up notices, test message, DM code, reservation DMs, admin-cancel and block DMs)', async () => {
    assert.equal(q(`SELECT count(*) FROM app.slack_member_links l JOIN app.users u ON u.id=l."userId" WHERE u.email='${memberA.email.toLowerCase()}'`), '1');
    assert.equal(q(`SELECT coalesce("defaultPublicChannelId",'-')||','||coalesce("adminChannelId",'-') FROM app.notification_settings LIMIT 1`).length > 3, true);
    await delay(12000);
    const messages = await fakeMessages(env);
    const count = (channel, pattern) => messages.filter(m => (channel ? (channel === 'DM' ? /^D/.test(m.channel) : m.channel === channel) : true) && pattern.test(m.text)).length;
    const seen = { adminSignups: count('CQAB8ADMIN1', /새 가입 신청/), testMessage: messages.filter(m => /연결 확인용 테스트 메시지/.test(m.text)).length, dmCode: count('DM', /연결 확인 코드/),
      created: count('DM', /예약이 확정/), changed: count('DM', /예약이 변경/), cancelled: count('DM', /예약이 취소되었습니다/), adminCancelled: count('DM', /운영자가 예약을 취소/), blockImpact: count('DM', /점검·공사로 예약/) };
    const missing = Object.entries({ adminSignups: 2, testMessage: 1, dmCode: 1, created: 1, changed: 1, cancelled: 1, adminCancelled: 1, blockImpact: 1 }).filter(([key, min]) => seen[key] < min).map(([key]) => key);
    assert.equal(missing.length, 0, `missing Slack messages: ${missing.join(',')} (seen ${JSON.stringify(seen)})`);
    return JSON.stringify(seen);
  });
}
