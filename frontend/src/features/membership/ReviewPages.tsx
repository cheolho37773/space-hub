import { Icon } from '../../shared/ui/Icon.tsx';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import {
  canManage,
  isFresh,
  normalizedReason,
  profileError,
  reasonError,
  ReviewController
} from './review.ts';
import type { AdminApplication, Application, ReviewStatus } from './review.ts';

const labels: Record<ReviewStatus, string> = {
  PENDING: '승인 대기',
  APPROVED: '승인 완료',
  REJECTED: '가입 반려',
};

function useReview() {
  const session = useAuth();
  const [controller] = useState(() => new ReviewController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);

  useEffect(() => () => controller.dispose(), [controller]);

  return { ...view, controller, session };
}

function date(value: string | null) {
  return value ? new Date(value).toLocaleString('ko-KR') : '기록 없음';
}

export function ApplicationRecord({ application }: {
  application: Application | AdminApplication
}) {
  const admin = 'applicant' in application ? application : null;

  return <article className="review-record application-record">
    <div className="application-record-heading">
      <Icon
        name="review"
        size={21}
      />
      <h3>{application.round}차 신청 · {labels[application.status]}</h3>
    </div>
    <dl className="application-fields">
      <dt>신청 이름</dt>
      <dd>{application.snapshot.name}</dd>
      <dt>부서</dt>
      <dd>{application.snapshot.department || '입력 안 함'}</dd>
      {admin && <>
        <dt>이메일</dt>
        <dd>{admin.applicant.email}</dd>
      </>}
      <dt>신청 시각</dt>
      <dd>{date(application.submittedAt)}</dd>
      <dt>심사 시각</dt>
      <dd>{date(application.reviewedAt)}</dd>
      {admin?.reviewer && <>
        <dt>심사 운영자</dt>
        <dd>{admin.reviewer.name}</dd>
      </>}
    </dl>
    {application.source === 'LEGACY_IMPORT' && <p className="auth-help">
      기존 계정 이관 · 이관 시각: {date(application.importedAt)}. 원래 신청 시각은 기록이 없습니다.
    </p>}
    {application.legacyDecisionUnknown && <p
      className="auth-help"
    >이관 전 심사 기록 없음 · 반려 사유·처리자·처리 시각은 확인할 수 없습니다.</p>}
    {application.rejectionReason !== null && <div className="review-reason">
      <strong>반려 사유</strong>
      <p>{application.rejectionReason}</p>
    </div>}
  </article>;
}

function History({ items, more, busy, onMore }: {
  items: Application[];
  more: boolean;
  busy: boolean;
  onMore: () => void;
}) {
  return <details className="application-history">
    <summary><span>신청 차수 이력</span><Icon
      name="arrow"
      size={17}
    /></summary>
    <div
      className="application-history-content"
      aria-label="신청 차수 이력"
    >
      {items.length === 0 && <p className="auth-help">신청 이력이 없습니다.</p>}
      {items.map((application) => <ApplicationRecord
        key={application.id}
        application={application}
      />)}
      {more && <Button
        className="button--secondary"
        disabled={busy}
        onClick={onMore}
      >이력 더 보기</Button>}
    </div>
  </details>;
}

function DecisionForm({ application, controller, busy }: {
  application: AdminApplication;
  controller: ReviewController;
  busy: boolean;
}) {
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [reason, setReason] = useState('');
  const error = reasonError(reason);

  return <section
    className="application-decision"
    aria-label="신청 심사"
  >
    <h2>신청 심사</h2>
    <p className="auth-help">결정하면 신청자의 기존 세션이 종료됩니다. 신청자는 다시 로그인해야 합니다.</p>
    {!decision && <div className="review-actions">
      <Button
        disabled={busy}
        onClick={() => setDecision('approve')}
      >승인 준비</Button>
      <Button
        className="button--danger"
        disabled={busy}
        onClick={() => setDecision('reject')}
      >반려 준비</Button>
    </div>}
    {decision && <form
      className="auth-form application-confirmation"
      onSubmit={(event) => {
        event.preventDefault();
        void controller.decide(decision, reason).then((ok) => {
          if (ok) {
            setDecision(null);
            setReason('');
          }
        });
      }}
      aria-busy={busy}
    >
      <h3>{application.round}차 신청을 {decision === 'approve' ? '승인' : '반려'}하시겠습니까?</h3>
      {decision === 'reject' && <div className="field">
        <label htmlFor="rejection-reason">반려 사유 (필수)</label>
        <textarea
          id="rejection-reason"
          name="reason"
          rows={5}
          required
          value={reason}
          autoComplete="off"
          aria-invalid={!!reason && !!error}
          aria-describedby="reason-help reason-counter"
          disabled={busy}
          onChange={(event) => setReason(event.target.value)}
        />
        <p
          id="reason-counter"
          className="auth-help"
          role="status"
        >{[...normalizedReason(reason)].length} / 500자</p>
        <p
          id="reason-help"
          className="auth-help"
        >사유는 해당 본인과 심사 운영자에게 공개됩니다. 민감한 개인정보를 입력하지 마세요. 줄바꿈을 포함해 최대 500자입니다.</p>
        {reason && error && <p
          className="field-error"
          role="alert"
        >{error}</p>}
      </div>}
      <div className="review-actions">
        <Button
          type="submit"
          disabled={busy || (decision === 'reject' && !!error)}
        >
          {busy ? '처리 중…' : decision === 'approve' ? '승인 확정' : '반려 확정'}
        </Button>
        <Button
          className="button--secondary"
          disabled={busy}
          onClick={() => {
            setDecision(null);
            setReason('');
          }}
        >취소</Button>
      </div>
    </form>}
  </section>;
}

export function AdminMembershipPage() {
  const review = useReview();
  const { controller, session } = review;
  const [clock, setClock] = useState(Date.now());
  const freshUntil = session.auth?.mfa.freshUntil;
  const allowed = canManage(session.auth);

  useEffect(() => {
    if (allowed && !session.busy) void controller.list();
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

  const fresh = isFresh(session.auth, clock);

  return <div className="page review-page membership-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">MEMBERSHIP REVIEW</p>
        <h1>가입 신청 심사</h1>
        <p>신청 차수와 내용을 확인한 뒤 승인하거나 반려하세요.</p>
      </div>
    </div>
    {session.busy
      ? <p role="status">로그인 상태 확인 중…</p>
      : !allowed
        ? <Feedback
          title="운영자 추가 인증이 필요합니다"
          description="승인된 전체 운영자가 추가 인증을 완료한 세션에서만 가입 심사를 이용할 수 있습니다."
        >
          <LinkButton
            to={session.auth?.user
              ? '/security/mfa'
              : '/login?returnTo=%2Fadmin%2Fmembership-applications'}
          >
            {session.auth?.user ? '계정 보안으로 이동' : '로그인'}
          </LinkButton>
        </Feedback>
        : <>
          {!fresh && <Feedback
            tone="warning"
            title="결정 전 재인증이 필요합니다"
            description={session.auth?.mfa.freshnessPolicy === 'DEV_SESSION'
              ? '현재 로그인 세션의 추가 인증 상태를 확인해 주세요. 계정 보안에서 확인한 뒤 이 목록으로 돌아와 직접 다시 결정하세요.'
              : '최근 5분 이내 인증이 필요합니다. 재인증한 뒤 이 목록으로 돌아와 직접 다시 결정하세요.'}
          >
            <LinkButton to="/security/mfa">계정 보안에서 재인증</LinkButton>
          </Feedback>}
          <p
            className="auth-help"
            role="status"
            aria-live="polite"
          >{review.message || (review.busy ? '신청을 확인하고 있습니다…' : '최신 상태 확인은 아래 버튼을 이용하세요.')}</p>
          <div className="review-actions membership-toolbar">
            <label
              className="field"
              htmlFor="review-status"
            >
              신청 상태
              <select
                id="review-status"
                value={review.status}
                disabled={review.busy}
                onChange={(event) => {
                  void controller.list(event.target.value as ReviewStatus);
                }}
              >
                {Object.entries(labels).map(([value, label]) => <option
                  key={value}
                  value={value}
                >{label}</option>)}
              </select>
            </label>
            <Button
              className="button--secondary"
              disabled={review.busy}
              onClick={() => {
                void controller.list(review.status);
              }}
            >목록 새로 확인</Button>
          </div>
          <div
            className="review-layout membership-review-layout"
            aria-busy={review.busy}
          >
            <section
              className="auth-card review-list membership-list"
              aria-label="가입 신청 목록"
            >
              <div className="membership-list-heading">
                <h2>{labels[review.status]} 신청</h2>
                {review.list && <span>{review.list.items.length}건 표시 중</span>}
              </div>
              {review.list?.items.length === 0 && <p className="auth-help">해당 상태의 신청이 없습니다.</p>}
              {review.list?.items.map((application) => <Button
                key={application.id}
                className="button--secondary review-list-item membership-list-row"
                disabled={review.busy}
                aria-pressed={review.selected?.id === application.id}
                onClick={() => {
                  void controller.select(application.id);
                }}
              >
                <span
                  className="application-row-avatar"
                  aria-hidden="true"
                >{[...application.snapshot.name][0]}</span>
                <span className="application-row-copy">
                  <strong>{application.snapshot.name} · {application.round}차</strong>
                  <small>{application.applicant.email}</small>
                  <small>{date(application.sortAt)}</small>
                </span>
              </Button>)}
              {review.list?.nextCursor && <Button
                disabled={review.busy}
                onClick={() => {
                  void controller.list(review.status, true);
                }}
              >신청 더 보기</Button>}
            </section>
            <section
              className="auth-card application-detail"
              aria-label="선택한 신청 상세"
            >
              <div className="membership-list-heading">
                <h2>신청 상세</h2>
              </div>
              <div className="application-detail-content">
                {!review.selected && <div className="application-empty">
                  <Icon
                    name="review"
                    size={30}
                  />
                  <h3>심사할 신청을 선택하세요</h3>
                  <p>신청 정보와 과거 차수를 확인한 뒤 승인하거나 반려할 수 있습니다.</p>
                </div>}
                {review.selected && <>
                  <ApplicationRecord application={review.selected} />
                  {review.selected.canReview && fresh && <DecisionForm
                    key={`${review.selected.id}/${review.selected.version}`}
                    application={review.selected}
                    controller={controller}
                    busy={review.busy}
                  />}
                  {review.history && <History
                    items={review.history.items}
                    more={!!review.history.nextCursor}
                    busy={review.busy}
                    onMore={() => {
                      void controller.historyMore();
                    }}
                  />}
                </>}
              </div>
            </section>
          </div>
        </>}
  </div>;
}

function ResubmitForm({ application, controller, busy, onCancel }: {
  application: Application;
  controller: ReviewController;
  busy: boolean;
  onCancel: () => void;
}) {
  const [name, setName] = useState(application.snapshot.name);
  const [department, setDepartment] = useState(application.snapshot.department || '');
  const [confirming, setConfirming] = useState(false);
  const error = profileError(name, department);

  return <form
    className="auth-form application-resubmit-form"
    aria-busy={busy}
    onSubmit={(event) => {
      event.preventDefault();
      if (!confirming) {
        setConfirming(true);
        return;
      }
      void controller.resubmit(name, department);
    }}
  >
    <h2>가입 재신청</h2>
    <p className="auth-help">이름과 부서만 수정할 수 있습니다. 이메일과 비밀번호는 유지됩니다. 재신청 후 세션이 종료되며 다시 로그인해야 합니다.</p>
    <Input
      label="이름"
      name="name"
      autoComplete="name"
      required
      maxLength={100}
      value={name}
      disabled={busy || confirming}
      onChange={(event) => setName(event.target.value)}
    />
    <Input
      label="부서 (선택)"
      name="department"
      autoComplete="organization"
      maxLength={100}
      value={department}
      disabled={busy || confirming}
      onChange={(event) => setDepartment(event.target.value)}
    />
    {error && <p
      role="alert"
      className="field-error"
    >{error}</p>}
    {confirming && <p role="status">위 이름과 부서로 다음 차수의 가입 신청을 제출하시겠습니까?</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || !!error}
      >{busy ? '재신청 중…' : confirming ? '재신청 확정' : '재신청 내용 확인'}</Button>
      {confirming && <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => setConfirming(false)}
      >수정으로 돌아가기</Button>}
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >재신청 취소</Button>
    </div>
  </form>;
}

export function SelfMembership() {
  const review = useReview();
  const { controller, session } = review;
  const [editing, setEditing] = useState(false);
  const applicationId = review.self?.current?.id;
  const applicationVersion = review.self?.current?.version;

  useEffect(() => {
    setEditing(false);
  }, [session.auth?.user?.id, applicationId, applicationVersion]);

  useEffect(() => {
    if (session.auth?.user && session.auth.access !== 'PASSWORD_CHANGE_ONLY' && !session.busy) void controller.loadSelf();
  }, [controller, session.auth, session.busy]);

  if (!session.auth?.user || session.auth.access === 'PASSWORD_CHANGE_ONLY') return null;

  return <section
    className="auth-card self-application"
    aria-label="본인 가입 신청"
  >
    <div className="self-application-heading">
      <div>
        <h2>내 가입 신청</h2>
        <p>현재 신청과 다음 단계를 확인하세요.</p>
      </div>
      <Icon
        name="review"
        size={22}
      />
    </div>
    <p
      role="status"
      aria-live="polite"
      className="auth-help"
    >{review.message || (review.busy ? '신청을 확인하고 있습니다…' : '신청 상태와 과거 차수는 본인 계정에서 확인합니다.')}</p>
    <Button
      className="button--secondary"
      disabled={review.busy}
      onClick={() => {
        void controller.loadSelf();
      }}
    >신청 상태 새로 확인</Button>
    {review.self && <>
      {review.self.current
        ? <ApplicationRecord application={review.self.current} />
        : <p className="auth-help">이 계정에는 가입 심사 이력이 없습니다.</p>}
      {review.self.canResubmit && review.self.current && !editing && <div
        className="application-next-action"
      >
        <div>
          <h3>신청 정보를 다시 확인해 주세요</h3>
          <p>반려 사유를 확인하고 이름·부서를 수정해 재신청할 수 있습니다.</p>
        </div>
        <Button
          disabled={review.busy}
          onClick={() => setEditing(true)}
        >정보 수정 후 재신청</Button>
      </div>}
      {review.self.canResubmit && review.self.current && editing && <ResubmitForm
        key={`${review.self.current.id}/${review.self.current.version}`}
        application={review.self.current}
        controller={controller}
        busy={review.busy}
        onCancel={() => setEditing(false)}
      />}
      {review.selfHistory && <History
        items={review.selfHistory.items}
        more={!!review.selfHistory.nextCursor}
        busy={review.busy}
        onMore={() => {
          void controller.historyMore(true);
        }}
      />}
    </>}
    <p
      className="auth-help"
    >승인·반려 후 기존 세션은 종료됩니다. 상태를 확인할 수 없으면 <Link
      to="/login"
    >다시 로그인</Link>하세요.</p>
  </section>;
}
