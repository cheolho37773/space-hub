import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { profileError } from '../membership/review.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { SlackAccountSection } from '../slack/SlackAccountSection.tsx';
import { AccountController, canViewAccount, canWriteAccount } from './account.ts';
import type { AccountProfile, AccountSession, RevokeTarget } from './account.ts';

function time(value: string) {
  return new Date(value).toLocaleString('ko-KR');
}
function method(value: 'PASSWORD' | 'GOOGLE') {
  return value === 'GOOGLE' ? 'Google' : '이메일·비밀번호';
}

export function AccountProfileForm({ profile, busy, onSave, onCancel }: {
  profile: AccountProfile;
  busy: boolean;
  onSave: (name: string, department: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(profile.name);
  const [department, setDepartment] = useState(profile.department || '');
  const [attempted, setAttempted] = useState(false);
  const error = profileError(name, department);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!error) await onSave(name, department);
  }

  return <form
    className="auth-form"
    aria-label="기본 정보 수정"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <Input
      label="이름"
      name="name"
      autoComplete="name"
      required
      maxLength={100}
      value={name}
      disabled={busy}
      onChange={(event) => setName(event.target.value)}
    />
    <Input
      label="부서 (선택)"
      name="department"
      autoComplete="organization"
      maxLength={100}
      value={department}
      disabled={busy}
      onChange={(event) => setDepartment(event.target.value)}
    />
    <p className="auth-help">부서를 비워 저장하면 선택 부서 정보를 지웁니다. 가입 이메일은 변경할 수 없습니다.</p>
    {attempted && error && <p role="alert" className="field-error">{error}</p>}
    <div className="review-actions">
      <Button type="submit" disabled={busy}>{busy ? '저장 중…' : '기본 정보 저장'}</Button>
      <Button className="button--secondary" disabled={busy} onClick={onCancel}>수정 취소</Button>
    </div>
  </form>;
}

export function AccountLoginItem({ item, disabled, onRevoke }: {
  item: AccountSession;
  disabled: boolean;
  onRevoke: () => void;
}) {
  return <article className="account-login" data-current={item.current}>
    <div className="account-login-heading">
      <div>
        <h3>{method(item.authenticationMethod)}</h3>
        <p className="auth-help">최근 세션 발급 · {time(item.issuedAt)}</p>
      </div>
      <StatusBadge tone={item.current ? 'success' : 'neutral'}>
        {item.current ? '현재 로그인' : '다른 로그인'}
      </StatusBadge>
      <Button className="button--secondary" disabled={disabled} onClick={onRevoke}>이 로그인 종료</Button>
    </div>
    <details className="account-login-times">
      <summary>활동과 만료 정보</summary>
      <dl className="application-fields">
        <div><dt>최근 기록된 활동</dt><dd>{time(item.lastSeenAt)}</dd></div>
        <div><dt>활동이 없을 때 만료</dt><dd>{time(item.idleExpiresAt)}</dd></div>
        <div><dt>최대 유지 기한</dt><dd>{time(item.absoluteExpiresAt)}</dd></div>
      </dl>
    </details>
  </article>;
}

function DemoPrivacyPage() {
  return <div className="page account-privacy-page">
    <div className="page-heading">
      <div>
        <h1>개인정보 안내</h1>
        <p>가입 없이 이용하는 체험판입니다. 실제 개인정보를 입력하지 마세요.</p>
      </div>
    </div>
    <div className="account-privacy-grid">
      <section className="auth-card">
        <h2>저장하는 정보</h2>
        <p>체험용 이름은 자동으로 만듭니다. 입력한 예약·건물·공간 정보는 다른 체험자에게도 보이며 매시 정각에 모두 지웁니다. 제때 지우지 못하면 다음 초기화 때 지웁니다.</p>
      </section>
      <section className="auth-card">
        <h2>쿠키와 접속 제한</h2>
        <p>체험 상태를 유지하기 위한 쿠키를 사용합니다. 과도한 접속을 막기 위해 접속 주소를 알아볼 수 없는 값으로 바꾸어 잠시 보관합니다.</p>
      </section>
    </div>
  </div>;
}

export function PrivacyPage() {
  const { auth } = useAuth();
  if (auth?.demo) return <DemoPrivacyPage />;
  return <div className="page account-privacy-page">
    <div className="page-heading">
      <div>
        <h1>개인정보 안내</h1>
        <p>로컬 검증 단계의 안내이며 회사의 최종 정책은 확정 전입니다.</p>
      </div>
    </div>
    <div className="account-privacy-grid">
      <section className="auth-card">
        <h2>수집 항목과 목적</h2>
        <p>계정 생성과 운영자 가입 심사를 위해 가입 이메일·이름과 선택 부서를 사용합니다. 비밀번호 로그인 계정은 비밀번호를 설정합니다. 로그인 유지와 계정 보안을 위해 로그인 수단·세션 정보와 관련 이력을 처리합니다.</p>
      </section>
      <section className="auth-card">
        <h2>비밀번호와 로그인 정보</h2>
        <p>비밀번호는 서버에 해시로 저장하며 원문을 다시 조회하지 않습니다. Google 이메일과 서비스 가입 이메일은 별도로 관리하며 로그인 수단 연결로 서비스 이메일을 변경하지 않습니다.</p>
      </section>
      <section className="auth-card">
        <h2>승인과 이메일 소유 확인</h2>
        <p>운영자의 가입 승인은 이메일 소유 인증을 대신하지 않습니다. Google에서 확인되지 않은 서비스 연락 이메일의 직접 입력도 소유 인증을 뜻하지 않습니다.</p>
      </section>
      <section className="auth-card">
        <h2>로컬 검증과 미확정 정책</h2>
        <p>현재는 로컬 검증 단계이므로 합성 정보로 확인하세요. 회사의 최종 개인정보 처리방침과 보존·파기 기간은 확정 전이며, 이 안내만으로 법적 동의나 운영 정책을 확정하지 않습니다.</p>
      </section>
    </div>
  </div>;
}

export function AccountPage() {
  const session = useAuth();
  const auth = session.auth;
  const navigate = useNavigate();
  const [controller] = useState(() => new AccountController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState<RevokeTarget | null>(null);
  const confirmation = useRef<HTMLHeadingElement>(null);
  const [, setClock] = useState(Date.now());
  const allowed = canViewAccount(auth);
  const writable = canWriteAccount(auth) && !view.uncertain;
  const currentListed = !!view.sessions?.items.some((item) => item.current);

  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    if (allowed && session.ready && !session.busy) void controller.load();
  }, [allowed, controller, session.auth, session.ready, session.busy]);
  useEffect(() => {
    setEditing(false);
  }, [auth?.user?.id, view.profile?.profileVersion, view.profileConflict]);
  useEffect(() => {
    setPending(null);
  }, [auth?.user?.id, view.sessions]);
  useEffect(() => {
    if (pending) confirmation.current?.focus();
  }, [pending]);
  useEffect(() => {
    const until = auth?.mfa.freshUntil;
    if (!until) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(until) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [auth?.mfa.freshUntil]);

  return <div className="page account-settings-page">
    <div className="page-heading">
      <div>
        <h1>내 계정</h1>
        <p>{auth?.demo ? '체험용 이름과 부서를 확인하고 바꿔 볼 수 있습니다.' : '기본 정보·보안 설정과 로그인 목록을 확인합니다.'}</p>
      </div>
    </div>
    {!allowed
      ? <section className="auth-card account-limited" aria-label="현재 계정 안내">
        <h2>{auth?.user?.name || '로그인 상태 확인'}</h2>
        {auth?.user && <p>{auth.user.email}</p>}
        <p>승인된 본인 계정에서 상세 정보와 로그인 목록을 관리할 수 있습니다. 현재 상태에 허용된 기존 절차를 이용해 주세요.</p>
        <div className="review-actions">
          <LinkButton to={auth?.access === 'PASSWORD_CHANGE_ONLY' ? '/password-change-required'
            : auth?.assurance === 'RECOVERY_ONLY' ? '/security/mfa/recover' : auth?.user ? '/account-status' : '/login'}>
            계정 상태 확인
          </LinkButton>
          <LinkButton to="/privacy">개인정보 안내</LinkButton>
        </div>
        {auth?.user?.status === 'PENDING' && <>
          <h2>Slack 알림</h2>
          <p>승인 후 연결할 수 있습니다.</p>
        </>}
      </section>
      : <>
        {auth?.user?.role === 'SUPER_ADMIN' && !canWriteAccount(auth) && <Feedback
          tone="warning"
          title="정보 수정과 로그인 종료 전 추가 인증이 필요합니다"
          description="조회는 계속할 수 있습니다. 계정 보안에서 현재 정책에 맞는 인증 후 직접 다시 시도해 주세요."
        >
          <LinkButton to="/security/mfa">계정 보안으로 이동</LinkButton>
        </Feedback>}
        <p role="status" aria-live="polite" className="account-settings-message">
          {view.message || (view.busy ? '계정 정보를 확인하고 있습니다…' : auth?.demo ? '실제 이름을 입력하지 마세요.' : '가입 이메일은 조회 전용입니다. 로그인 목록 확인은 유휴 기한을 연장하지 않습니다.')}
        </p>
        <div className="account-settings-columns">
          <section className="auth-card account-settings-card" aria-label="계정 기본 정보">
            <h2>기본 정보</h2>
            {view.profile
              ? <>
                <dl className="application-fields">
                  <div><dt>이메일 · 변경 불가</dt><dd>{view.profile.email}</dd></div>
                </dl>
                {editing && writable && !view.profileConflict
                  ? <AccountProfileForm
                    key={`profile/${auth?.user?.id}/${view.profile.profileVersion}`}
                    profile={view.profile}
                    busy={view.busy}
                    onSave={async (name, department) => { await controller.saveProfile(name, department); }}
                    onCancel={() => setEditing(false)}
                  />
                  : <>
                    <dl className="application-fields">
                      <div><dt>이름</dt><dd>{view.profile.name}</dd></div>
                      <div><dt>부서</dt><dd>{view.profile.department || '입력 없음'}</dd></div>
                    </dl>
                    <Button
                      disabled={view.busy || !writable || view.profileConflict}
                      onClick={() => setEditing(true)}
                    >기본 정보 수정</Button>
                  </>}
              </>
              : <p className="auth-help">기본 정보를 확인한 뒤 표시합니다.</p>}
            <Button
              className="button--secondary"
              disabled={view.busy}
              onClick={() => { void controller.load(); }}
            >계정 정보 새로 확인</Button>
          </section>
          {!auth?.demo && <section className="auth-card account-settings-card" aria-label="계정 보안 설정">
            <h2>보안 설정</h2>
            <p>기존 보안 화면에서 로그인 수단과 인증 정보를 관리합니다.</p>
            {auth?.loginMethods.password && <LinkButton to="/account/password">비밀번호 변경</LinkButton>}
            <LinkButton to="/security/login-methods">
              {auth?.loginMethods.password ? '로그인 수단 관리' : '비밀번호 추가·로그인 수단 관리'}
            </LinkButton>
            {auth?.mfa.required && <LinkButton to="/security/mfa">계정 보안·추가 인증</LinkButton>}
          </section>}
        </div>
        {!auth?.demo && <SlackAccountSection />}
        {view.uncertain && <Feedback
          tone="warning"
          title="변경 결과를 먼저 확인해 주세요"
          description="자동으로 다시 제출하지 않습니다. 계정 정보를 새로 조회하거나 현재 로그인 상태를 확인하세요."
        >
          <Button onClick={() => { void session.controller.refresh(); }}>로그인 상태 다시 확인</Button>
        </Feedback>}
        {!auth?.demo && <section className="auth-card account-sessions" aria-label="로그인 목록 관리">
          <div className="account-sessions-heading">
            <div>
              <h2>로그인 목록</h2>
              <p>각 로그인과 그 안의 추가 인증 갱신을 한 항목으로 표시합니다. 실제 기기를 식별한 목록은 아닙니다. 최근 세션 발급은 최초 로그인 시각과 다를 수 있습니다.</p>
            </div>
            <Button
              className="button--secondary"
              disabled={view.busy}
              onClick={() => { void controller.sessions(); }}
            >로그인 목록 새로 확인</Button>
          </div>
          {!currentListed && auth?.session && <section className="account-current-summary" aria-label="현재 로그인 요약">
            <h3>현재 로그인 요약</h3>
            <p className="auth-help">{view.sessions
              ? '현재 로그인 항목이 이 목록에 없어 로그인 상태의 만료 요약만 표시합니다.'
              : '목록 확인 전에는 현재 로그인 상태의 만료 요약만 표시합니다.'}</p>
            <dl className="application-fields">
              <div><dt>로그인 방법</dt><dd>{auth.authenticationMethod === 'GOOGLE' ? 'Google' : '이메일·비밀번호'}</dd></div>
              <div><dt>활동이 없을 때 만료</dt><dd>{time(auth.session.idleExpiresAt)}</dd></div>
              <div><dt>최대 유지 기한</dt><dd>{time(auth.session.absoluteExpiresAt)}</dd></div>
            </dl>
          </section>}
          <div className="review-actions">
            <Button
              className="button--secondary"
              disabled={view.busy || !writable}
              onClick={() => setPending({ kind: 'others' })}
            >다른 로그인 모두 종료</Button>
            <Button
              className="button--secondary"
              disabled={view.busy || !writable}
              onClick={() => setPending({ kind: 'all' })}
            >모든 로그인 종료</Button>
          </div>
          {pending && <section className="account-revoke-confirmation" aria-label="로그인 종료 확인">
            <h3 ref={confirmation} tabIndex={-1}>로그인 종료 범위를 확인하세요</h3>
            <p>{pending.kind === 'all'
              ? '현재 로그인을 포함해 지금 로그인된 모든 항목을 종료합니다. 이후 새로 로그인할 수 있습니다.'
              : pending.kind === 'others'
                ? '현재 로그인은 유지하며 다른 유효한 로그인 항목을 모두 종료합니다.'
                : view.sessions?.items.find((item) => item.id === pending.id)?.current
                  ? '현재 로그인을 종료하고 로그인 화면으로 이동합니다.'
                  : '선택한 다른 로그인을 종료합니다. 같은 로그인에서 추가 인증으로 갱신된 세션도 함께 종료합니다.'}</p>
            <div className="review-actions">
              <Button
                disabled={view.busy || !writable}
                onClick={() => {
                  void controller.revoke(pending).then((result) => {
                    if (result === 'LOGIN') navigate('/login', { replace: true });
                    if (result) setPending(null);
                  });
                }}
              >로그인 종료 확정</Button>
              <Button className="button--secondary" disabled={view.busy} onClick={() => setPending(null)}>종료 취소</Button>
            </div>
          </section>}
          {!view.sessions && <p role="status" className="auth-help">로그인 목록을 확인해 주세요.</p>}
          {view.sessions?.items.length === 0 && <p className="auth-help">이 페이지에 표시할 로그인 항목이 없습니다.</p>}
          {view.sessions?.items.map((item) => <AccountLoginItem
            key={item.id}
            item={item}
            disabled={view.busy || !writable}
            onRevoke={() => setPending({ kind: 'one', id: item.id })}
          />)}
          {view.sessions?.nextCursor && <Button
            className="button--secondary"
            disabled={view.busy}
            onClick={() => { void controller.sessions(true); }}
          >로그인 목록 더 보기</Button>}
        </section>}
        <section className="auth-card account-privacy-link">
          <h2>개인정보 안내</h2>
          <p>{auth?.demo ? '체험판에서 저장하는 정보와 지우는 시점을 확인할 수 있습니다.' : '수집 항목·목적과 로컬 검증 단계의 미확정 정책을 확인할 수 있습니다.'}</p>
          <LinkButton to="/privacy">개인정보 안내 열기</LinkButton>
        </section>
      </>}
  </div>;
}
