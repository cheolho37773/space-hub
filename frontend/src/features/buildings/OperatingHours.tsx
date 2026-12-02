import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { OperatingController, operatingDraftError, koreanToday, shiftOperatingMonth, loadUpcomingClosures } from './operating.ts';
import type { Availability, OperatingDraft, OperatingPolicy, OperatingTarget, OperatingWindow, UpcomingClosure } from './operating.ts';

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

export function effectiveWeeklyWindows(policy: OperatingPolicy): OperatingWindow[] {
  let result = policy.buildingPolicy.windows;
  const restrictions = [policy.scope === 'SPACE' ? policy.floorPolicy : null,
    policy.scope === 'BUILDING' ? null : policy];
  for (const restriction of restrictions) {
    if (!restriction || restriction.mode === 'INHERIT') continue;
    const next: OperatingWindow[] = [];
    for (const outer of result) {
      for (const inner of restriction.windows.filter(row => row.weekday === outer.weekday)) {
        const start = outer.start > inner.start ? outer.start : inner.start;
        const end = outer.end < inner.end ? outer.end : inner.end;
        if (start < end) next.push({ weekday: outer.weekday, start, end });
      }
    }
    result = next;
  }
  return result.sort((a, b) => a.weekday - b.weekday || a.start.localeCompare(b.start));
}

export function groupedWeeklyHours(windows: OperatingWindow[]) {
  const groups = new Map<string, number[]>();
  for (const day of [1, 2, 3, 4, 5, 6, 0]) {
    const hours = windows.filter(row => row.weekday === day).sort((a, b) => a.start.localeCompare(b.start))
      .map(row => `${row.start}~${row.end}`).join(' · ') || '휴무';
    groups.set(hours, [...(groups.get(hours) ?? []), day]);
  }
  return [...groups].map(([hours, days]) => ({
    label: days.length === 7 ? '매일' : days.map(day => weekdays[day]![0]).join('·'), hours,
  }));
}

export function OperatingSummary({ policy }: { policy: OperatingPolicy; availability?: Availability | null }) {
  const windows = effectiveWeeklyWindows(policy);
  const groups = groupedWeeklyHours(windows);
  const allDay = groups.length === 1 && groups[0]!.hours === '00:00~24:00';
  return <div className="operating-summary">
    {policy.scope !== 'BUILDING' && <p className="operating-source">{policy.mode === 'INHERIT'
      ? policy.scope === 'FLOOR' ? '건물 설정 따름' : '층 설정 따름'
      : policy.scope === 'FLOOR' ? '층별 운영 시간' : '공간별 운영 시간'}</p>}
    {allDay ? <p className="operating-primary">매일 24시간 운영</p>
      : <dl className="operating-grouped">{groups.map(group => <div key={group.hours}>
        <dt>{group.label}</dt><dd>{group.hours}</dd>
      </div>)}</dl>}
    <details className="operating-details">
      <summary>요일별 시간 보기</summary>
      <WeeklyHours windows={windows} label="요일별 적용 운영 시간" />
      {policy.scope !== 'BUILDING' && (policy.mode === 'WEEKLY' || policy.floorPolicy?.mode === 'WEEKLY') && <>
        <p className="auth-help">상위 운영 시간과 겹치는 구간입니다.</p>
        <WeeklyHours windows={policy.buildingPolicy.windows} label="건물 운영 시간 제한" />
        {policy.floorPolicy?.mode === 'WEEKLY' && <WeeklyHours windows={policy.floorPolicy.windows} label="층 운영 시간 제한" />}
      </>}
    </details>
  </div>;
}

export function OperatingDayResult({ availability }: { availability: Availability | null }) {
  if (!availability) return null;
  return <div className="operating-result" aria-live="polite">
    {availability.days.map(day => <p key={day.date}>
      <strong>{day.date}</strong><span>{day.reason ? reasons[day.reason]
        : '정상 운영 · ' + day.intervals.map(item => `${item.start}~${item.end}`).join(' · ')}</span>
    </p>)}
  </div>;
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
    {scope !== 'BUILDING' && <label className="field">
      <span>{scope === 'FLOOR' ? '층' : '공간'} 운영 시간 방식</span>
      <select value={draft.mode} onChange={(event) => onChange({
        mode: event.target.value as OperatingDraft['mode'], windows: [],
      })}>
        <option value="INHERIT">{scope === 'FLOOR' ? '건물' : '층'} 설정 상속</option>
        <option value="WEEKLY">{scope === 'FLOOR' ? '층별' : '공간별'} 설정</option>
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
  const [month, setMonth] = useState(() => koreanToday().slice(0, 7));
  const [listRefresh, setListRefresh] = useState(0);
  const [upcoming, setUpcoming] = useState<{ rows: UpcomingClosure[] | null; busy: boolean; error: boolean }>({ rows: null, busy: false, error: false });
  const ownVersion = view.policy?.version;
  const buildingVersion = view.policy?.buildingPolicy.version;
  const floorVersion = view.policy?.floorPolicy?.version;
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

  useEffect(() => {
    setMonth(koreanToday().slice(0, 7));
  }, [controller]);

  useEffect(() => {
    const abort = new AbortController();
    if (!view.policy || !session.ready || session.busy || session.logoutUncertain) {
      setUpcoming({ rows: null, busy: false, error: false });
      return () => abort.abort();
    }
    setUpcoming({ rows: null, busy: true, error: false });
    void loadUpcomingClosures(target, admin, view.policy, month, abort.signal).then(rows => {
      if (!abort.signal.aborted) setUpcoming({ rows, busy: false, error: false });
    }).catch(error => {
      if (abort.signal.aborted) return;
      setUpcoming({ rows: null, busy: false, error: true });
      if (error instanceof AuthError && (error.status === 401 || error.status === 403)) void session.controller.refresh(true);
    });
    return () => abort.abort();
  }, [controller, ownVersion, buildingVersion, floorVersion, month, listRefresh, session.ready, session.busy, session.logoutUncertain, admin]);

  const monthLabel = new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', timeZone: 'UTC' })
    .format(new Date(month + '-01T00:00:00Z'));
  const registered = !!view.closures?.dates.includes(view.date);
  const datePending = date !== view.date;

  return <section className="operating-hours resource-basic-card" aria-labelledby={`${id}-title`}>
    <div className="operating-heading">
      <h3 id={`${id}-title`}>운영 시간·휴무</h3>
      {admin && !view.draft && <Button className="button--secondary" disabled={writeDisabled || !view.policy}
        onClick={() => controller.edit()}>운영 시간 수정</Button>}
    </div>
    {view.busy && <p role="status">운영 정보를 확인하고 있습니다…</p>}
    {view.message && <div className="operating-feedback"><p role="alert">{view.message}</p>
      <Button className="button--secondary" disabled={disabled} onClick={() => { void controller.load(); }}>다시 확인</Button>
    </div>}
    {view.blocked && <p className="auth-help">초안을 유지했습니다. 최신 정보를 확인한 뒤 직접 저장해 주세요.</p>}
    {view.policy && <OperatingSummary policy={view.policy} />}
    {admin && !fresh && <p className="floor-readonly-note">변경하려면 계정 보안에서 추가 인증을 완료해 주세요.</p>}
    {admin && view.draft && <form onSubmit={event => {
      event.preventDefault(); void controller.save();
    }} aria-label="운영 시간 편집" aria-busy={view.busy}>
      <OperatingEditor draft={view.draft} scope={target.scope} disabled={disabled || !fresh} onChange={draft => controller.draft(draft)} />
      <div className="review-actions">
        <Button type="submit" disabled={writeDisabled || !!operatingDraftError(view.draft, target.scope)}>운영 시간 저장</Button>
        <Button className="button--secondary" disabled={view.busy} onClick={() => controller.cancel()}>운영 시간 편집 취소</Button>
      </div>
    </form>}
    <section className="operating-closure-section" aria-labelledby={`${id}-date-title`}>
      <h4 id={`${id}-date-title`}>{admin ? '휴무 관리' : '날짜별 운영 안내'}</h4>
      <form className="operating-date" onSubmit={event => { event.preventDefault(); void controller.load(date); }}>
        <Input label="조회 날짜 (한국 시간)" type="date" required value={date} disabled={disabled}
          onChange={event => setDate(event.target.value)} />
        <Button type="submit" className="button--secondary" disabled={disabled}>조회</Button>
      </form>
      <div className="operating-day-actions">
        <OperatingDayResult availability={view.availability} />
        {admin && view.closures && <Button disabled={writeDisabled || !!view.draft || !view.availability || datePending}
          onClick={() => { void controller.closure(!registered); }}>
          {registered ? '휴무 해제' : target.scope !== 'BUILDING' && view.availability?.days[0]?.reason === 'CLOSED' ? target.scope === 'FLOOR' ? '층 휴무 추가' : '공간 휴무 추가' : '휴무로 지정'}
        </Button>}
      </div>
      {datePending && <p className="auth-help">변경한 날짜를 조회한 뒤 휴무를 지정해 주세요.</p>}
      {target.scope !== 'BUILDING' && !registered && view.availability?.days[0]?.reason === 'CLOSED'
        && <p className="auth-help">상위 휴무를 따릅니다. 해당 건물 또는 층의 관리 대상에서만 해제할 수 있습니다.</p>}
    </section>
    <section className="operating-upcoming" aria-labelledby={`${id}-upcoming-title`}>
      <div className="operating-list-heading">
        <h4 id={`${id}-upcoming-title`}>예정된 휴무</h4>
        <div className="operating-month-nav">
          <Button className="button--secondary" aria-label="이전 달 휴무" disabled={upcoming.busy || month <= koreanToday().slice(0, 7)}
            onClick={() => setMonth(shiftOperatingMonth(month, -1))}>이전</Button>
          <span aria-live="polite">{monthLabel}</span>
          <Button className="button--secondary" aria-label="다음 달 휴무" disabled={upcoming.busy || month === '9999-12'}
            onClick={() => setMonth(shiftOperatingMonth(month, 1))}>다음</Button>
        </div>
      </div>
      {upcoming.busy && <p role="status">휴무 목록을 확인하고 있습니다…</p>}
      {upcoming.error && <div className="operating-feedback"><p role="alert">휴무 목록을 불러오지 못했습니다.</p>
        <Button className="button--secondary" onClick={() => setListRefresh(value => value + 1)}>휴무 목록 다시 확인</Button></div>}
      {upcoming.rows?.length === 0 && <p className="auth-help">예정된 휴무가 없습니다.</p>}
      {!!upcoming.rows?.length && <ul className="operating-closure-list">
        {upcoming.rows.map(item => <li key={`${item.date}-${item.source}`}>
          <span><time dateTime={item.date}>{item.date}</time><span className="operating-closure-source">
            {item.source === 'BUILDING' ? '건물 휴무' : item.source === 'FLOOR' ? '층 휴무' : '공간 휴무'} · 종일</span></span>
          {admin && !item.inherited && <Button className="button--secondary" aria-label={`${item.date} 휴무 해제`}
            disabled={writeDisabled || !!view.draft || upcoming.busy} onClick={() => {
              setDate(item.date); void controller.removeClosure(item.date);
            }}>해제</Button>}
        </li>)}
      </ul>}
    </section>
    <details className="operating-details operating-help">
      <summary>이용 안내</summary>
      <p className="auth-help">한국 표준시(Asia/Seoul) 기준입니다. 운영 시간·휴무만 안내하며 예약·점검 충돌은 별도로 확인해야 합니다. 공휴일은 자동 반영되지 않습니다.</p>
      {admin && <p className="auth-help">새 휴무는 오늘부터 366일 이내에 등록할 수 있습니다. 과거 휴무는 날짜를 조회해 해제할 수 있습니다.</p>}
      {target.scope === 'SPACE' && <p className="auth-help">건물·층·공간의 운영 시간이 겹치는 구간을 적용하며, 상위 휴무를 하위 설정으로 열 수 없습니다.</p>}
    </details>
  </section>;
}
