import { Icon } from '../../shared/ui/Icon.tsx';
import { MemberDetailPanel, memberStatusLabels } from './MemberDetailPanel.tsx';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { canManage, isFresh } from '../membership/review.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { useReveal } from '../../shared/ui/useReveal.ts';
import { Input } from '../../shared/ui/Input.tsx';
import { MembersController, queryError } from './members.ts';
import type { MemberRole, MemberStatus } from './members.ts';

export { MemberInformation, MemberStatusRecord } from './MemberDetailPanel.tsx';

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
  const detail = useReveal<HTMLElement>(view.selected?.id);
  // Status and role apply at once; the name waits for the button.
  const filter = (next: { status?: MemberStatus | 'ALL'; role?: MemberRole | 'ALL' }) => {
    setStatus(next.status ?? status);
    setRole(next.role ?? role);
    if (!error) void controller.search({ q, status, role, ...next });
  };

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

  return <div className="page review-page member-page">
    <div className="page-heading">
      <div>
        <h1>회원 관리</h1>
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
            description={session.auth?.mfa.freshnessPolicy === 'DEV_SESSION'
              ? '현재 로그인 세션의 추가 인증 상태를 확인해 주세요. 계정 보안에서 확인한 뒤 돌아와 직접 다시 결정하세요.'
              : '최근 5분 이내 추가 인증이 필요합니다. 재인증 후 돌아와 회원을 선택하고 직접 다시 결정하세요.'}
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
              placeholder="이름, 이메일 또는 부서"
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
                  onChange={(event) => filter({ status: event.target.value as MemberStatus | 'ALL' })}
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
                  onChange={(event) => filter({ role: event.target.value as MemberRole | 'ALL' })}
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
          </form>
          <p
            className="auth-help"
            role="status"
            aria-live="polite"
          >
            {view.message || (view.busy ? '회원 정보를 확인하고 있습니다…' : '')}
          </p>
          <div
            className="review-layout"
            aria-busy={view.busy}
          >
            <section
              className="auth-card review-list"
              aria-label="회원 목록"
            >
              <div className="members-list-heading">
                <h2>회원 목록</h2>
                {view.list && <span>{view.list.items.length}명 표시 중</span>}
              </div>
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
                <span
                  className="member-avatar"
                  aria-hidden="true"
                >{member.name.slice(0, 1)}</span>
                <span className="member-row-copy">
                  <strong>{member.name}</strong>
                  <small>{member.email}</small>
                  <small>{member.department || '부서 입력 안 함'} · {member.role === 'SUPER_ADMIN' ? '전체 운영자' : '일반 회원'}</small>
                </span>
                <span className={`member-state member-state--${member.status.toLowerCase()}`}>
                  <span />{memberStatusLabels[member.status]}
                </span>
              </Button>)}
              {view.list?.nextCursor && <Button
                disabled={view.busy}
                onClick={() => {
                  void controller.search(view.filters, true);
                }}
              >회원 더 보기</Button>}
            </section>
            <section
              className="member-detail-shell"
              ref={detail}
              aria-label="회원 상세와 상태 이력"
            >
              {view.selected
                ? <MemberDetailPanel
                  key={`${session.auth?.user?.id}/${view.selected.id}/${view.selected.statusVersion}`}
                  member={view.selected}
                  history={view.history}
                  roleHistory={view.roleHistory}
                  fresh={fresh}
                  busy={view.busy}
                  controller={controller}
                />
                : <div className="member-empty-detail">
                    <span><Icon
                      name="users"
                      size={30}
                    /></span>
                    <h2>회원 정보를 확인하세요</h2>
                    <p>목록에서 회원을 선택하면 상세 정보와 변경 이력을 확인할 수 있습니다.</p>
                  </div>}
            </section>
          </div>
        </>}
  </div>;
}
