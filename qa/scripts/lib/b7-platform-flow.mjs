// The real-screen flow of the B7 platform check (HTTPS, 1440 light). Each step is recorded; the first failure stops the flow
// and carries a secret-free page summary so the caller can report where the screen deviated.
import { openBrowser } from './b7-platform-ui.mjs';
import { totp } from './b7-platform-infra.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const submit = async (ui, pattern, exclude = /로그인|계정|취소|이동/) => {
  const label = (await ui.summary()).buttons.map(item => item.replace(/^\[x\]/, '')).find(item => pattern.test(item) && !exclude.test(item));
  if (!label) throw new Error(`UI_NO_BUTTON ${pattern}`);
  await ui.click(label, { scope: 'button' });
};

// data: { admin:{email,temp,pw3,mfaSecret}, member:{email,name,password}, building:{name,floor,space}, imagePath }
export function flowSteps(ui, data) {
  const s = [];
  const add = (name, run) => s.push({ name, run });
  const loginAs = async (email, password) => {
    await ui.go('/login');
    await ui.fill('이메일', email);
    await ui.fill('비밀번호', password);
    await ui.click('로그인', { scope: 'button[type=submit],button' });
  };
  add('login with the temporary password', async () => { await loginAs(data.admin.email, data.admin.temp); await ui.waitText('비밀번호 최초 변경'); });
  add('change the temporary password', async () => {
    await ui.fill('현재 비밀번호', data.admin.temp);
    await ui.fill('새 비밀번호', data.admin.pw3);
    await ui.fill('새 비밀번호 확인', data.admin.pw3);
    await submit(ui, /변경/);
    await ui.waitText('다시 로그인');
  });
  add('login with the new password and open the MFA setup', async () => {
    await loginAs(data.admin.email, data.admin.pw3);
    await delay(1200);
    await ui.go('/security/mfa');
    await ui.waitText('추가 인증을 설정하세요');
  });
  add('MFA enrolment: password check, secret shown, code confirmed', async () => {
    await ui.fill('비밀번호', data.admin.pw3);
    await submit(ui, /등록 시작|시작|확인/);
    await ui.waitFor(() => !!document.querySelector('.mfa-secret'), 'secret shown');
    data.admin.mfaSecret = (await ui.ev(() => document.querySelector('.mfa-secret').textContent.trim()));
    data.onSecret?.(data.admin.mfaSecret);
    await ui.fill('인증', totp(data.admin.mfaSecret));
    await submit(ui, /등록 확정/);
    await ui.waitFor(() => /복구 코드|등록되었|완료/.test(document.body.innerText), 'enrolment result');
  });
  if (data.resume) {
    add('resume: password login and MFA code', async () => {
      await loginAs(data.admin.email, data.admin.pw3);
      await ui.waitFor(() => /인증 앱 번호|추가 인증|\/security\/mfa/.test(document.body.innerText + location.pathname), 'mfa prompt');
      await ui.go('/security/mfa');
      await ui.waitText('인증 앱 번호 확인');
      await ui.fill('6자리', await data.nextCode());
      await submit(ui, /^추가 인증$/, /$^/);
      await delay(1000);
    });
  } else {
    add('acknowledge the one-time recovery codes', async () => {
      await ui.click('안전하게 보관했습니다');
      await delay(800);
    });
  }
  add('open the building administration', async () => {
    await ui.go('/admin/buildings');
    await delay(800);
  });
  add('register a building', async () => {
    await ui.click('새 건물 등록');
    await ui.fill('건물명', data.building.name);
    await ui.click('건물 등록 확정');
    await ui.waitText(data.building.name);
    await delay(800);
  });
  add('select the building', async () => {
    await ui.click(data.building.name, { scope: 'button', exact: false });
    await delay(600);
  });
  add('open the floors tab', async () => {
    await ui.click('층', { scope: 'button' });
    await delay(800);
  });
  add('register a floor', async () => {
    await ui.click('층 등록');
    await ui.fill('층 이름', data.building.floor);
    await ui.click('층 등록 확정');
    await ui.waitText('층을 등록했습니다');
    await delay(600);
  });
  add('open the spaces tab and register a space', async () => {
    await ui.click('공간', { scope: 'button' });
    await delay(600);
    await ui.choose('공간을 조회할 층', data.building.floor);
    await ui.click('공간 등록');
    await ui.fill('공간 이름', data.building.space);
    await ui.fill('정원', '6');
    await ui.click('공간 등록 확정');
    await ui.waitText(data.building.space);
    await delay(600);
  });
  add('upload a space photo', async () => {
    if (!(await ui.hasText(data.building.space))) { await ui.click('공간', { scope: 'button' }); await delay(500); await ui.choose('공간을 조회할 층', data.building.floor); }
    await ui.click(data.building.space, { scope: 'button', exact: false });
    await delay(600);
    await ui.click('사진 관리 펼치기', { scope: 'button', exact: false });
    await ui.upload(data.imagePath);
    await ui.click('선택한 사진 업로드');
    await ui.waitFor(() => /업로드했습니다|등록했습니다|사진 1|1번 사진/.test(document.body.innerText) || !!document.querySelector('.space-photo-thumbnails img'), 'photo uploaded', [], 200);
    await delay(600);
  });
  add('open the operating hours of the building', async () => {
    await ui.click('운영 시간·휴무', { scope: 'button' });
    await delay(900);
  });
  add('edit the operating hours (weekly, every day 00:00-24:00)', async () => {
    await ui.click('운영 시간 수정');
    await delay(700);
  });
  add('save the operating hours', async () => {
    await submit(ui, /저장|확정|적용/, /취소|삭제|이전|다음|새로/);
    await delay(1200);
  });
  add('a new member signs up on the sign-up screen (second browser)', async () => {
    const mui = data.mui;
    await mui.go('/signup');
    await mui.fill('이메일', data.member.email);
    await mui.fill('이름', data.member.name);
    await mui.fill('비밀번호', data.member.password);
    await mui.fill('비밀번호 확인', data.member.password);
    await mui.click('가입 신청', { scope: 'button[type=submit],button' });
    await mui.waitFor(() => location.pathname === '/signup-complete' || /접수/.test(document.body.innerText), 'sign-up accepted');
  });
  add('the administrator approves the application on the review screen', async () => {
    await ui.go('/admin/membership-applications');
    await ui.waitText(data.member.name);
    await ui.click(data.member.name, { scope: 'button,li,a,[role=button],article', exact: false });
    await delay(500);
    await ui.click('승인 준비');
    await delay(500);
    await ui.click('승인 확정');
    await ui.waitFor(() => !document.body.innerText.includes('승인하시겠습니까'), 'approval applied');
    await delay(800);
  });
  add('the approved member logs in and opens the space search', async () => {
    const mui = data.mui;
    await mui.go('/login');
    await mui.fill('이메일', data.member.email);
    await mui.fill('비밀번호', data.member.password);
    await mui.click('로그인', { scope: 'button[type=submit],button' });
    await delay(1500);
    await mui.go('/spaces');
    await delay(1000);
  });
  add('the member searches the space and opens the reservation', async () => {
    const mui = data.mui;
    const day = new Date(Date.now() + 2 * 86400000 + 9 * 3600000).toISOString().slice(0, 10);
    await mui.choose('건물', data.building.name);
    await mui.choose('층', data.building.floor);
    await mui.setDate('이용 날짜', day);
    await mui.choose('시작 시간', '10:00');
    await mui.choose('종료 시간', '10:30');
    await mui.click('검색', { scope: 'button' });
    await mui.waitText(data.building.space);
    await delay(500);
    await mui.click(`${data.building.space} 예약하기`, { scope: 'button,a' });
    await delay(900);
    await mui.click(`${data.building.space} ${day} 10:00 예약`, { scope: 'button' });
    await delay(900);
    data.day = day;
  });
  add('the member books 10:00-10:30 and sees it in my reservations', async () => {
    const mui = data.mui;
    await mui.fill('예약 제목', 'B7 synthetic UI booking');
    await mui.click('예약하기', { scope: 'button' });
    await mui.waitFor(() => /예약했습니다|예약이 확정|확정되었|예약 완료/.test(document.body.innerText) || !document.body.innerText.includes('예약 닫기'), 'booking result');
    await delay(800);
    await mui.go('/my-reservations');
    await mui.waitText('B7 synthetic UI booking');
  });
  return s;
}

export async function runSteps(ui, steps, record, { from = 0, only, skip = [] } = {}) {
  for (const [index, step] of steps.entries()) {
    if (index < from || (only && !only.includes(step.name)) || skip.includes(step.name)) continue;
    try { await step.run(); record(step.name, 'PASS'); }
    catch (error) {
      let page = {}; try { page = await ui.summary(); } catch { /* ignore */ }
      await ui.shot('failure-' + String(index));
      record(step.name, 'FAIL', `${String(error.message).slice(0, 160)} | page ${JSON.stringify(page).slice(0, 900)}`);
      return false;
    }
  }
  return true;
}

export async function runUiFlow({ port, spki, artifacts, data, record, from = 0 }) {
  const ui = await openBrowser({ port, spki, artifacts });
  data.mui = await openBrowser({ port, spki, artifacts: `${artifacts}/member` });
  const ok = await runSteps(ui, flowSteps(ui, data), record, { from });
  if (ok) { await ui.shot('admin-last-screen'); await data.mui.shot('member-my-reservations'); }
  const problems = {
    csp: ui.problems.csp.length + data.mui.problems.csp.length,
    exceptions: [...ui.problems.exceptions, ...data.mui.problems.exceptions],
    console: [...ui.problems.console, ...data.mui.problems.console],
    network: [...ui.problems.network, ...data.mui.problems.network]
  };
  await ui.close();
  await data.mui.close();
  return { ok, problems };
}
