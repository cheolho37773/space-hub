import { useEffect, useId, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isSessionProblem, stamp } from '../admin-reservations/common.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';
import { AuthError } from '../auth/session.ts';
import {
  accountMode, codePattern, confirmLink, eventLabels, loadAccountSlack, normalizeCode, normalizeSlackUserId, removeLink,
  savePrefs, SlackError, slackMessage, slackUserIdPattern, startLink, type AccountSlack,
} from './slack.ts';

type Load = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; data: AccountSlack };

export function SlackAccountSection() {
  const session = useAuth();
  const csrf = session.auth?.csrfToken ?? '';
  const id = useId();
  const [view, setView] = useState<Load>({ state: 'loading' });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [code, setCode] = useState('');
  const [manual, setManual] = useState(false);
  const [userId, setUserId] = useState('');
  const [usedId, setUsedId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    setView({ state: 'loading' });
    loadAccountSlack(request.signal).then(
      data => { if (!request.signal.aborted) setView({ state: 'ready', data }); },
      async failure => {
        if (request.signal.aborted) return;
        setView({ state: 'error', message: slackMessage(failure) });
        if (isSessionProblem(failure)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [revision]);

  async function run(action: () => Promise<AccountSlack | null>, onError?: (failure: unknown) => void) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const data = await action();
      if (data) setView({ state: 'ready', data });
    } catch (failure) {
      setMessage(slackMessage(failure));
      onError?.(failure);
      if (isSessionProblem(failure)) await session.controller.refresh(true);
    } finally {
      setBusy(false);
    }
  }

  const start = (slackUserId: string | null) => run(async () => {
    const pending = await startLink(slackUserId, csrf);
    setUsedId(slackUserId);
    setUserId('');
    setCode('');
    setManual(false);
    return view.state === 'ready' ? { ...view.data, pending } : null;
  }, failure => {
    if (failure instanceof AuthError && failure.code === 'SLACK_USER_NOT_FOUND') setManual(true);
    if (failure instanceof AuthError && failure.code === 'SLACK_ALREADY_LINKED') setRevision(value => value + 1);
  });

  if (view.state === 'loading') return <section className="auth-card slack-account" aria-busy="true" aria-label="Slack 알림">
    <h2>Slack 알림</h2>
    <p role="status" className="auth-help">Slack 연결 상태를 확인하고 있습니다…</p>
  </section>;
  if (view.state === 'error') return <section className="auth-card slack-account" aria-label="Slack 알림">
    <h2>Slack 알림</h2>
    <div role="alert" className="my-reservations__error">
      <p>{view.message}</p>
      <Button onClick={() => setRevision(value => value + 1)}>다시 시도</Button>
    </div>
  </section>;

  const data = view.data;
  const mode = accountMode(data);
  const idValid = slackUserIdPattern.test(normalizeSlackUserId(userId));

  return <section className="auth-card slack-account" aria-labelledby={`${id}-title`} aria-busy={busy}>
    <div className="slack-card-heading">
      <h2 id={`${id}-title`}>Slack 알림</h2>
      <StatusBadge tone={mode === 'LINKED' ? 'success' : 'neutral'}>{mode === 'LINKED' ? '연결됨' : mode === 'CODE' ? '코드 확인 중' : '연결 안 됨'}</StatusBadge>
    </div>

    {mode === 'PENDING_APPROVAL' && <p>승인 후 연결할 수 있습니다.</p>}

    {mode === 'UNAVAILABLE' && <Feedback
      title="지금은 Slack을 연결할 수 없습니다"
      description="Slack 연동이 설정되지 않았거나 일시적으로 사용할 수 없는 상태입니다. 운영자에게 문의해 주세요."
    />}

    {mode === 'IDLE' && <>
      <p>회사 Slack 계정을 연결하면 예약 알림을 Slack 개인 메시지(DM)로 받을 수 있습니다.</p>
      <p className="auth-help">연결 버튼을 누르면 서비스 이메일로 회사 Slack 계정을 찾습니다.</p>
      {manual
        ? <form
          className="slack-manual"
          aria-label="Slack 회원 ID 직접 입력"
          onSubmit={event => { event.preventDefault(); if (idValid) void start(normalizeSlackUserId(userId)); }}
        >
          {message && <p role="alert" className="field-error">{message}</p>}
          <div className="field">
            <label htmlFor={`${id}-user`}>Slack 회원 ID</label>
            <input
              id={`${id}-user`}
              value={userId}
              maxLength={32}
              autoComplete="off"
              spellCheck={false}
              placeholder="U0123ABCD"
              disabled={busy}
              aria-invalid={userId !== '' && !idValid ? true : undefined}
              onChange={event => setUserId(event.target.value)}
            />
          </div>
          <details>
            <summary>회원 ID 찾는 방법</summary>
            <ol className="auth-help">
              <li>Slack에서 내 프로필을 엽니다.</li>
              <li>점 세 개(더보기) 메뉴에서 &quot;회원 ID 복사&quot;를 선택합니다.</li>
              <li>U 또는 W로 시작하는 ID를 위 입력란에 붙여넣습니다.</li>
            </ol>
          </details>
          <div className="review-actions">
            <Button type="submit" disabled={busy || !idValid}>{busy ? '요청 중…' : '이 ID로 연결 시작'}</Button>
            <Button className="button--secondary" disabled={busy} onClick={() => { setManual(false); setMessage(''); }}>취소</Button>
          </div>
        </form>
        : <>
          {message && <p role="alert" className="field-error">{message}</p>}
          <div className="review-actions">
            <Button disabled={busy} onClick={() => { void start(null); }}>{busy ? '요청 중…' : 'Slack 계정 연결'}</Button>
          </div>
        </>}
    </>}

    {mode === 'CODE' && data.pending && <form
      className="slack-code"
      aria-label="Slack 연결 코드 확인"
      onSubmit={event => {
        event.preventDefault();
        if (codePattern.test(code)) void run(() => confirmLink(code, csrf), failure => {
          setCode('');
          if (failure instanceof SlackError && failure.code === 'SLACK_LINK_CODE_INVALID' && typeof failure.details.remainingAttempts === 'number') {
            const remaining = failure.details.remainingAttempts;
            setView(current => current.state === 'ready'
              ? { state: 'ready', data: { ...current.data, pending: remaining > 0 && current.data.pending ? { ...current.data.pending, remainingAttempts: remaining } : null } }
              : current);
          }
          if (failure instanceof AuthError && ['SLACK_LINK_NOT_PENDING', 'SLACK_LINK_CODE_EXPIRED'].includes(failure.code)) setRevision(value => value + 1);
        });
      }}
    >
      <p>Slack DM으로 받은 6자리 코드를 입력해 주세요.</p>
      <div className="field">
        <label htmlFor={`${id}-code`}>확인 코드</label>
        <input
          id={`${id}-code`}
          value={code}
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="000000"
          disabled={busy}
          onChange={event => setCode(normalizeCode(event.target.value))}
        />
      </div>
      <details>
        <summary>Slack 회원 ID로 받기</summary>
        <div className="field">
          <label htmlFor={`${id}-resend`}>Slack 회원 ID (선택)</label>
          <input
            id={`${id}-resend`}
            value={userId}
            maxLength={32}
            autoComplete="off"
            spellCheck={false}
            placeholder={usedId ?? 'U0123ABCD'}
            disabled={busy}
            aria-invalid={userId !== '' && !idValid ? true : undefined}
            onChange={event => setUserId(event.target.value)}
          />
        </div>
        <p className="auth-help">{usedId ? '입력하지 않으면 처음 입력한 Slack 회원 ID로 다시 보냅니다.' : '입력하지 않으면 서비스 이메일로 Slack 계정을 찾습니다.'} 회원 ID는 Slack 프로필의 더보기 메뉴에서 복사할 수 있습니다.</p>
      </details>
      <p className="auth-help">코드는 {stamp(data.pending.expiresAt)}까지 유효합니다. 남은 시도 {data.pending.remainingAttempts}회.</p>
      {message && <p role="alert" className="field-error">{message}</p>}
      <div className="review-actions">
        <Button type="submit" disabled={busy || !codePattern.test(code)}>{busy ? '확인 중…' : '코드 확인'}</Button>
        <Button
          className="button--secondary"
          disabled={busy || (userId !== '' && !idValid)}
          onClick={() => { void start(idValid ? normalizeSlackUserId(userId) : usedId); }}
        >코드 다시 받기</Button>
        <Button className="button--secondary" disabled={busy} onClick={() => { setCode(''); void run(() => removeLink(csrf)); }}>연결 취소</Button>
      </div>
    </form>}

    {mode === 'LINKED' && data.link && <>
      <dl className="application-fields">
        <div><dt>연결된 Slack 계정</dt><dd>···{data.link.slackUserIdSuffix}</dd></div>
        <div><dt>연결 시각</dt><dd>{stamp(data.link.linkedAt)}</dd></div>
      </dl>
      {!data.available && <p className="auth-help">현재 Slack 연동을 사용할 수 없어 알림이 전달되지 않을 수 있습니다.</p>}
      <label className="slack-check slack-toggle">
        <input
          type="checkbox"
          checked={data.dmEnabled}
          disabled={busy}
          onChange={event => { void run(() => savePrefs(event.target.checked, csrf)); }}
        />
        <span>Slack DM으로 알림 받기</span>
      </label>
      <p className="auth-help">
        {data.mandatoryEvents.length > 0
          ? `운영자 취소·점검 영향 알림은 끌 수 없습니다. (${data.mandatoryEvents.map(event => eventLabels[event]).join(', ')})`
          : '필수 알림은 끌 수 없습니다.'}
      </p>
      {message && <p role="alert" className="field-error">{message}</p>}
      <div className="review-actions">
        {confirmRemove
          ? <>
            <span>Slack 연결을 해제할까요?</span>
            <Button className="button--danger" disabled={busy} onClick={() => { setConfirmRemove(false); void run(() => removeLink(csrf)); }}>해제</Button>
            <Button className="button--secondary" onClick={() => setConfirmRemove(false)}>취소</Button>
          </>
          : <Button className="button--secondary" disabled={busy} onClick={() => setConfirmRemove(true)}>연결 해제</Button>}
      </div>
    </>}
  </section>;
}
