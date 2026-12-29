import assert from 'node:assert/strict';
import { bPreview } from '../fixtures/ui01-b-preview.mjs';
import { parseAuth } from '../../frontend/src/features/auth/session.ts';

// Prepared under PLAN-014. Calling this function requires the separate final execution approval.
export async function runBPreview(context) {
  const { browser, web, fixtures, inspect, wait, key, viewport, assertLayout, contrast, capture,
    fulfill, scenario, checks, setStep, layoutOnly = false } = context;
  const data = bPreview(fixtures);
  const pending = new Map();
  const counts = new Map();
  const seenCanceled = new Set();
  let current = 'anonymous';
  let loginTarget = 'pending';
  let hold;
  let external = false;
  let logoutResponses = 0;
  let anonymousResponses = 0;
  let ready = true;
  let blockedRequests = 0;
  let mockedApiRequests = 0;
  const check = value => assert.equal(Boolean(value), true);
  const count = name => counts.get(name) ?? 0;
  const auth = () => data.states[current];
  const errorBody = code => ({ error: { code, message: 'Synthetic UI boundary' }, requestId: '99999999-9999-4999-8999-999999999999' });
  const page = items => ({ items, nextCursor: null });
  for (const state of Object.values(data.states)) parseAuth(state);

  function validBody(request, expected) {
    const body = JSON.parse(request.postData ?? '{}');
    check(JSON.stringify(Object.keys(body).sort()) === JSON.stringify(Object.keys(expected).sort()));
    check(Object.entries(expected).every(([name, value]) => body[name] === value));
    check(Object.entries(request.headers).some(([name, value]) => name.toLowerCase() === 'x-csrf-token' && value === auth().csrfToken));
  }

  async function response(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    const post = request.method === 'POST';
    if (path === '/api/auth/session' && !post) {
      if (current === 'anonymous') anonymousResponses++;
      return { status: 200, body: auth(), kind: 'session' };
    }
    if (post && path === '/api/auth/signup') {
      validBody(request, { email: fixtures.members[0].email, name: '합성 신규 신청자',
        department: '합성 부서', password: data.password, noticeVersion: 'local-signup-v1' });
      return { status: 201, body: { status: 'PENDING', nextAction: 'LOGIN' }, kind: 'signup' };
    }
    if (post && path === '/api/auth/login') {
      validBody(request, { email: data.states[loginTarget].user.email, password: data.password });
      current = loginTarget;
      return { status: 200, body: auth(), kind: 'login' };
    }
    if (post && path === '/api/auth/logout') {
      validBody(request, {});
      current = 'anonymous';
      return { status: 204, body: null, kind: 'logout' };
    }
    if (path === '/api/membership/application' && !post) return { status: 200, body: data.self(current), kind: 'self' };
    if (path === '/api/membership/application/history' && !post) return { status: 200, body: page([data.self(current).current]), kind: 'self-history' };
    if (path === '/api/membership/application/resubmit' && post) {
      validBody(request, { applicationId: data.self('rejected').current.id, expectedVersion: 2,
        name: '합성 재신청 이름', department: '합성 재신청 부서' });
      current = 'anonymous';
      return { status: 200, body: { status: 'PENDING', applicationId: data.self('rejected').current.id,
        round: 2, version: 1, nextAction: 'LOGIN' }, kind: 'resubmit' };
    }
    if (path === '/api/auth/mfa/status' && !post) return {
      status: 200,
      body: { factorState: auth().mfa.factorState, enrollmentRequired: auth().mfa.factorState !== 'ACTIVE',
        recoveryExpiresAt: current === 'recovery' ? new Date(Date.now() + 600000).toISOString() : null },
      kind: 'mfa-status'
    };
    if (path === '/api/auth/mfa/security' && !post) return {
      status: 200, body: { factorState: 'ACTIVE', recoveryCodesRemaining: 10, freshUntil: auth().mfa.freshUntil }, kind: 'mfa-security'
    };
    if (path === '/api/auth/mfa/enrollment/start' && post) {
      validBody(request, { password: data.password });
      return { status: 200, body: data.enrollment, kind: 'enrollment-start' };
    }
    if (path === '/api/auth/mfa/enrollment/confirm' && post) {
      validBody(request, { enrollmentId: data.enrollment.enrollmentId, code: data.otp });
      current = 'verified';
      return { status: 200, body: { auth: auth(), recoveryCodes: data.recoveryCodes }, kind: 'enrollment-confirm' };
    }
    if (path === '/api/auth/mfa/verify' && post) {
      validBody(request, { code: data.otp });
      current = 'verified';
      return { status: 200, body: { auth: auth() }, kind: 'mfa-verify' };
    }
    const prefix = '/api/admin/membership-applications';
    if (path === prefix && !post) return {
      status: 200, body: page(data.applications.filter(value => value.status === (url.searchParams.get('status') ?? 'PENDING'))), kind: 'review-list'
    };
    const match = path.match(/^\/api\/admin\/membership-applications\/([0-9a-f-]+)(\/(history|reject|approve))?$/);
    const application = match && data.applications.find(value => value.id === match[1]);
    if (application) {
      if (!post) return { status: 200, body: match[3] === 'history' ? page([application]) : { application },
        kind: match[3] === 'history' ? 'review-history' : 'review-detail' };
      if (match[3] === 'reject') {
        validBody(request, { expectedVersion: application.version, reason: '합성 심사 사유' });
        return { status: 503, body: errorBody('SERVICE_NOT_READY'), kind: 'review-reject' };
      }
      if (match[3] === 'approve') {
        validBody(request, { expectedVersion: application.version });
        Object.assign(application, { status: 'APPROVED', version: application.version + 1, canReview: false,
          reviewedAt: '2026-11-20T00:15:00.000Z', reviewer: { id: auth().user.id, name: auth().user.name },
          applicant: { ...application.applicant, memberStatus: 'ACTIVE' } });
        return { status: 200, body: { application, memberStatus: 'ACTIVE' }, kind: 'review-approve' };
      }
    }
    if (path === '/api/health/live' && !post) return { status: 200, body: { status: 'ok' }, kind: 'health-live' };
    if (path === '/api/health/ready' && !post) return ready
      ? { status: 200, body: { status: 'ready' }, kind: 'health-ready' }
      : { status: 503, body: errorBody('SERVICE_NOT_READY'), kind: 'health-ready' };
    throw new Error('Unexpected B preview route');
  }

  browser.listeners.set('Network.requestWillBeSent', ({ request }) => {
    const url = new URL(request.url);
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== web) external = true;
  });
  browser.listeners.set('Network.loadingFailed', event => {
    if (event.canceled) seenCanceled.add(event.requestId);
  });
  browser.listeners.set('Network.responseReceived', ({ response: result }) => {
    const path = new URL(result.url).pathname;
    if (path === '/api/auth/logout' && result.status === 204) logoutResponses++;
  });
  browser.listeners.set('Fetch.requestPaused', async event => {
    const url = new URL(event.request.url);
    const http = ['http:', 'https:'].includes(url.protocol);
    const sameOrigin = url.origin === web;
    const api = sameOrigin && url.pathname.startsWith('/api');
    const staticRead = sameOrigin && ['GET', 'HEAD'].includes(event.request.method);
    if (layoutOnly && !['GET', 'HEAD'].includes(event.request.method)) {
      blockedRequests++;
      checks.push({ checkpoint: 'request-blocked', category: 'LAYOUT_WRITE' });
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (http && !api && !staticRead) {
      blockedRequests++;
      checks.push({ checkpoint: 'request-blocked', category: sameOrigin ? 'NON_API_WRITE' : 'OTHER_ORIGIN' });
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      return;
    }
    if (!api) {
      await browser.send('Fetch.continueRequest', { requestId: event.requestId });
      return;
    }
    mockedApiRequests++;
    let result;
    try {
      result = await response(event.request);
    } catch (error) {
      checks.push({ checkpoint: 'fixture-route-contract', result: 'FAIL', category: 'ROUTE_OR_REQUEST_FIELDS' });
      await browser.send('Fetch.failRequest', { requestId: event.requestId, errorReason: 'BlockedByClient' });
      throw error;
    }
    counts.set(result.kind, count(result.kind) + 1);
    if (hold && hold.path === new URL(event.request.url).pathname) {
      check(!pending.has(hold.tag));
      pending.set(hold.tag, { ...result, requestId: event.requestId, networkId: event.networkId });
      hold = undefined;
      return;
    }
    await fulfill(event.requestId, result.status, result.body);
  });
  await browser.send('Fetch.enable', { patterns: [{ urlPattern: '*', requestStage: 'Request' }] });

  async function go(path, identity, expected = path) {
    setStep('b-navigate-' + path);
    await viewport(1440);
    setStep('b-navigate-' + path);
    current = identity;
    await browser.send('Page.navigate', { url: web + path });
    await wait(() => inspect(value => location.pathname === value && !!document.querySelector('h1')
      && !document.body.innerText.includes('로그인 상태 확인 중'), expected));
  }

  async function activate(selector, label) {
    setStep(label);
    await wait(() => inspect(value => {
      const node = document.querySelector(value);
      return !!node && !node.disabled && !!node.getClientRects().length;
    }, selector));
    await inspect(value => document.querySelector(value).focus(), selector);
    await key('Enter', 'Enter', '\r');
  }

  async function press(text, scope = 'body') {
    setStep('b-button-' + text);
    await wait(() => inspect((label, root) => [...document.querySelector(root).querySelectorAll('button')]
      .some(node => node.textContent.trim() === label && !node.disabled && node.getClientRects().length), text, scope));
    await inspect((label, root) => [...document.querySelector(root).querySelectorAll('button')]
      .find(node => node.textContent.trim() === label && !node.disabled && node.getClientRects().length).focus(), text, scope);
    await key('Enter', 'Enter', '\r');
  }

  async function fill(selector, value) {
    setStep('b-input-' + selector);
    await wait(() => inspect(target => {
      const node = document.querySelector(target);
      return !!node && !node.disabled && !!node.getClientRects().length;
    }, selector));
    await inspect(target => { const node = document.querySelector(target); node.focus(); node.select(); }, selector);
    await browser.send('Input.insertText', { text: value });
  }

  async function layouts(label, captureName, captureWidth = 1440) {
    for (const width of [1440, 768, 360]) {
      await viewport(width);
      await assertLayout('b-' + label, width);
    }
    await viewport(captureWidth);
    await contrast('b-' + label, captureWidth);
    if (captureName) await capture(captureName, false, auth().user?.email);
  }

  async function release(tag) {
    const result = pending.get(tag);
    check(!!result);
    pending.delete(tag);
    await fulfill(result.requestId, result.status, result.body);
  }

  async function logout() {
    const before = logoutResponses;
    const anonymousBefore = anonymousResponses;
    await press('로그아웃');
    setStep('b-logout-http-anonymous-ready');
    await wait(() => logoutResponses === before + 1 && anonymousResponses > anonymousBefore);
    await wait(() => inspect(() => !document.querySelector('.current-user')
      && !document.body.innerText.includes('로그인 상태 확인 중')));
  }

  async function login(target) {
    loginTarget = target;
    await fill('form input[name=email]', data.states[target].user.email);
    await fill('form input[name=password]', data.password);
    await press('로그인', 'section[aria-label="이메일 로그인"]');
    setStep('b-login-ready-' + target);
    await wait(() => inspect(() => location.pathname === '/account-status'
      && !!document.querySelector('[aria-label="본인 계정 정보"]')));
  }

  if (layoutOnly) {
    async function alignment(kind, state, root, left, right, imageName) {
      for (const width of [1440, 360]) {
        await viewport(width);
        setStep('layout6-' + kind + '-' + state + '-' + width);
        const geometry = await inspect((container, first, second) => {
          const grid = document.querySelector(container);
          const cards = [grid?.querySelector(first), grid?.querySelector(second)];
          if (!grid || cards.some(node => !node)) return null;
          const rects = cards.map(node => {
            const rect = node.getBoundingClientRect();
            return { top: rect.top + scrollY, bottom: rect.bottom + scrollY,
              left: rect.left, right: rect.right, width: rect.width };
          });
          return {
            viewport: innerWidth,
            pageWidth: document.documentElement.scrollWidth,
            columnCount: getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length,
            outerCards: cards.every(node => node.classList.contains('auth-card') && node.getClientRects().length),
            rightHeadingInside: !!cards[1].querySelector('h2'),
            rects
          };
        }, root, left, right);
        check(!!geometry && geometry.outerCards && geometry.rightHeadingInside && geometry.pageWidth <= width);
        const [first, second] = geometry.rects;
        const delta = Math.abs(first.top - second.top);
        const sideBySide = second.left >= first.right - 1;
        const stacked = second.top >= first.bottom - 1 && Math.abs(first.left - second.left) <= 1;
        check(width === 1440
          ? geometry.columnCount === 2 && sideBySide && delta <= 1
          : geometry.columnCount === 1 && stacked);
        checks.push({ checkpoint: 'outer-card-alignment', kind, state, width,
          ...geometry, topDifference: delta, sideBySide, stacked });
        if (width === 1440 && imageName) await capture(imageName, false, auth().user.email);
      }
    }

    await scenario('layout6-membership-empty-selected', async () => {
      await go('/admin/membership-applications', 'verified');
      await wait(() => inspect(() => !!document.querySelector('.application-detail.auth-card .application-empty')
        && document.querySelectorAll('.membership-list-row').length === 2
        && document.querySelector('.review-layout')?.getAttribute('aria-busy') === 'false'));
      await alignment('membership', 'empty', '.membership-review-layout', ':scope > .membership-list',
        ':scope > .application-detail', 'layout6-membership-empty-1440');
      await activate('.membership-list-row', 'layout6-select-member-application');
      await wait(() => inspect(() => !!document.querySelector('.application-detail-content .application-record')
        && document.querySelector('.review-layout')?.getAttribute('aria-busy') === 'false'));
      await alignment('membership', 'selected', '.membership-review-layout', ':scope > .membership-list', ':scope > .application-detail');
    });
    await scenario('layout6-security-collapsed-expanded', async () => {
      await go('/security/mfa', 'verified');
      await wait(() => inspect(() => !!document.querySelector('.security-code-count')
        && document.querySelector('[aria-label="현재 인증과 재인증"] button[type=submit]')?.disabled === false));
      await alignment('security', 'collapsed', '.security-verified-layout', ':scope > .security-primary',
        ':scope > .security-tools', 'layout6-security-verified-1440');
      await press('인증 기기 교체');
      await wait(() => inspect(() => !!document.querySelector('.security-operation button[aria-expanded="true"]')
        && !!document.querySelector('.security-tools input[name=password]')));
      await alignment('security', 'expanded', '.security-verified-layout', ':scope > .security-primary', ':scope > .security-tools');
    });
    check(!pending.size && !hold && !external && !blockedRequests && !browser.interceptionError);
    check([...counts.keys()].every(value => ['session', 'review-list', 'review-detail', 'review-history', 'mfa-status', 'mfa-security'].includes(value)));
    check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
    checks.push({ checkpoint: 'layout6-final-boundary', realBackendRequests: 0, posts: 0,
      mockedApiRequests, forwardedApiRequests: 0, blockedRequests, externalRequests: 0,
      requestStageBlocker: true, persistedStorage: 0, secretsInArtifacts: 0 });
    return;
  }

  await scenario('b-signup-status-resubmission', async () => {
    await go('/signup', 'anonymous');
    setStep('b-initial-app-identity');
    check(await inspect(() => document.querySelector('h1')?.textContent.trim() === '회원가입'
      && !!document.querySelector('.signup-page .process-steps')
      && !!document.querySelector('.signup-layout details.privacy-details')
      && document.querySelector('section[aria-label="가입 신청 정보"]') !== null));
    checks.push({ checkpoint: 'initial-app-identity', currentBMarkup: true, isolatedProfile: true });
    await wait(() => inspect(() => !document.querySelector('input[name=email]')?.disabled));
    await activate('details.privacy-details summary', 'b-privacy-open');
    check(await inspect(() => document.querySelector('details.privacy-details').open));
    await activate('details.privacy-details summary', 'b-privacy-close');
    await layouts('signup', 'b-signup-360', 360);
    await fill('input[name=email]', fixtures.members[0].email);
    await fill('input[name=name]', '합성 신규 신청자');
    await fill('input[name=department]', '합성 부서');
    await fill('input[name=password]', data.password);
    await fill('input[name=confirmation]', data.password + 'x');
    await press('가입 신청');
    await wait(() => inspect(() => document.querySelector('input[name=confirmation]')?.getAttribute('aria-invalid') === 'true'));
    check(count('signup') === 0);
    await fill('input[name=confirmation]', data.password);
    hold = { path: '/api/auth/signup', tag: 'signup' };
    await press('가입 신청');
    await wait(() => pending.has('signup'));
    check(await inspect(() => document.querySelector('form')?.getAttribute('aria-busy') === 'true'
      && !document.querySelector('input[name=password]').value && !document.querySelector('input[name=confirmation]').value));
    await key('Enter', 'Enter', '\r');
    check(count('signup') === 1);
    await release('signup');
    setStep('b-signup-completed');
    await wait(() => inspect(() => location.pathname === '/signup-complete' && document.body.innerText.includes('가입 신청이 접수되었습니다')));
    check(current === 'anonymous');
    await layouts('signup-complete');
    await activate('.completion-panel a[href="/login"]', 'b-completion-login-link');
    await login('pending');
    await wait(() => inspect(() => document.querySelector('.self-application .application-record h3')?.textContent === '1차 신청 · 승인 대기'));
    await layouts('account-pending');
    await go('/account-status', 'rejected');
    await wait(() => inspect(() => !!document.querySelector('.application-next-action')));
    check(await inspect(() => !document.querySelector('.application-resubmit-form')));
    await layouts('account-rejected', 'b-account-rejected-1440');
    await activate('details.application-history summary', 'b-self-history-open');
    check(await inspect(() => document.querySelector('details.application-history').open));
    await press('정보 수정 후 재신청');
    await fill('.application-resubmit-form input[name=name]', '취소할 합성 입력');
    await press('재신청 취소');
    await press('정보 수정 후 재신청');
    check(await inspect(value => document.querySelector('.application-resubmit-form input[name=name]').value === value, fixtures.members[0].name));
    await fill('.application-resubmit-form input[name=name]', '합성 재신청 이름');
    await fill('.application-resubmit-form input[name=department]', '합성 재신청 부서');
    await press('재신청 내용 확인');
    check(await inspect(() => document.querySelector('.application-resubmit-form input[name=name]').disabled));
    await press('재신청 확정');
    setStep('b-resubmit-cleared-session');
    await wait(() => inspect(() => location.pathname === '/login' && !!document.querySelector('input[name=email]')
      && !document.querySelector('button[type=submit]').disabled));
    check(count('signup') === 1 && count('resubmit') === 1 && current === 'anonymous');
    checks.push({ checkpoint: 'signup-self-resubmit', signupPosts: 1, resubmitPosts: 1, fieldsAndCsrf: true, duplicatePosts: 0 });
  });

  await scenario('b-mfa-workflow-and-disclosures', async () => {
    await go('/security/mfa', 'unenrolled');
    await wait(() => inspect(() => !document.querySelector('.mfa-form button[type=submit]')?.disabled));
    await layouts('mfa-unenrolled');
    await fill('.mfa-form input[name=password]', data.password);
    await press('인증 앱 등록 시작');
    await wait(() => inspect(() => !!document.querySelector('.security-enrollment .mfa-secret')));
    await layouts('mfa-enrollment');
    await fill('.security-enrollment input[name=code]', data.otp);
    await press('새 기기 등록 확정');
    setStep('b-recovery-codes-transient');
    await wait(() => inspect(() => location.pathname === '/security/recovery-codes'
      && document.querySelectorAll('.recovery-code-list li').length === 10));
    await layouts('recovery-codes');
    await press('안전하게 보관했습니다');
    await wait(() => inspect(() => !!document.querySelector('.security-verified-layout')
      && !document.querySelector('.recovery-code-list')));
    await wait(() => inspect(() => !document.querySelector('[aria-label="현재 인증과 재인증"] button[type=submit]')?.disabled));
    await layouts('mfa-verified', 'b-security-verified-360', 360);
    await press('인증 기기 교체');
    const operation = '.security-operation:has(button[aria-expanded="true"])';
    await fill(operation + ' input[name=password]', data.password);
    await press('설정 닫기', operation);
    check(await inspect(() => !document.querySelector('.security-tools input')));
    await press('인증 기기 교체');
    check(await inspect(target => document.querySelector(target + ' input[name=password]').value === '', operation));
    await press('설정 닫기', operation);
    await press('복구 코드 재발급');
    check(await inspect(target => !![...document.querySelector(target).querySelectorAll('button')]
      .find(node => node.textContent.trim() === '복구 코드 새로 발급' && !node.disabled), operation));
    await press('설정 닫기', operation);
    await go('/security/mfa', 'unverified');
    await wait(() => inspect(() => !!document.querySelector('input[name=code]') && !document.querySelector('input[name=code]').disabled));
    await fill('input[name=code]', data.otp.slice(0, 5));
    await press('추가 인증');
    check(count('mfa-verify') === 0);
    await fill('input[name=code]', data.otp);
    await press('추가 인증');
    await wait(() => inspect(() => !!document.querySelector('.security-verified-layout')));
    check(count('mfa-verify') === 1);
    await go('/security/mfa/recover', 'unverified');
    await layouts('mfa-recover');
    await fill('input[name=password]', data.password);
    await fill('input[name=recoveryCode]', data.recoveryCodes[0]);
    await press('소유자 승인 grant 사용');
    await wait(() => inspect(() => document.querySelector('input[name=grant]')?.value === ''
      && document.querySelector('input[name=password]')?.value === ''));
    await press('복구 코드 사용');
    await wait(() => inspect(() => document.querySelector('input[name=recoveryCode]')?.value === ''));
    await go('/security/mfa', 'recovery');
    await wait(() => inspect(() => document.body.innerText.includes('새 기기 등록 전용 복구 상태')));
    check(await inspect(() => !document.querySelector('a[href="/admin/membership-applications"]')));
    check(count('enrollment-start') === 1 && count('enrollment-confirm') === 1);
    checks.push({ checkpoint: 'mfa-ui', enrollmentStartPosts: count('enrollment-start'), enrollmentConfirmPosts: count('enrollment-confirm'),
      verifyPosts: 1, secretCaptures: 0, codeCountOnly: 10, closedInputsDiscarded: true, fieldsAndCsrf: true });
  });

  await scenario('b-review-error-success-and-late-account', async () => {
    await go('/admin/membership-applications', 'verified');
    await wait(() => inspect(() => document.querySelectorAll('.membership-list-row').length === 2));
    await activate('.membership-list-row', 'b-review-select-first');
    await wait(() => inspect(() => !!document.querySelector('.application-decision')
      && document.querySelector('.review-layout').getAttribute('aria-busy') === 'false'));
    await activate('details.application-history summary', 'b-review-history-open');
    await layouts('membership-detail', 'b-membership-detail-1440');
    await press('반려 준비');
    check(await inspect(() => document.querySelector('.application-confirmation button[type=submit]').disabled));
    await fill('.application-confirmation textarea[name=reason]', '합성 심사 사유');
    await press('취소', '.application-confirmation');
    await press('반려 준비');
    check(await inspect(() => document.querySelector('textarea[name=reason]').value === ''));
    await fill('.application-confirmation textarea[name=reason]', '합성 심사 사유');
    hold = { path: `/api/admin/membership-applications/${data.applications[0].id}/reject`, tag: 'reject' };
    await press('반려 확정');
    await wait(() => pending.has('reject'));
    check(await inspect(() => document.querySelector('.application-confirmation button[type=submit]').disabled));
    await key('Enter', 'Enter', '\r');
    check(count('review-reject') === 1);
    await release('reject');
    setStep('b-review-synthetic-503-latest');
    await wait(() => inspect(() => !!document.querySelector('.application-decision')
      && document.querySelector('.review-layout').getAttribute('aria-busy') === 'false'
      && document.body.innerText.includes('인증 서비스에 연결할 수 없습니다.')));
    check(count('review-reject') === 1 && count('review-detail') === 2);
    await press('승인 준비');
    await press('승인 확정');
    await wait(() => inspect(() => document.body.innerText.includes('승인했습니다. 신청자는 다시 로그인해 승인 상태를 확인합니다.')
      && document.querySelectorAll('.membership-list-row').length === 1));
    check(count('review-approve') === 1);

    hold = { path: `/api/admin/membership-applications/${data.applications[1].id}`, tag: 'late-detail' };
    await activate('.membership-list-row', 'b-review-hold-next-detail');
    await wait(() => pending.has('late-detail'));
    const late = pending.get('late-detail');
    check(!!late.networkId);
    await logout();
    setStep('b-late-detail-actual-cancel');
    await wait(() => seenCanceled.has(late.networkId));
    await activate('a[href="/login"]', 'b-late-new-login-link');
    await login('pending');
    await wait(() => inspect(() => !!document.querySelector('.self-application .application-record')));
    setStep('b-late-detail-injection-disposition');
    pending.delete('late-detail');
    let disposition;
    try {
      await fulfill(late.requestId, late.status, late.body);
      disposition = 'ACCEPTED_AFTER_OBSERVED_CANCEL';
    } catch (error) {
      check(error.message === 'CDP command failed: Fetch.fulfillRequest');
      disposition = 'REJECTED_AFTER_OBSERVED_CANCEL';
    }
    check(await inspect(name => !document.body.innerText.includes(name) && !document.querySelector('.application-detail')
      && localStorage.length === 0 && sessionStorage.length === 0, data.applications[1].snapshot.name));
    checks.push({ checkpoint: 'review-late-account', rejectPosts: 1, approvePosts: 1, fieldsAndCsrf: true,
      postAutomaticRetry: 0, actualNetworkCancel: true, lateDisposition: disposition, previousDetailVisible: false });
  });

  await scenario('b-health-two-independent-indicators', async () => {
    await go('/status', 'anonymous');
    await wait(() => inspect(() => document.body.innerText.includes('서비스가 정상입니다')));
    await layouts('status-ready', 'b-status-ready-768', 768);
    ready = false;
    hold = { path: '/api/health/ready', tag: 'health' };
    await activate('.diagnostic-page button[aria-disabled="false"]', 'b-health-refresh');
    await wait(() => pending.has('health'));
    check(await inspect(() => document.querySelector('button[aria-disabled="true"]')?.textContent.includes('다시 확인')));
    await key('Enter', 'Enter', '\r');
    check(count('health-ready') === 2);
    await release('health');
    setStep('b-health-api-connected-db-not-ready');
    await wait(() => inspect(() => document.body.innerText.includes('데이터베이스가 준비되지 않았습니다')));
    check(await inspect(() => {
      const cards = [...document.querySelectorAll('.diagnostic-service-card')];
      return cards.length === 2 && cards[0].textContent.includes('연결됨') && cards[1].textContent.includes('준비 안 됨');
    }));
    check(count('health-live') === 2 && count('health-ready') === 2);
    checks.push({ checkpoint: 'health', liveRequests: 2, readyRequests: 2, readyThenNotReady: true, realDatabaseClaim: false });
  });
  check(!pending.size && !hold && !external && !blockedRequests && !browser.interceptionError);
  check(await inspect(() => localStorage.length === 0 && sessionStorage.length === 0));
  checks.push({ checkpoint: 'request-counts', counts: Object.fromEntries(counts) });
  checks.push({ checkpoint: 'final-boundary', realBackendRequests: 0, externalRequests: 0,
    mockedApiRequests, forwardedApiRequests: 0, blockedRequests, requestStageBlocker: true,
    persistedStorage: 0, secretsInArtifacts: 0 });
}
