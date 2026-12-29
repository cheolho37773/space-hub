import { useEffect, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { canManage, isFresh, normalizedReason, reasonError } from '../membership/review.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { ResetController, resetStatusLabels } from './reset.ts';
import type { ResetAction, ResetRequest, ResetStatus } from './reset.ts';

const actionLabels: Record<ResetAction, string> = { APPROVE: '승인', REJECT: '반려', REISSUE: '재발급' };
const eventLabels = {
  REQUESTED: '초기화 요청', APPROVED: '승인·임시 발급', REJECTED: '반려', REISSUED: '임시 재발급',
  CANCELLED: '취소', COMPLETED: '최초 변경 완료', PASSWORD_CHANGED: '비밀번호 변경',
};
function date(value: string | null) {
  return value ? new Date(value).toLocaleString('ko-KR') : '없음';
}

export function TemporaryPassword({ password, onClose }: { password: string; onClose: () => void }) {
  const [visible, setVisible] = useState(false);
  const [message, setMessage] = useState('');

  return <section className="temporary-password" aria-label="일회용 임시 비밀번호">
    <h2>임시 비밀번호를 안전하게 전달하세요</h2>
    <p>발급 응답에서 한 번만 제공됩니다. 닫거나 화면을 나가면 다시 확인할 수 없습니다. 운영자가 신원을 확인한 본인에게 직접 전달하세요. 유효 시간은 발급 후 30분입니다.</p>
    {visible
      ? <code className="temporary-password-value">{password}</code>
      : <p className="auth-help">원문은 아직 표시하지 않았습니다.</p>}
    <div className="review-actions">
      {!visible && <Button onClick={() => setVisible(true)}>임시 비밀번호 표시</Button>}
      {visible && <Button
        className="button--secondary"
        onClick={() => {
          void (async () => {
            try {
              await navigator.clipboard.writeText(password);
              setMessage('복사했습니다. 안전하게 전달한 뒤 클립보드도 직접 정리해 주세요.');
            } catch {
              setMessage('복사할 수 없습니다. 표시된 값을 안전하게 직접 전달해 주세요.');
            }
          })();
        }}
      >임시 비밀번호 복사</Button>}
      <Button className="button--secondary" onClick={onClose}>임시 비밀번호 닫기</Button>
    </div>
    <p role="status" aria-live="polite" className="auth-help">{message}</p>
  </section>;
}

function ResetDecision({ request, controller, busy }: {
  request: ResetRequest;
  controller: ResetController;
  busy: boolean;
}) {
  const [action, setAction] = useState<ResetAction | null>(null);
  const [reason, setReason] = useState('');
  const [identity, setIdentity] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const error = reasonError(reason);
  const count = [...normalizedReason(reason)].length;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || error || (action !== 'REJECT' && !identity)) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    await controller.decide(action, reason, identity);
    setAction(null);
    setReason('');
    setIdentity(false);
    setConfirming(false);
  }

  if (!action) return <div className="review-actions" aria-label="초기화 요청 처리">
    {request.allowedActions.map((item) => <Button
      key={item}
      className={item === 'REJECT' ? 'button--secondary' : undefined}
      disabled={busy}
      onClick={() => setAction(item)}
    >{actionLabels[item]} 준비</Button>)}
  </div>;

  return <form
    className="auth-form reset-decision"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <h3>{actionLabels[action]} 전 확인</h3>
    {action !== 'REJECT' && <p className="auth-help">임시 비밀번호를 새로 발급하고 대상의 모든 기존 세션을 종료합니다. 가입 상태·역할·인증 기기는 변경하지 않습니다. 본인의 신원을 서비스 밖에서 직접 확인하세요.</p>}
    <label className="field">
      <span>처리 사유</span>
      <textarea
        name="reason"
        required
        value={reason}
        disabled={busy || confirming}
        aria-describedby="reset-reason-count"
        onChange={(event) => setReason(event.target.value)}
      />
    </label>
    <p id="reset-reason-count" className="auth-help">{count}/500자 {error || ''}</p>
    {action !== 'REJECT' && <label className="reset-identity">
      <input
        name="identityConfirmed"
        type="checkbox"
        checked={identity}
        required
        disabled={busy || confirming}
        onChange={(event) => setIdentity(event.target.checked)}
      />
      대상 본인의 신원을 확인했습니다
    </label>}
    {confirming && <p role="status">
      {request.target.name} 회원의 요청을 {actionLabels[action]}하시겠습니까?{' '}
      {action === 'REJECT'
        ? '반려 사유가 이력에 남습니다.'
        : '처리 후 임시 비밀번호는 한 번만 표시할 수 있습니다.'}
    </p>}
    <div className="review-actions">
      <Button type="submit" disabled={busy || !!error || (action !== 'REJECT' && !identity)}>
        {busy ? '처리 중…' : `${actionLabels[action]} ${confirming ? '확정' : '내용 확인'}`}
      </Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => {
          setAction(null);
          setReason('');
          setIdentity(false);
          setConfirming(false);
        }}
      >처리 취소</Button>
    </div>
  </form>;
}

export function PasswordResetRequestsPage() {
  const session = useAuth();
  const [controller] = useState(() => new ResetController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [, setClock] = useState(Date.now());
  const freshUntil = session.auth?.mfa.freshUntil;
  const allowed = canManage(session.auth);
  const fresh = isFresh(session.auth);

  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    if (allowed && session.ready && !session.busy) void controller.search();
  }, [allowed, controller, session.ready, session.busy, session.auth]);
  useEffect(() => {
    if (!freshUntil) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(freshUntil) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [freshUntil]);

  return <div className="page password-reset-page">
    <div className="page-heading">
      <div>
        <h1>비밀번호 초기화 요청</h1>
        <p>다른 회원·운영자의 신원을 확인하고 임시 비밀번호를 직접 전달하세요.</p>
      </div>
    </div>
    {!allowed
      ? <Feedback title="운영자 추가 인증이 필요합니다" description="정상 자격의 전체 운영자가 추가 인증을 완료한 뒤 이용할 수 있습니다.">
        <LinkButton to={session.auth?.user ? '/security/mfa' : '/login'}>계정 확인</LinkButton>
      </Feedback>
      : <>
        {!fresh && <Feedback title="중요 작업 전 인증 상태를 확인하세요" description="계정 보안에서 현재 정책에 맞는 추가 인증을 완료하고 직접 다시 결정하세요.">
          <LinkButton to="/security/mfa">계정 보안으로 이동</LinkButton>
        </Feedback>}
        <div className="membership-toolbar review-actions">
          <label className="field">
            <span>요청 상태</span>
            <select
              name="status"
              value={view.status}
              disabled={view.busy}
              onChange={(event) => { void controller.search(event.target.value as ResetStatus); }}
            >
              {Object.entries(resetStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <Button
            disabled={view.busy}
            className="button--secondary"
            onClick={() => { void controller.search(view.status); }}
          >목록 새로 확인</Button>
        </div>
        <p role="status" aria-live="polite" className="auth-help">
          {view.message || (view.busy ? '요청을 확인하고 있습니다…' : '임시 비밀번호는 발급 응답에서만 확인할 수 있습니다.')}
        </p>
        <div className="review-layout reset-layout" aria-busy={view.busy}>
          <section className="auth-card reset-list" aria-label="초기화 요청 목록">
            <h2>{resetStatusLabels[view.status]} 요청</h2>
            {view.list?.items.length === 0 && <p className="auth-help">해당 상태의 요청이 없습니다.</p>}
            {view.list?.items.map((item) => <Button
              key={item.id}
              className="button--secondary review-list-item"
              disabled={view.busy}
              aria-pressed={view.selected?.id === item.id}
              onClick={() => { void controller.select(item.id); }}
            >
              <strong>{item.target.name}</strong>
              <small>{item.target.email}</small>
              <small>{resetStatusLabels[item.status]} · {date(item.createdAt)}</small>
            </Button>)}
            {view.list?.nextCursor && <Button
              disabled={view.busy}
              onClick={() => { void controller.search(view.status, true); }}
            >요청 더 보기</Button>}
          </section>
          <section className="auth-card reset-detail" aria-label="초기화 요청 상세">
            <h2>요청 상세</h2>
            {!view.selected && <p className="auth-help">목록에서 요청을 선택해 주세요.</p>}
            {view.selected && <>
              <dl className="application-fields">
                <div><dt>대상</dt><dd>{view.selected.target.name}</dd></div>
                <div><dt>이메일</dt><dd>{view.selected.target.email}</dd></div>
                <div><dt>요청 상태</dt><dd>{resetStatusLabels[view.selected.status]}</dd></div>
                <div><dt>요청 시각</dt><dd>{date(view.selected.createdAt)}</dd></div>
                <div><dt>처리자</dt><dd>{view.selected.reviewer?.name || '없음'}</dd></div>
                <div><dt>임시 만료</dt><dd>{date(view.selected.expiresAt)}</dd></div>
              </dl>
              {view.selected.reason && <section><h3>처리 사유</h3><p className="plain-reason">{view.selected.reason}</p></section>}
              <Button
                className="button--secondary"
                disabled={view.busy}
                onClick={() => { void controller.select(view.selected!.id); }}
              >최신 상태 확인</Button>
              {view.uncertain && <Feedback
                tone="warning"
                title="처리 결과를 먼저 확인하세요"
                description="자동으로 다시 제출하지 않습니다. 최신 상태 확인 후 필요하면 별도 재발급을 직접 준비하세요."
              />}
              {view.selected.restrictionCode && <p className="auth-help">{view.selected.target.id === session.auth?.user?.id
                ? '본인의 요청은 처리할 수 없습니다. 다른 운영자에게 요청하세요.'
                : '현재 요청 또는 대상 상태에서는 처리할 수 없습니다. 최신 상태를 확인하세요.'}</p>}
              {fresh && !view.uncertain
                && view.selected.target.id !== session.auth?.user?.id
                && view.selected.allowedActions.length > 0 && <ResetDecision
                key={`decision/${view.selected.id}/${view.selected.version}`}
                request={view.selected}
                controller={controller}
                busy={view.busy}
              />}
              {view.temporaryPassword && <TemporaryPassword
                key={`temporary/${view.selected.id}/${view.selected.version}`}
                password={view.temporaryPassword}
                onClose={() => controller.clearSecret()}
              />}
              <details className="application-history">
                <summary>초기화 요청 이력</summary>
                <div className="application-history-content">
                  {view.history?.items.length === 0 && <p>이력이 없습니다.</p>}
                  {!view.history && <p className="auth-help">최신 상태 확인으로 이력을 다시 조회할 수 있습니다. 일회 비밀번호 표시는 폐기됩니다.</p>}
                  {view.history?.items.map((item) => <section key={item.id}>
                    <h3>{eventLabels[item.action]}</h3>
                    <p className="auth-help">{item.actor?.name || '시스템'} · {date(item.createdAt)}</p>
                    {item.reason && <p className="plain-reason">{item.reason}</p>}
                  </section>)}
                  {view.history?.nextCursor && <Button
                    disabled={view.busy}
                    onClick={() => { void controller.historyMore(); }}
                  >이력 더 보기</Button>}
                </div>
              </details>
            </>}
          </section>
        </div>
      </>}
  </div>;
}
