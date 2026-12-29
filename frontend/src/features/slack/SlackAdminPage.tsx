import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isSessionProblem, stamp } from '../admin-reservations/common.ts';
import { isFresh } from '../membership/review.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';
import {
  buildBody, channelIdPattern, checkConnection, disconnectSlack, eventLabels, fieldLabels, findLock, isDirty, isVersionConflict,
  loadConnection, loadDeliverySummary, failureHelp, type DeliverySummary, loadSettings, lookupChannel, lookupProblem, lockReasonLabels, notificationEvents, reconnectSlack, ruleFields,
  saveSettings, sendTest, slackMessage, statusLabels, testTargetReady, toDraft, toggleRule, unconfirmedExternal, externalChannels,
  markExternal, SlackError, type Channel, type NotificationSettings, type SettingsDraft, type SlackConnection, type TestTarget,
} from './slack.ts';

type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ready'; value: T };

function ConnectionCard({ csrf, writable, onConnected }: { csrf: string; writable: boolean; onConnected: (connected: boolean) => void }) {
  const session = useAuth();
  const [view, setView] = useState<Load<SlackConnection>>({ state: 'loading' });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (view.state === 'ready') onConnected(view.value.status === 'CONNECTED' && !view.value.disconnected);
  }, [view]);

  useEffect(() => {
    const request = new AbortController();
    setView({ state: 'loading' });
    loadConnection(request.signal).then(
      value => { if (!request.signal.aborted) setView({ state: 'ready', value }); },
      async failure => {
        if (request.signal.aborted) return;
        setView({ state: 'error', message: slackMessage(failure) });
        if (isSessionProblem(failure)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [revision]);

  async function run(action: (token: string) => Promise<SlackConnection>) {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      setView({ state: 'ready', value: await action(csrf) });
    } catch (failure) {
      setMessage(slackMessage(failure));
      if (isSessionProblem(failure)) await session.controller.refresh(true);
    } finally {
      setBusy(false);
    }
  }

  if (view.state === 'loading') return <section className="panel slack-card" aria-busy="true">
    <h2>연결 상태</h2>
    <p role="status">Slack 연결 상태를 확인하고 있습니다…</p>
  </section>;
  if (view.state === 'error') return <section className="panel slack-card">
    <h2>연결 상태</h2>
    <div role="alert" className="my-reservations__error">
      <p>{view.message}</p>
      <Button onClick={() => setRevision(value => value + 1)}>다시 시도</Button>
    </div>
  </section>;

  const info = view.value;
  const meta = statusLabels[info.status];
  return <section className="panel slack-card" aria-labelledby="slack-connection-title" aria-busy={busy}>
    <div className="slack-card-heading">
      <h2 id="slack-connection-title">연결 상태</h2>
      <StatusBadge tone={info.disconnected ? 'warning' : meta.tone}>{info.disconnected ? '해제됨' : meta.label}</StatusBadge>
      {info.envLabel && info.envLabel !== 'PROD' && <span className="slack-env" aria-label={`환경 ${info.envLabel}`}>{info.envLabel}</span>}
    </div>
    <p className="auth-help">{info.disconnected ? '운영자가 연동을 해제했습니다. 재연결하면 알림 발송을 다시 시작합니다.' : meta.help}</p>
    <dl className="application-fields">
      <div><dt>워크스페이스</dt><dd>{info.teamName ?? '확인 전'}</dd></div>
      <div><dt>마지막 확인</dt><dd>{info.checkedAt ? stamp(info.checkedAt) : '확인 기록 없음'}</dd></div>
      {info.status === 'SCOPE_MISSING' && <div><dt>부족한 권한</dt><dd>{info.missingScopes.length ? info.missingScopes.join(', ') : '확인된 항목 없음'}</dd></div>}
    </dl>
    {message && <p role="alert" className="field-error">{message}</p>}
    <div className="review-actions">
      {!info.disconnected && <Button
        className="button--secondary"
        disabled={busy || !writable}
        onClick={() => { void run(checkConnection); }}
      >{busy ? '확인 중…' : '다시 확인'}</Button>}
      {info.disconnected
        ? <Button disabled={busy || !writable} onClick={() => { void run(reconnectSlack); }}>재연결</Button>
        : info.enabled && <Button className="button--danger" disabled={busy || !writable} onClick={() => { void run(disconnectSlack); }}>연결 해제</Button>}
    </div>
  </section>;
}

function DeliveryCard() {
  const session = useAuth();
  const [view, setView] = useState<Load<DeliverySummary>>({ state: 'loading' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const request = new AbortController();
    setView(previous => previous.state === 'ready' ? previous : { state: 'loading' });
    loadDeliverySummary(request.signal).then(
      value => { if (!request.signal.aborted) setView({ state: 'ready', value }); },
      async failure => {
        if (request.signal.aborted) return;
        setView({ state: 'error', message: slackMessage(failure) });
        if (isSessionProblem(failure)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [revision]);

  const refresh = () => setRevision(value => value + 1);
  const loading = view.state === 'loading';
  return <section className="panel slack-card" aria-labelledby="slack-delivery-title" aria-busy={loading}>
    <div className="slack-card-heading">
      <h2 id="slack-delivery-title">발송 상태</h2>
      <Button className="button--secondary" disabled={loading} onClick={refresh}>{loading ? '확인 중…' : '새로 확인'}</Button>
    </div>
    <p className="auth-help">최근 24시간 동안 만들어진 알림의 처리 결과입니다. 자동으로 갱신되지 않으니 필요하면 새로 확인해 주세요.</p>
    {view.state === 'loading' && <p role="status">발송 상태를 불러오고 있습니다…</p>}
    {view.state === 'error' && <p role="alert" className="field-error">{view.message}</p>}
    {view.state === 'ready' && <DeliveryBody summary={view.value} />}
  </section>;
}

function DeliveryBody({ summary }: { summary: DeliverySummary }) {
  const total = summary.sent + summary.waiting + summary.failed + summary.skipped;
  if (total === 0) return <p className="auth-help">최근 24시간 동안 만들어진 알림이 없습니다.</p>;
  return <>
    <dl className="application-fields">
      <div><dt>발송</dt><dd>{summary.sent}건</dd></div>
      <div><dt>대기</dt><dd>{summary.waiting}건</dd></div>
      <div><dt>실패</dt><dd>{summary.failed}건</dd></div>
      <div><dt>건너뜀</dt><dd>{summary.skipped}건</dd></div>
      <div><dt>마지막 발송</dt><dd>{summary.lastSentAt ? stamp(summary.lastSentAt) : '최근 24시간 발송 없음'}</dd></div>
    </dl>
    {summary.failures.length > 0 && <div role="note">
      <h3>실패 이유와 조치</h3>
      <ul>
        {summary.failures.map(item => <li key={item.reason}>
          <strong>{failureHelp[item.reason].label} {item.count}건</strong>
          <p className="auth-help">{failureHelp[item.reason].action}</p>
        </li>)}
      </ul>
    </div>}
    {summary.skipped > 0 && <p className="auth-help">건너뜀은 오류가 아닐 수 있습니다. Slack을 연결하지 않았거나 개인 DM을 끈 회원, 받을 채널이 없는 알림은 보내지 않고 건너뜁니다.</p>}
  </>;
}

function ChannelPicker({ label, help, value, disabled, csrf, confirmed, problem, onChange, onConfirm, clearLabel = '지정 해제' }: {
  label: string;
  help: string;
  value: Channel | null;
  disabled: boolean;
  csrf: string;
  confirmed: boolean;
  problem?: string;
  onChange: (channel: Channel | null) => void;
  onConfirm: (id: string, confirmed: boolean) => void;
  clearLabel?: string;
}) {
  const session = useAuth();
  const id = useId();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const trimmed = text.trim().toUpperCase();
  const invalid = trimmed !== '' && !channelIdPattern.test(trimmed);

  async function check() {
    if (busy || !channelIdPattern.test(trimmed)) return;
    setBusy(true);
    setError('');
    try {
      const result = await lookupChannel(trimmed, csrf);
      const problem = lookupProblem(result);
      if (problem) {
        setError(problem);
      } else {
        onChange({ id: result.id, name: result.name, extShared: result.extShared });
        setText('');
      }
    } catch (failure) {
      setError(slackMessage(failure));
      if (isSessionProblem(failure)) await session.controller.refresh(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="slack-channel" role="group" aria-labelledby={`${id}-label`}>
    <p id={`${id}-label`} className="slack-channel-label">{label}</p>
    <p className="auth-help">{help}</p>
    <p className="slack-channel-current">
      {value ? <><strong>#{value.name}</strong> <span className="slack-id">{value.id}</span></> : '지정되지 않음'}
    </p>
    {problem && <p role="alert" className="field-error">{problem}</p>}
    {value?.extShared && <div className="slack-external" role="note">
      <p><strong>외부 공유 채널</strong> 다른 조직 사람이 볼 수 있는 채널입니다. 예약 제목·회원 이름 등이 외부에 보일 수 있습니다.</p>
      <label className="slack-check">
        <input
          type="checkbox"
          checked={confirmed}
          disabled={disabled}
          onChange={event => onConfirm(value.id, event.target.checked)}
        />
        <span>외부에 공개될 수 있음을 확인했습니다.</span>
      </label>
    </div>}
    <div className="slack-channel-input">
      <label className="field">
        <span>채널 ID</span>
        <input
          value={text}
          maxLength={32}
          autoComplete="off"
          spellCheck={false}
          placeholder="C0123ABCD"
          disabled={disabled || busy}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? `${id}-error` : undefined}
          onChange={event => { setText(event.target.value); setError(''); }}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void check(); } }}
        />
      </label>
      <Button className="button--secondary" disabled={disabled || busy || !channelIdPattern.test(trimmed)} onClick={() => { void check(); }}>
        {busy ? '확인 중…' : '확인'}
      </Button>
      {value && <Button className="button--secondary" disabled={disabled || busy} onClick={() => onChange(null)}>{clearLabel}</Button>}
    </div>
    {invalid && <p id={`${id}-error`} className="field-error">채널 ID는 C 또는 G로 시작하는 영문 대문자·숫자입니다.</p>}
    {error && <p role="alert" className="field-error">{error}</p>}
  </div>;
}

function TestDialog({ settings, csrf, onClose }: { settings: NotificationSettings; csrf: string; onClose: () => void }) {
  const session = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [target, setTarget] = useState<TestTarget>('DEFAULT_PUBLIC');
  const [buildingId, setBuildingId] = useState(settings.buildingChannels[0]?.buildingId ?? '');
  const [step, setStep] = useState<'choose' | 'confirm'>('choose');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [sentAt, setSentAt] = useState('');
  const ready = testTargetReady(settings, target, buildingId);

  useEffect(() => {
    const previous = document.activeElement;
    const node = dialog.current;
    node?.showModal();
    return () => {
      node?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);

  async function send() {
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const result = await sendTest(target, target === 'BUILDING' ? buildingId : null, csrf);
      setSentAt(result.sentAt);
    } catch (failure) {
      setMessage(slackMessage(failure));
      setStep('choose');
      if (isSessionProblem(failure)) await session.controller.refresh(true);
    } finally {
      setBusy(false);
    }
  }

  const targetName = target === 'DEFAULT_PUBLIC' ? '기본 공용 채널' : target === 'ADMIN' ? '운영자 채널'
    : `${settings.buildingChannels.find(item => item.buildingId === buildingId)?.buildingName ?? ''} 건물 채널`;

  return <dialog
    ref={dialog}
    className="deletion-dialog slack-dialog"
    aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
  >
    <h2 id={`${id}-title`}>테스트 메시지 발송</h2>
    {sentAt
      ? <>
        <p role="status">테스트 메시지를 보냈습니다. ({stamp(sentAt)})</p>
        <div className="review-actions"><Button onClick={onClose}>닫기</Button></div>
      </>
      : step === 'choose'
        ? <>
          <p>고정 문구의 테스트 메시지를 한 번 보냅니다. 보낼 대상을 고르세요.</p>
          <fieldset className="slack-target">
            <legend>발송 대상</legend>
            {([['DEFAULT_PUBLIC', '기본 공용 채널'], ['ADMIN', '운영자 채널'], ['BUILDING', '건물별 채널']] as [TestTarget, string][]).map(([value, text]) => <label key={value} className="slack-check">
              <input type="radio" name={`${id}-target`} checked={target === value} onChange={() => { setTarget(value); setMessage(''); }} />
              <span>{text}</span>
            </label>)}
          </fieldset>
          {target === 'BUILDING' && <label className="field">
            <span>건물</span>
            <select value={buildingId} onChange={event => setBuildingId(event.target.value)}>
              {settings.buildingChannels.map(item => <option key={item.buildingId} value={item.buildingId}>
                {item.buildingName}{item.channel ? '' : ' (기본 채널 사용)'}
              </option>)}
            </select>
          </label>}
          {!ready && <p className="auth-help">저장된 채널이 없는 대상입니다. 채널을 저장한 뒤 발송할 수 있습니다.</p>}
          {message && <p role="alert" className="field-error">{message}</p>}
          <div className="review-actions">
            <Button className="button--secondary" onClick={onClose}>취소</Button>
            <Button disabled={!ready || (target === 'BUILDING' && !buildingId)} onClick={() => setStep('confirm')}>다음</Button>
          </div>
        </>
        : <>
          <p>{targetName}로 테스트 메시지를 보냅니다. 실제 Slack 채널에 메시지가 올라갑니다. 계속할까요?</p>
          <div className="review-actions">
            <Button className="button--secondary" disabled={busy} onClick={() => setStep('choose')}>뒤로</Button>
            <Button disabled={busy} onClick={() => { void send(); }}>{busy ? '발송 중…' : '발송'}</Button>
          </div>
        </>}
  </dialog>;
}

function Settings({ csrf, writable, connected }: { csrf: string; writable: boolean; connected: boolean }) {
  const session = useAuth();
  const [view, setView] = useState<Load<NotificationSettings>>({ state: 'loading' });
  const [draft, setDraft] = useState<SettingsDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [conflict, setConflict] = useState(false);
  const [done, setDone] = useState('');
  const [testing, setTesting] = useState(false);
  const [invalid, setInvalid] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);

  const reload = useCallback(() => setRevision(value => value + 1), []);

  useEffect(() => {
    const request = new AbortController();
    setView({ state: 'loading' });
    loadSettings(request.signal).then(
      value => {
        if (request.signal.aborted) return;
        setView({ state: 'ready', value });
        setDraft(toDraft(value));
        setConflict(false);
      },
      async failure => {
        if (request.signal.aborted) return;
        setView({ state: 'error', message: slackMessage(failure) });
        if (isSessionProblem(failure)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [revision]);

  if (view.state === 'loading') return <section className="panel slack-card" aria-busy="true">
    <h2>알림 설정</h2>
    <p role="status">알림 설정을 불러오고 있습니다…</p>
  </section>;
  if (view.state === 'error') return <section className="panel slack-card">
    <h2>알림 설정</h2>
    <div role="alert" className="my-reservations__error">
      <p>{view.message}</p>
      <Button onClick={reload}>다시 시도</Button>
    </div>
  </section>;
  if (!draft) return null;

  const settings = view.value;
  const dirty = isDirty(settings, draft);
  const pendingExternal = unconfirmedExternal(draft);
  const disabled = !writable || saving;
  const canSave = dirty && pendingExternal.length === 0 && !disabled && !conflict;
  const update = (patch: Partial<SettingsDraft>) => { setDraft({ ...draft, ...patch }); setDone(''); setMessage(''); setInvalid({}); };
  const confirm = (id: string, on: boolean) => update({
    confirmedExternal: on ? [...new Set([...draft.confirmedExternal, id])] : draft.confirmedExternal.filter(value => value !== id),
  });

  async function save() {
    if (!canSave || !draft) return;
    setSaving(true);
    setMessage('');
    setDone('');
    try {
      const saved = await saveSettings(buildBody(settings, draft), csrf);
      setView({ state: 'ready', value: saved });
      setDraft(toDraft(saved));
      setDone('알림 설정을 저장했습니다.');
    } catch (failure) {
      setMessage(slackMessage(failure));
      const flagged = failure instanceof SlackError && typeof failure.details.channelId === 'string' ? failure.details.channelId : null;
      if (flagged && failure instanceof SlackError && failure.code === 'SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED') {
        setDraft(markExternal(draft, flagged));
      }
      if (flagged && failure instanceof SlackError && failure.code === 'SLACK_CHANNEL_INVALID') {
        setInvalid({ [flagged]: slackMessage(failure) });
      }
      if (isVersionConflict(failure)) {
        setConflict(true);
      }
      if (isSessionProblem(failure)) await session.controller.refresh(true);
    } finally {
      setSaving(false);
    }
  }

  const external = externalChannels(draft);
  const hasChannels = settings.defaultPublicChannel !== null || settings.adminChannel !== null
    || settings.buildingChannels.some(item => item.channel);

  return <>
    <section className="panel slack-card" aria-labelledby="slack-channels-title" aria-busy={saving}>
      <h2 id="slack-channels-title">채널</h2>
      {!connected && <p className="auth-help">Slack이 연결된 상태에서만 채널을 지정할 수 있습니다. 채널 해제와 규칙 변경은 연결 없이도 저장할 수 있습니다.</p>}
      <ChannelPicker
        label="기본 공용 채널"
        help="공용 알림을 보내는 채널입니다. 건물별 채널이 없는 건물은 이 채널을 씁니다."
        value={draft.defaultPublicChannel}
        disabled={disabled}
        csrf={csrf}
        confirmed={!!draft.defaultPublicChannel && draft.confirmedExternal.includes(draft.defaultPublicChannel.id)}
        problem={draft.defaultPublicChannel ? invalid[draft.defaultPublicChannel.id] : undefined}
        onChange={channel => update({ defaultPublicChannel: channel })}
        onConfirm={confirm}
      />
      <ChannelPicker
        label="운영자 채널"
        help="운영자용 알림을 보내는 채널입니다."
        value={draft.adminChannel}
        disabled={disabled}
        csrf={csrf}
        confirmed={!!draft.adminChannel && draft.confirmedExternal.includes(draft.adminChannel.id)}
        problem={draft.adminChannel ? invalid[draft.adminChannel.id] : undefined}
        onChange={channel => update({ adminChannel: channel })}
        onConfirm={confirm}
      />
      <h3>건물별 공용 채널</h3>
      {settings.buildingChannels.length === 0
        ? <p className="auth-help">사용 중인 건물이 없습니다.</p>
        : settings.buildingChannels.map(item => {
          const current = draft.buildingChannels[item.buildingId] ?? null;
          return <ChannelPicker
            key={item.buildingId}
            label={item.buildingName}
            help={current ? '이 건물의 공용 알림은 아래 채널로 보냅니다.' : '지정하지 않으면 기본 채널을 사용합니다.'}
            value={current}
            disabled={disabled}
            csrf={csrf}
            confirmed={!!current && draft.confirmedExternal.includes(current.id)}
            problem={current ? invalid[current.id] : undefined}
            onChange={channel => update({ buildingChannels: { ...draft.buildingChannels, [item.buildingId]: channel } })}
            onConfirm={confirm}
            clearLabel="기본 채널 사용"
          />;
        })}
      {external.length > 0 && pendingExternal.length > 0 && <p role="alert" className="field-error">
        외부 공유 채널 {pendingExternal.length}개의 확인 체크를 선택해야 저장할 수 있습니다.
      </p>}
    </section>

    <section className="panel slack-card" aria-labelledby="slack-rules-title" aria-busy={saving}>
      <h2 id="slack-rules-title">알림 규칙</h2>
      <p className="auth-help">이벤트마다 받을 곳을 고릅니다. 잠긴 칸은 바꿀 수 없습니다.</p>
      <div className="slack-table-wrap">
        <table className="slack-rules">
          <caption className="slack-caption">이벤트별 알림 대상</caption>
          <thead>
            <tr>
              <th scope="col">이벤트</th>
              {ruleFields.map(field => <th key={field} scope="col">{fieldLabels[field]}</th>)}
            </tr>
          </thead>
          <tbody>
            {notificationEvents.map(event => {
              const rule = draft.rules.find(item => item.event === event)!;
              return <tr key={event}>
                <th scope="row">{eventLabels[event]}</th>
                {ruleFields.map(field => {
                  const lock = findLock(settings.locks, event, field);
                  const hint = lock ? `${lockReasonLabels[lock.reason]}` : '';
                  const hintId = `slack-${event}-${field}`;
                  return <td key={field} data-label={fieldLabels[field]}>
                    <label className="slack-check">
                      <input
                        type="checkbox"
                        checked={rule[field]}
                        disabled={disabled || !!lock}
                        aria-label={`${eventLabels[event]} ${fieldLabels[field]}`}
                        aria-describedby={lock ? hintId : undefined}
                        onChange={() => update({ rules: toggleRule(draft.rules, settings.locks, event, field) })}
                      />
                      {lock && <span className="slack-lock">잠금</span>}
                    </label>
                    {lock && <p id={hintId} className="slack-lock-reason">{hint}</p>}
                  </td>;
                })}
              </tr>;
            })}
          </tbody>
        </table>
      </div>
    </section>

    <section className="panel slack-card" aria-label="저장과 테스트 발송">
      {conflict && <Feedback
        tone="warning"
        title="다른 운영자가 설정을 먼저 바꿨습니다"
        description="입력한 내용은 화면에 그대로 남아 있습니다. 최신 설정을 다시 불러오면 입력이 최신 값으로 바뀌므로, 필요한 부분을 확인한 뒤 다시 입력해 주세요."
      >
        <Button onClick={reload}>최신 설정 다시 불러오기</Button>
      </Feedback>}
      {message && !conflict && <p role="alert" className="field-error">{message}</p>}
      {done && <p role="status">{done}</p>}
      <div className="review-actions">
        <Button disabled={!canSave} onClick={() => { void save(); }}>{saving ? '저장 중…' : '설정 저장'}</Button>
        <Button
          className="button--secondary"
          disabled={saving || !writable || !connected || dirty || !hasChannels}
          onClick={() => setTesting(true)}
        >테스트 발송</Button>
      </div>
      {dirty && <p className="auth-help">저장하지 않은 변경이 있습니다. 테스트 발송은 저장된 설정을 기준으로 하므로 먼저 저장해 주세요.</p>}
      {!dirty && !hasChannels && <p className="auth-help">테스트 발송은 채널을 하나 이상 저장한 뒤 사용할 수 있습니다.</p>}
      {!connected && <p className="auth-help">Slack이 연결된 상태에서만 테스트 발송을 할 수 있습니다.</p>}
    </section>
    {testing && <TestDialog settings={settings} csrf={csrf} onClose={() => setTesting(false)} />}
  </>;
}

export function SlackAdminPage(): ReactNode {
  const session = useAuth();
  const auth = session.auth;
  const [connected, setConnected] = useState(false);
  const fresh = isFresh(auth);
  const csrf = auth?.csrfToken ?? '';

  return <div className="page admin-page slack-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">OPERATIONS</p>
        <h1>Slack 알림 설정</h1>
        <p>Slack 연결 상태, 알림을 받을 채널, 이벤트별 알림 규칙을 관리합니다.</p>
      </div>
    </div>
    {!fresh && <Feedback
      tone="warning"
      title="변경하려면 추가 인증이 필요합니다"
      description="조회는 계속할 수 있습니다. 계정 보안에서 다시 인증한 뒤 이 화면으로 돌아와 주세요. 입력한 내용은 유지됩니다."
    >
      <LinkButton to="/security/mfa">계정 보안으로 이동</LinkButton>
    </Feedback>}
    <ConnectionCard csrf={csrf} writable={fresh} onConnected={setConnected} />
    <DeliveryCard />
    <Settings csrf={csrf} writable={fresh} connected={connected} />
  </div>;
}
