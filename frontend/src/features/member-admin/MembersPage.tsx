import { RoleAdministration } from './RoleAdministration.tsx';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { canManage, isFresh, normalizedReason } from '../membership/review.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { MembersController, memberMessage, queryError, statusReasonError } from './members.ts';
import type { MemberAction, MemberDetail, MemberRole, MemberStatus, StatusEvent } from './members.ts';
import { AuthError } from '../auth/session.ts';

export const memberStatusLabels: Record<MemberStatus, string> = {
  ACTIVE: '이용 가능',
  PENDING: '가입 승인 대기',
  REJECTED: '가입 반려',
  SUSPENDED: '이용 정지',
  WITHDRAWN: '탈퇴',
};

function time(value: string) {
  return new Date(value).toLocaleString('ko-KR');
}

export function MemberInformation({ member }: { member: MemberDetail }) {
  return <section
    className="review-record"
    aria-label="선택한 회원 정보"
  >
    <h3>{member.name} · {memberStatusLabels[member.status]}</h3>
    <dl>
      <dt>이메일</dt>
      <dd>{member.email}</dd>
      <dt>부서</dt>
      <dd>{member.department || '입력 안 함'}</dd>
      <dt>역할</dt>
      <dd>{member.role === 'SUPER_ADMIN' ? '전체 운영자' : '일반 회원'}</dd>
      <dt>가입 시각</dt>
      <dd>{time(member.createdAt)}</dd>
    </dl>
    {member.restrictionCode && <p className="auth-help">
      {memberMessage(new AuthError(409, member.restrictionCode))}
    </p>}
    {member.suspensionOrigin === 'UNKNOWN' && <p className="auth-help">
      기존 정지 기록을 확인할 수 없어 재활성화할 수 없습니다.
    </p>}
    {['PENDING', 'REJECTED'].includes(member.status) && <p className="auth-help">
      가입 승인은 <Link to="/admin/membership-applications">가입 신청 심사</Link>에서 진행하세요.
    </p>}
  </section>;
}

export function MemberStatusRecord({ event }: { event: StatusEvent }) {
  return <article className="review-record">
    <h3>{event.action === 'SUSPENDED' ? '이용 정지' : '재활성화'} · {time(event.createdAt)}</h3>
    <dl>
      <dt>상태 변경</dt>
      <dd>{memberStatusLabels[event.previousStatus]} → {memberStatusLabels[event.nextStatus]}</dd>
      <dt>처리 운영자</dt>
      <dd>{event.actor.name}</dd>
    </dl>
    <div className="review-reason">
      <strong>처리 사유</strong>
      <p>{event.reason}</p>
    </div>
  </article>;
}

function StatusChangeForm({ member, action, busy, controller }: {
  member: MemberDetail;
  action: MemberAction;
  busy: boolean;
  controller: MembersController;
}) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const error = statusReasonError(reason);
  const label = action === 'SUSPEND' ? '이용 정지' : '재활성화';

  return <form
    className="auth-form review-decision"
    aria-label={`${label} 확인`}
    aria-busy={busy}
    onSubmit={(event) => {
      event.preventDefault();
      if (!confirming) {
        setConfirming(true);
        return;
      }
      void controller.change(action, reason).then((ok) => {
        if (ok) {
          setReason('');
          setConfirming(false);
        }
      });
    }}
  >
    <h2>{label}</h2>
    <p className="auth-help">
      {action === 'SUSPEND'
        ? '기존 세션을 종료하고 새 로그인을 차단합니다.'
        : '원래 역할·비밀번호·인증 기기는 유지합니다. 옛 세션은 복구되지 않으며 새 로그인이 필요합니다.'}
    </p>
    <div className="field">
      <label htmlFor="member-status-reason">{label} 사유 (필수)</label>
      <textarea
        id="member-status-reason"
        name="reason"
        rows={5}
        required
        autoComplete="off"
        value={reason}
        disabled={busy || confirming}
        aria-invalid={!!reason && !!error}
        aria-describedby="member-reason-help member-reason-count"
        onChange={(event) => setReason(event.target.value)}
      />
      <p
        id="member-reason-count"
        className="auth-help"
        role="status"
      >
        {[...normalizedReason(reason)].length} / 500자
      </p>
      <p
        id="member-reason-help"
        className="auth-help"
      >
        처리 사유는 관리 권한이 있는 운영자에게만 표시됩니다. 민감한 개인정보를 입력하지 마세요. 줄바꿈을 포함해 최대 500자입니다.
      </p>
      {reason && error && <p
        className="field-error"
        role="alert"
      >{error}</p>}
    </div>
    {confirming && <p role="status">
      {member.name} 회원의 {label}를 확정하시겠습니까?
    </p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || !!error}
      >
        {busy ? '처리 중…' : confirming ? `${label} 확정` : `${label} 내용 확인`}
      </Button>
      {confirming && <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => setConfirming(false)}
      >사유 수정으로 돌아가기</Button>}
    </div>
  </form>;
}

export function MembersPage() {
  const session = useAuth();
  const [controller] = useState(() => new MembersController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<MemberStatus | 'ALL'>('ALL');
  const [role, setRole] = useState<MemberRole | 'ALL'>('ALL');
  const [clock, setClock] = useState(Date.now());
  const freshUntil = session.auth?.mfa.freshUntil;
  const allowed = canManage(session.auth);
  const error = queryError(q);
  const fresh = isFresh(session.auth, clock);

  useEffect(() => () => controller.dispose(), [controller]);

  useEffect(() => {
    setQ('');
    setStatus('ALL');
    setRole('ALL');
    if (allowed && !session.busy) void controller.search();
  }, [controller, session.auth, session.busy, allowed]);

  useEffect(() => {
    setClock(Date.now());
    if (!freshUntil) return;
    const timer = window.setTimeout(
      () => setClock(Date.now()),
      Math.max(0, Date.parse(freshUntil) - Date.now() + 10)
    );
    return () => window.clearTimeout(timer);
  }, [freshUntil]);

  return <div className="page review-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">MEMBER ADMINISTRATION</p>
        <h1>회원 관리</h1>
        <p>최소 회원 정보와 상태 이력을 확인하고 이용 정지·재활성화를 처리하세요.</p>
      </div>
    </div>
    {session.busy
      ? <p role="status">로그인 상태 확인 중…</p>
      : !allowed
        ? <Feedback
          title="운영자 추가 인증이 필요합니다"
          description="승인된 전체 운영자가 추가 인증을 완료한 세션에서 회원 관리를 이용할 수 있습니다."
        >
            <LinkButton
              to={session.auth?.user ? '/security/mfa' : '/login?returnTo=%2Fadmin%2Fmembers'}
            >
              {session.auth?.user ? '계정 보안으로 이동' : '로그인'}
            </LinkButton>
          </Feedback>
        : <>
          {!fresh && <Feedback
            tone="warning"
            title="중요 작업 전 재인증이 필요합니다"
            description="최근 5분 이내 추가 인증이 필요합니다. 재인증 후 돌아와 회원을 선택하고 직접 다시 결정하세요."
          >
            <LinkButton to="/security/mfa">계정 보안에서 재인증</LinkButton>
          </Feedback>}
          <form
            className="auth-card member-search"
            aria-label="회원 검색"
            aria-busy={view.busy}
            onSubmit={(event) => {
              event.preventDefault();
              void controller.search({ q, status, role });
            }}
          >
            <Input
              label="이름·이메일·부서 검색"
              name="q"
              autoComplete="off"
              value={q}
              disabled={view.busy}
              error={error || undefined}
              onChange={(event) => setQ(event.target.value)}
            />
            <div className="review-actions">
              <div className="field">
                <label htmlFor="member-status-filter">회원 상태</label>
                <select
                  id="member-status-filter"
                  value={status}
                  disabled={view.busy}
                  onChange={(event) => setStatus(event.target.value as MemberStatus | 'ALL')}
                >
                  <option value="ALL">모든 상태</option>
                  {Object.entries(memberStatusLabels).map(([value, label]) => <option
                    key={value}
                    value={value}
                  >{label}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="member-role-filter">회원 역할</label>
                <select
                  id="member-role-filter"
                  value={role}
                  disabled={view.busy}
                  onChange={(event) => setRole(event.target.value as MemberRole | 'ALL')}
                >
                  <option value="ALL">모든 역할</option>
                  <option value="MEMBER">일반 회원</option>
                  <option value="SUPER_ADMIN">전체 운영자</option>
                </select>
              </div>
              <Button
                type="submit"
                disabled={view.busy || !!error}
              >회원 검색</Button>
            </div>
            <p className="auth-help">검색어를 비우면 전체 목록을 확인합니다. 검색은 로그인 유휴시간을 연장하지 않습니다.</p>
          </form>
          <p
            className="auth-help"
            role="status"
            aria-live="polite"
          >
            {view.message || (view.busy ? '회원 정보를 확인하고 있습니다…' : '조건을 입력한 뒤 회원 검색을 선택하세요.')}
          </p>
          <div
            className="review-layout"
            aria-busy={view.busy}
          >
            <section
              className="auth-card review-list"
              aria-label="회원 목록"
            >
              <h2>회원 목록</h2>
              {view.list?.items.length === 0 && <p className="auth-help">조건에 맞는 회원이 없습니다.</p>}
              {view.list?.items.map((member) => <Button
                key={member.id}
                className="button--secondary review-list-item"
                disabled={view.busy}
                aria-pressed={view.selected?.id === member.id}
                onClick={() => {
                  void controller.select(member.id);
                }}
              >
                <span>{member.name} · {memberStatusLabels[member.status]}</span>
                <small>{member.email}</small>
                <small>{member.department || '부서 입력 안 함'} · {member.role === 'SUPER_ADMIN' ? '전체 운영자' : '일반 회원'}</small>
              </Button>)}
              {view.list?.nextCursor && <Button
                disabled={view.busy}
                onClick={() => {
                  void controller.search(view.filters, true);
                }}
              >회원 더 보기</Button>}
            </section>
            <section
              className="auth-card review-detail"
              aria-label="회원 상세와 상태 이력"
            >
              <h2>회원 상세</h2>
              {!view.selected && <p className="auth-help">목록에서 회원을 선택하세요.</p>}
              {view.selected && <>
                <MemberInformation member={view.selected} />
                <Feedback
                  title="예약 영향 안내"
                  description="정지해도 예약은 자동 취소되지 않습니다. 예약 영향 조회 기능은 아직 제공되지 않습니다."
                />
                {fresh && view.selected.allowedActions.map((action) => <StatusChangeForm
                  key={`${view.selected!.id}/${view.selected!.statusVersion}/${action}`}
                  member={view.selected!}
                  action={action}
                  controller={controller}
                  busy={view.busy}
                />)}
                <RoleAdministration
                  member={view.selected}
                  busy={view.busy}
                  fresh={fresh}
                  history={view.roleHistory}
                  controller={controller}
                />
                {view.history && <section
                  className="review-history"
                  aria-label="회원 상태 변경 이력"
                >
                  <h2>상태 변경 이력</h2>
                  <p className="auth-help">가입 신청 차수와 별개인 이용 정지·재활성화 기록입니다.</p>
                  {view.history.items.length === 0 && <p
                    className="auth-help"
                  >기록된 상태 변경 이력이 없습니다.</p>}
                  {view.history.items.map((event) => <MemberStatusRecord
                    key={event.id}
                    event={event}
                  />)}
                  {view.history.nextCursor && <Button
                    className="button--secondary"
                    disabled={view.busy}
                    onClick={() => {
                      void controller.historyMore();
                    }}
                  >상태 이력 더 보기</Button>}
                </section>}
              </>}
            </section>
          </div>
        </>}
  </div>;
}
