import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isFresh } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { OperatingController, operatingDraftError } from './operating.ts';
import type { Availability, OperatingDraft, OperatingPolicy, OperatingTarget, OperatingWindow } from './operating.ts';

const weekdays = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'];
const reasons = {
  CLOSED: '휴무',
  OUTSIDE_HOURS: '운영 시간 없음',
  NOT_OPERATING: '운영 중지',
};

export function WeeklyHours({ windows, label }: { windows: OperatingWindow[]; label: string }) {
  return <dl className="operating-week" aria-label={label}>
    {weekdays.map((name, weekday) => {
      const daily = windows.filter((item) => item.weekday === weekday);
      return <div key={name}>
        <dt>{name}</dt>
        <dd>{daily.length ? daily.map((item) => `${item.start}~${item.end}`).join(' · ') : '휴무'}</dd>
      </div>;
    })}
  </dl>;
}

export function OperatingSummary({ policy, availability }: {
  policy: OperatingPolicy;
  availability: Availability | null;
}) {
  return <>
    <p>{policy.scope === 'SPACE'
      ? policy.mode === 'INHERIT' ? '건물 설정 상속' : '공간별 운영 시간 설정'
      : '건물 운영 시간'} · 한국 표준시 (Asia/Seoul)</p>
    {policy.scope === 'SPACE' && <p className="auth-help">
      공간의 실제 운영 시간은 건물과 공간의 운영 시간이 겹치는 구간으로 제한됩니다. 건물 휴무를 공간 설정으로 열 수 없습니다.
    </p>}
    <WeeklyHours
      label={policy.scope === 'SPACE' && policy.mode === 'INHERIT' ? '상속된 건물 주간 운영 시간' : '주간 운영 시간'}
      windows={policy.mode === 'INHERIT' ? policy.buildingPolicy.windows : policy.windows}
    />
    {policy.scope === 'SPACE' && policy.mode === 'WEEKLY' && <details>
      <summary>건물 운영 시간 제한 확인</summary>
      <WeeklyHours label="건물 주간 운영 시간 제한" windows={policy.buildingPolicy.windows} />
    </details>}
    {availability && <div className="operating-result" aria-live="polite">
      <h5>날짜별 실제 적용 결과</h5>
      {availability.days.map((day) => <p key={day.date}>
        <strong>{day.date}</strong> · {day.reason ? reasons[day.reason]
          : day.intervals.map((item) => `${item.start}~${item.end}`).join(' · ')}
      </p>)}
    </div>}
    <p className="auth-help">운영 시간과 휴무만 적용한 결과입니다. 예약·점검과의 충돌은 확인하지 않습니다. 공휴일은 자동 반영되지 않습니다.</p>
  </>;
}

export function OperatingEditor({ draft, scope, disabled, onChange }: {
  draft: OperatingDraft;
  scope: OperatingTarget['scope'];
  disabled: boolean;
  onChange: (draft: OperatingDraft) => void;
}) {
  const id = useId();
  const error = operatingDraftError(draft, scope);

  function replaceDay(weekday: number, windows: OperatingWindow[]) {
    onChange({ ...draft, windows: [
      ...draft.windows.filter((item) => item.weekday !== weekday), ...windows,
    ].sort((a, b) => a.weekday - b.weekday) });
  }

  return <fieldset className="operating-editor" disabled={disabled} aria-describedby={`${id}-help`}>
    <legend>주간 운영 시간 입력</legend>
    <p id={`${id}-help`} className="auth-help">
      요일마다 휴무·24시간 또는 최대 4개 시간 구간을 선택하세요. 종료에만 24:00을 사용할 수 있습니다. 자정을 넘으면 다음 요일로 나누어 입력하세요.
    </p>
    {scope === 'SPACE' && <label className="field">
      <span>공간 운영 시간 방식</span>
      <select value={draft.mode} onChange={(event) => onChange({
        mode: event.target.value as OperatingDraft['mode'], windows: [],
      })}>
        <option value="INHERIT">건물 설정 상속</option>
        <option value="WEEKLY">공간별 설정</option>
      </select>
    </label>}
    {draft.mode === 'WEEKLY' && weekdays.map((name, weekday) => {
      const daily = draft.windows.filter((item) => item.weekday === weekday);
      return <fieldset key={name} className="operating-day">
        <legend>{name}</legend>
        <div className="review-actions">
          <Button className="button--secondary" onClick={() => replaceDay(weekday, [])}>휴무</Button>
          <Button className="button--secondary" onClick={() => replaceDay(weekday, [{ weekday, start: '00:00', end: '24:00' }])}>24시간</Button>
          <Button className="button--secondary" disabled={daily.length >= 4} onClick={() => replaceDay(weekday, [
            ...daily, { weekday, start: '', end: '' },
          ])}>시간 구간 추가</Button>
        </div>
        {!daily.length && <p>휴무</p>}
        {daily.map((window, index) => <div className="operating-interval" key={index}>
          <Input
            label={`${name} ${index + 1}구간 시작`}
            value={window.start}
            placeholder="09:00"
            inputMode="text"
            required
            pattern="(?:[01][0-9]|2[0-3]):[0-5][0-9]"
            onChange={(event) => replaceDay(weekday, daily.map((item, position) => position === index
              ? { ...item, start: event.target.value } : item))}
          />
          <Input
            label={`${name} ${index + 1}구간 종료`}
            value={window.end}
            placeholder="24:00"
            inputMode="text"
            required
            pattern="(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)"
            onChange={(event) => replaceDay(weekday, daily.map((item, position) => position === index
              ? { ...item, end: event.target.value } : item))}
          />
          <Button className="button--secondary" aria-label={`${name} ${index + 1}구간 삭제`}
            onClick={() => replaceDay(weekday, daily.filter((_, position) => position !== index))}>구간 삭제</Button>
        </div>)}
      </fieldset>;
    })}
    {error && <p role="alert" className="field-error">{error}</p>}
  </fieldset>;
}

export function OperatingHours({ target, admin = false, onChanged }: {
  target: OperatingTarget;
  admin?: boolean;
  onChanged?: () => void;
}) {
  const session = useAuth();
  const id = useId();
  const changed = useRef(onChanged);
  changed.current = onChanged;
  const controller = useMemo(() => new OperatingController(
    session.controller, target, admin, () => changed.current?.()
  ), [session.controller, session.auth, target.scope, target.targetId, target.buildingId, target.floorId, admin]);
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [date, setDate] = useState(view.date);
  const [clock, setClock] = useState(Date.now());
  const fresh = isFresh(session.auth) && (!session.auth?.mfa.freshUntil || Date.parse(session.auth.mfa.freshUntil) > clock);
  const disabled = view.busy || !session.ready || session.busy || session.logoutUncertain;
  const writeDisabled = disabled || !fresh || view.blocked;

  useEffect(() => {
    if (session.ready && !session.busy && !session.logoutUncertain) {
      void controller.load();
    }
  }, [controller, session.ready, session.busy, session.logoutUncertain]);

  useEffect(() => () => controller.dispose(), [controller]);

  useEffect(() => {
    setDate(controller.getSnapshot().date);
  }, [controller]);

  useEffect(() => {
    const expires = session.auth?.mfa.freshUntil;
    if (!expires) {
      return;
    }
    const timer = window.setTimeout(() => setClock(Date.now()),
      Math.max(0, Math.min(Date.parse(expires) - Date.now() + 10, 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [session.auth?.mfa.freshUntil]);

  return <section className="operating-hours resource-basic-card" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>운영 시간·휴무</h3>
    {view.busy && <p role="status">운영 정보를 확인하고 있습니다…</p>}
    {view.message && <p role="alert">{view.message}</p>}
    {view.blocked && <p className="auth-help">초안은 유지되며 자동 재전송하지 않습니다. 최신 정보를 다시 확인한 뒤 직접 저장해 주세요.</p>}
    <Button className="button--secondary" disabled={disabled} onClick={() => { void controller.load(); }}>
      최신 운영 정보 다시 확인
    </Button>
    {view.policy && <OperatingSummary policy={view.policy} availability={view.availability} />}
    <form className="operating-date" onSubmit={(event) => {
      event.preventDefault();
      void controller.load(date);
    }}>
      <Input label="적용 결과·휴무 조회 날짜 (한국 시간)" type="date" required value={date}
        disabled={disabled} onChange={(event) => setDate(event.target.value)} />
      <Button type="submit" disabled={disabled}>선택 날짜 확인</Button>
    </form>
    {view.closures && <p>{view.date} · 이 대상에 직접 등록한 휴무: {view.closures.dates.length ? '있음' : '없음'}</p>}
    {admin && <>
      {!fresh && <p className="floor-readonly-note">변경 전 계정 보안에서 현재 정책에 맞는 추가 인증을 완료해 주세요. 조회는 계속 이용할 수 있습니다.</p>}
      {view.draft ? <form onSubmit={(event) => {
        event.preventDefault();
        void controller.save();
      }} aria-label="운영 시간 편집" aria-busy={view.busy}>
        <OperatingEditor draft={view.draft} scope={target.scope} disabled={disabled || !fresh}
          onChange={(draft) => controller.draft(draft)} />
        <div className="review-actions">
          <Button type="submit" disabled={writeDisabled || !!operatingDraftError(view.draft, target.scope)}>운영 시간 저장</Button>
          <Button className="button--secondary" disabled={view.busy} onClick={() => controller.cancel()}>운영 시간 편집 취소</Button>
        </div>
      </form> : <div className="review-actions">
        <Button disabled={writeDisabled || !view.policy} onClick={() => controller.edit()}>운영 시간 수정</Button>
        {view.closures && <Button disabled={writeDisabled || !view.policy || !view.availability} onClick={() => {
          void controller.closure(!view.closures!.dates.length);
        }}>{view.date} 휴무 {view.closures.dates.length ? '해제' : '등록'}</Button>}
      </div>}
      <p className="auth-help">새 휴무는 오늘부터 366일 이내에 등록할 수 있습니다. 과거 휴무는 조회·해제할 수 있습니다. 편집 취소는 저장하지 않습니다.</p>
    </>}
  </section>;
}
