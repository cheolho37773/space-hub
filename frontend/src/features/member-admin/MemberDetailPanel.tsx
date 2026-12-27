import { FutureReservationsNote } from '../admin-reservations/FutureReservationsNote.tsx';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Icon } from '../../shared/ui/Icon.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { AuthError } from '../auth/session.ts';
import { normalizedReason } from '../membership/review.ts';
import { memberMessage, roleMessage, statusReasonError } from './members.ts';
import type { MemberAction, MemberDetail, MembersController, MembersView, MemberStatus, StatusEvent } from './members.ts';
import { RoleAdministration, RoleHistoryPanel } from './RoleAdministration.tsx';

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
  return <dl
    className="member-info-grid"
    aria-label="선택한 회원 정보"
  >
    <div className="member-info-email">
      <dt>이메일</dt>
      <dd>{member.email}</dd>
    </div>
    <div>
      <dt>부서</dt>
      <dd>{member.department || '입력 안 함'}</dd>
    </div>
    <div>
      <dt>가입 시각</dt>
      <dd>{time(member.createdAt)}</dd>
    </div>
  </dl>;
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

function StatusChangeForm({ member, action, busy, controller, onCancel }: {
  member: MemberDetail;
  action: MemberAction;
  busy: boolean;
  controller: MembersController;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const error = statusReasonError(reason);
  const label = action === 'SUSPEND' ? '이용 정지' : '재활성화';

  return <form
    className="auth-form member-operation-form"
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
    <h4>{label} 사유</h4>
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
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >작업 취소</Button>
    </div>
  </form>;
}

const sections = [
  { id: 'basic', label: '기본 정보', icon: 'user' },
  { id: 'status', label: '이용 상태', icon: 'activity' },
  { id: 'role', label: '운영자 권한', icon: 'shield' },
  { id: 'history', label: '변경 이력', icon: 'review' },
] as const;
type DetailSection = typeof sections[number]['id'];

function MemberStatusPanel({ member, fresh, busy, controller }: {
  member: MemberDetail;
  fresh: boolean;
  busy: boolean;
  controller: MembersController;
}) {
  const [action, setAction] = useState<MemberAction | null>(null);

  return <div className="member-section-content">
    <div className="member-section-heading">
      <h3>이용 상태</h3>
      <p>회원의 서비스 이용 가능 여부를 관리합니다.</p>
    </div>
    <div className="member-current-state">
      <span>현재 이용 상태</span>
      <strong>{memberStatusLabels[member.status]}</strong>
    </div>
    <div className="member-impact-note">
      <Icon
        name="activity"
        size={18}
      />
      <p>{member.status === 'SUSPENDED'
        ? '재활성화해도 옛 세션은 복구되지 않습니다. 새 로그인부터 이용할 수 있습니다.'
        : member.status === 'ACTIVE'
          ? '이용을 정지하면 기존 로그인 세션이 종료되고 새 로그인이 차단됩니다.'
          : '가입 승인과 계정 복원은 이 화면의 이용 상태 변경으로 처리할 수 없습니다.'}</p>
    </div>
    <div className="member-reservation-note">
      <strong>예약은 자동 취소되지 않습니다</strong>
      <p>정지해도 예약은 자동 취소되지 않습니다.</p>
      {Number.isSafeInteger(member.futureReservationCount)
        && <FutureReservationsNote count={member.futureReservationCount} subject="향후 예약" filters={{ organizer: member.name, suspendedOnly: true }} />}
    </div>
    {fresh && !action && <div className="member-operation-entry">
      {member.allowedActions.map((allowed) => <Button
        key={allowed}
        className={allowed === 'SUSPEND' ? 'button--danger' : ''}
        disabled={busy}
        onClick={() => setAction(allowed)}
      >{allowed === 'SUSPEND' ? '이용 정지 시작' : '재활성화 시작'}</Button>)}
    </div>}
    {fresh && action && member.allowedActions.includes(action) && <StatusChangeForm
      member={member}
      action={action}
      busy={busy}
      controller={controller}
      onCancel={() => setAction(null)}
    />}
  </div>;
}

export function MemberChangeHistory({ history, roleHistory, busy, controller }: {
  history: MembersView['history'];
  roleHistory: MembersView['roleHistory'];
  busy: boolean;
  controller: MembersController;
}) {
  const [kind, setKind] = useState<'status' | 'role'>('status');
  const historyTabs = [
    { id: 'status', label: '이용 상태 이력' },
    { id: 'role', label: '권한 변경 이력' },
  ] as const;
  const historyTabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const selectHistoryKind = (next: 'status' | 'role') => {
    if (busy || next === kind) return;
    setKind(next);
    if (next === 'role') void controller.loadRoleHistory();
  };

  return <div className="member-section-content">
    <div className="member-section-heading">
      <h3>변경 이력</h3>
      <p>이용 상태와 운영자 권한의 변경 기록을 구분해 확인하세요.</p>
    </div>
    <div
      className="member-history-tabs"
      role="tablist"
      aria-label="변경 이력 종류"
    >
      {historyTabs.map((item, index) => <button
        key={item.id}
        id={`member-history-tab-${item.id}`}
        type="button"
        role="tab"
        ref={(element) => {
          historyTabRefs.current[index] = element;
        }}
        aria-selected={kind === item.id}
        aria-controls={`member-history-panel-${item.id}`}
        tabIndex={kind === item.id ? 0 : -1}
        disabled={busy}
        onClick={() => selectHistoryKind(item.id)}
        onKeyDown={(event) => {
          let next = index;
          if (event.key === 'ArrowRight') next = (index + 1) % historyTabs.length;
          else if (event.key === 'ArrowLeft') next = (index + historyTabs.length - 1) % historyTabs.length;
          else if (event.key === 'Home') next = 0;
          else if (event.key === 'End') next = historyTabs.length - 1;
          else return;
          event.preventDefault();
          event.stopPropagation();
          selectHistoryKind(historyTabs[next].id);
          historyTabRefs.current[next]?.focus();
        }}
      >{item.label}</button>)}
    </div>
    <section
      id="member-history-panel-status"
      role="tabpanel"
      aria-labelledby="member-history-tab-status"
      hidden={kind !== 'status'}
      tabIndex={0}
    >
      {kind === 'status' && <section
        className="member-history-list"
        aria-label="회원 상태 변경 이력"
      >
        <h4>이용 상태 변경 이력</h4>
        <p className="auth-help">가입 신청 심사 기록과는 별도로 관리됩니다.</p>
        {history?.items.length === 0 && <p
          className="member-inline-empty"
        >기록된 상태 변경 이력이 없습니다.</p>}
        {!history && <p className="auth-help">상태 변경 이력을 확인하지 못했습니다. 회원을 다시 선택해 주세요.</p>}
        {history?.items.map((event) => <MemberStatusRecord
          key={event.id}
          event={event}
        />)}
        {history?.nextCursor && <Button
          className="button--secondary"
          disabled={busy}
          onClick={() => {
            void controller.historyMore();
          }}
        >상태 이력 더 보기</Button>}
      </section>}
    </section>
    <section
      id="member-history-panel-role"
      role="tabpanel"
      aria-labelledby="member-history-tab-role"
      hidden={kind !== 'role'}
      tabIndex={0}
    >
      {kind === 'role' && <RoleHistoryPanel
        history={roleHistory}
        busy={busy}
        controller={controller}
      />}
    </section>
  </div>;
}

export function MemberDetailPanel({ member, history, roleHistory, fresh, busy, controller }: {
  member: MemberDetail;
  history: MembersView['history'];
  roleHistory: MembersView['roleHistory'];
  fresh: boolean;
  busy: boolean;
  controller: MembersController;
}) {
  const [section, setSection] = useState<DetailSection>('basic');
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);

  return <div className="member-detail-workspace">
    <div className="member-detail-navigation">
      <header className="member-detail-summary">
        <span
          className="member-avatar member-avatar--large"
          aria-hidden="true"
        >{[...member.name][0]}</span>
        <div className="member-summary-copy">
          <h2>{member.name}</h2>
          <div className="member-summary-badges">
            <span className={`member-state member-state--${member.status.toLowerCase()}`}>
              <span />{memberStatusLabels[member.status]}
            </span>
            <span
              className="member-role-badge"
            >{member.role === 'SUPER_ADMIN' ? '전체 운영자' : '일반 회원'}</span>
          </div>
        </div>
      </header>
      <div
        className="member-detail-tabs"
        role="tablist"
        aria-label="회원 상세 항목"
      >
        {sections.map((item, index) => <button
          key={item.id}
          id={`member-detail-tab-${item.id}`}
          type="button"
          role="tab"
          ref={(element) => {
            tabs.current[index] = element;
          }}
          aria-selected={section === item.id}
          aria-controls={`member-detail-panel-${item.id}`}
          tabIndex={section === item.id ? 0 : -1}
          disabled={busy}
          onClick={() => setSection(item.id)}
          onKeyDown={(event) => {
            let next = index;
            if (event.key === 'ArrowRight') next = (index + 1) % sections.length;
            else if (event.key === 'ArrowLeft') next = (index + sections.length - 1) % sections.length;
            else if (event.key === 'Home') next = 0;
            else if (event.key === 'End') next = sections.length - 1;
            else return;
            event.preventDefault();
            setSection(sections[next].id);
            tabs.current[next]?.focus();
          }}
        >
          <Icon
            name={item.icon}
            size={17}
          />
          <span>{item.label}</span>
        </button>)}
      </div>
    </div>
    {(member.restrictionCode || member.roleRestrictionCode || !fresh) && <div
      className="member-protection-notices"
      aria-label="회원 관리 제한 안내"
    >
      {member.restrictionCode && <p>
        <Icon name="shield" size={15} />
        <span>이용 상태: {memberMessage(new AuthError(409, member.restrictionCode))}</span>
      </p>}
      {member.roleRestrictionCode && <p>
        <Icon name="shield" size={15} />
        <span>운영자 권한: {roleMessage(new AuthError(409, member.roleRestrictionCode))}</span>
      </p>}
      {!fresh && <p>
        <Icon name="shield" size={15} />
        <span>상태·권한 변경에는 최근 재인증이 필요합니다. 계정 보안에서 재인증해 주세요.</span>
      </p>}
    </div>}
    {member.suspensionOrigin === 'UNKNOWN' && <p
      className="member-persistent-note"
    >기존 정지 기록을 확인할 수 없어 재활성화할 수 없습니다.</p>}
    {['PENDING', 'REJECTED'].includes(member.status) && <p className="member-persistent-note">
      가입 승인은 <Link to="/admin/membership-applications">가입 신청 심사</Link>에서 진행하세요.
    </p>}
    {sections.map((item) => <section
      key={item.id}
      id={`member-detail-panel-${item.id}`}
      className="member-detail-panel"
      role="tabpanel"
      aria-labelledby={`member-detail-tab-${item.id}`}
      hidden={section !== item.id}
      tabIndex={0}
    >
      {section === item.id && <>
        {item.id === 'basic' && <div className="member-section-content">
          <div className="member-section-heading">
            <h3>기본 정보</h3>
            <p>가입 시 등록된 회원 정보입니다.</p>
          </div>
          <MemberInformation member={member} />
        </div>}
        {item.id === 'status' && <MemberStatusPanel
          member={member}
          fresh={fresh}
          busy={busy}
          controller={controller}
        />}
        {item.id === 'role' && <RoleAdministration
          member={member}
          busy={busy}
          fresh={fresh}
          controller={controller}
        />}
        {item.id === 'history' && <MemberChangeHistory
          history={history}
          roleHistory={roleHistory}
          busy={busy}
          controller={controller}
        />}
      </>}
    </section>)}
  </div>;
}
