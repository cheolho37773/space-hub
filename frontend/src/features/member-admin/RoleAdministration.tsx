import { useState } from 'react';
import { AuthError } from '../auth/session.ts';
import { normalizedReason } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { roleMessage, statusReasonError } from './members.ts';
import type { MemberDetail, MemberRole, MembersController, Page, RoleEvent } from './members.ts';

const roleLabels: Record<MemberRole, string> = {
  MEMBER: '일반 회원',
  SUPER_ADMIN: '전체 운영자',
};

export function RoleRecord({ event }: { event: RoleEvent }) {
  return <article className="review-record">
    <h3>{event.action === 'GRANTED' ? '운영자 지정' : '운영자 권한 회수'}</h3>
    <dl>
      <dt>권한 변경</dt>
      <dd>{roleLabels[event.previousRole]} → {roleLabels[event.nextRole]}</dd>
      <dt>처리 시각</dt>
      <dd>{new Date(event.createdAt).toLocaleString('ko-KR')}</dd>
      <dt>처리 운영자</dt>
      <dd>{event.actor.name}</dd>
    </dl>
    <div className="review-reason">
      <strong>권한 변경 사유</strong>
      <p>{event.reason}</p>
    </div>
  </article>;
}

export function RoleChangeForm({ member, role, busy, controller }: {
  member: MemberDetail;
  role: MemberRole;
  busy: boolean;
  controller: MembersController;
}) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const error = statusReasonError(reason);
  const label = role === 'SUPER_ADMIN' ? '전체 운영자 지정' : '운영자 권한 회수';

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
      void controller.changeRole(role, reason).then((ok) => {
        if (ok) {
          setReason('');
          setConfirming(false);
        }
      });
    }}
  >
    <h3>{label}</h3>
    <p className="auth-help">
      {role === 'SUPER_ADMIN'
        ? '대상의 기존 세션이 종료됩니다. 새 로그인 후 추가 인증이 등록되어 있지 않으면 인증 앱을 등록하고, 이미 등록했다면 해당 기기로 추가 인증을 완료해야 관리 기능을 이용할 수 있습니다.'
        : '대상의 기존 관리 세션이 종료됩니다. 새 로그인 후 일반 회원으로 이용하며 관리 기능에는 접근할 수 없습니다. 비밀번호와 인증 기기는 유지됩니다.'}
    </p>
    <div className="field">
      <label htmlFor="role-change-reason">{label} 사유 (필수)</label>
      <textarea
        id="role-change-reason"
        name="roleReason"
        rows={5}
        required
        autoComplete="off"
        value={reason}
        disabled={busy || confirming}
        aria-invalid={!!reason && !!error}
        aria-describedby="role-reason-help role-reason-count"
        onChange={(event) => setReason(event.target.value)}
      />
      <p
        id="role-reason-count"
        className="auth-help"
        role="status"
      >
        {[...normalizedReason(reason)].length} / 500자
      </p>
      <p
        id="role-reason-help"
        className="auth-help"
      >
        사유는 관리 권한이 있는 운영자에게만 표시됩니다. 민감한 개인정보를 입력하지 마세요. 줄바꿈을 포함해 최대 500자입니다.
      </p>
      {reason && error && <p
        className="field-error"
        role="alert"
      >{error}</p>}
    </div>
    {confirming && <p role="status">
      {member.name} 회원에 대해 {label} 작업을 확정하시겠습니까? 대상의 기존 세션은 종료됩니다.
    </p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || !!error}
      >{busy ? '처리 중…' : confirming ? `${label} 확정` : `${label} 내용 확인`}</Button>
      {confirming && <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => setConfirming(false)}
      >권한 변경 사유 수정</Button>}
    </div>
  </form>;
}

export function RoleAdministration({ member, busy, fresh, history, controller }: {
  member: MemberDetail;
  busy: boolean;
  fresh: boolean;
  history: Page<RoleEvent> | null;
  controller: MembersController;
}) {
  return <section
    className="review-history"
    aria-label="운영자 권한 관리"
  >
    <h2>운영자 권한</h2>
    <p className="auth-help">전체 운영자는 회사 전체를 관리합니다. 비공개 상세나 직접 입력 연락처의 예외 열람 권한은 포함되지 않습니다.</p>
    {member.roleRestrictionCode && <p className="auth-help">
      {roleMessage(new AuthError(409, member.roleRestrictionCode))}
    </p>}
    {fresh && member.allowedRoleChanges.map((role) => <RoleChangeForm
      key={`${member.id}/${member.statusVersion}/${role}`}
      member={member}
      role={role}
      busy={busy}
      controller={controller}
    />)}
    <Button
      className="button--secondary"
      disabled={busy}
      onClick={() => {
        void controller.loadRoleHistory();
      }}
    >{history ? '권한 변경 이력 새로 확인' : '권한 변경 이력 조회'}</Button>
    {history && <section
      className="review-history"
      aria-label="권한 변경 이력"
    >
      <h3>권한 변경 이력</h3>
      {history.items.length === 0 && <p className="auth-help">권한 변경 이력이 없습니다.</p>}
      {history.items.map((event) => <RoleRecord
        key={event.id}
        event={event}
      />)}
      {history.nextCursor && <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => {
          void controller.loadRoleHistory(true);
        }}
      >권한 이력 더 보기</Button>}
    </section>}
  </section>;
}
