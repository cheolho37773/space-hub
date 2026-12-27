import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { discoveryRequest, todaySeoul, type DiscoverySpace } from './discovery.ts';
import { dayStart, intervalLabel, parseTimetable, type TimetableRow } from './timetable.ts';
import { addDays, atMinute, minuteLabel, operatingCovers, ReservationRequest, reservationMessage, type ReservationResult } from './reservation.ts';
import { MemberParticipantPicker } from './MemberParticipantPicker.tsx';
import type { GuestParticipant } from './guest-participants.ts';
import type { MemberParticipant } from './member-participants.ts';
import { spaceTypes } from './spaces.ts';

type Props = {
  space: DiscoverySpace;
  initialDate: string;
  initialMinute: number;
  returnFocus: HTMLElement | null;
  fallbackFocus: HTMLElement | null;
  onClose: () => void;
  onRefresh: () => void;
  onSuccess: (result: ReservationResult) => void;
};

export function ReservationDialog({ space, initialDate, initialMinute, returnFocus, fallbackFocus, onClose, onRefresh, onSuccess }: Props) {
  const session = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const request = useRef(new ReservationRequest());
  const alive = useRef(true);
  const busyRef = useRef(false);
  const id = useId();
  const [date, setDate] = useState(initialDate);
  const [minute, setMinute] = useState(initialMinute);
  const [duration, setDuration] = useState(30);
  const [participants, setParticipants] = useState<MemberParticipant[]>([]);
  const [guests, setGuests] = useState<GuestParticipant[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [rows, setRows] = useState<(TimetableRow | null)[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ field?: 'title' | 'description' | 'time' | 'participants'; message: string } | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [discard, setDiscard] = useState(false);
  const dirty = Boolean(participants.length || guests.length || title || description || date !== initialDate || minute !== initialMinute || duration !== 30);
  const nextDate = addDays(date, 1);
  const nextDay = minute + duration >= 1440;
  const start = dayStart(date) + minute * 60000;
  const durations = [30, 60, 90, 120].filter(value => operatingCovers(rows, start, start + value * 60000));
  const input = { memberParticipantIds: participants.map(member => member.id), ...(guests.length ? { guestParticipants: guests } : {}), ...(space.type === 'MEETING_ROOM' ? { publicSummary: true } : {}), title, ...(description ? { description } : {}), startAt: atMinute(date, minute), endAt: atMinute(date, minute + duration) };
  const replay = uncertain && request.current.matches(space.id, input);
  const starts = Array.from({ length: 48 }, (_, i) => i * 30).filter(value => {
    const time = dayStart(date) + value * 60000;
    return time >= Date.now() && operatingCovers(rows.slice(0, 1), time, time + 1800000);
  });

  useEffect(() => {
    alive.current = true;
    const node = dialog.current!;
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    titleInput.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
      node.close();
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
      const target = returnFocus?.isConnected ? returnFocus : fallbackFocus;
      target?.focus({ preventScroll: true });
    };
  }, [returnFocus, fallbackFocus]);

  useEffect(() => {
    const run = new AbortController();
    setLoading(true);
    setRows([]);
    setLoadError('');
    async function load(selectedDate: string) {
      let cursor: string | null = null;
      const seen = new Set<string>();
      do {
        const query = new URLSearchParams({ date: selectedDate, floorId: space.floorId, limit: '50' });
        if (cursor) query.set('cursor', cursor);
        const page = parseTimetable(await discoveryRequest(`/api/buildings/${space.buildingId}/timetable?${query}`, run.signal), space.buildingId);
        const row = page.items.find(item => item.space.id === space.id);
        if (row) return row;
        cursor = page.nextCursor;
        if (cursor && seen.has(cursor)) throw new Error('Repeated timetable cursor');
        if (cursor) seen.add(cursor);
      } while (cursor);
      return null;
    }
    void Promise.all([load(date), load(nextDate)]).then(result => {
      if (!run.signal.aborted) setRows(result);
    }).catch(() => {
      if (!run.signal.aborted) setLoadError('조회 실패');
    }).finally(() => { if (!run.signal.aborted) setLoading(false); });
    return () => run.abort();
  }, [date, nextDate, revision, space.id, space.buildingId, space.floorId]);

  useEffect(() => {
    setParticipants([]);
    setGuests([]);
  }, [session.auth?.user?.id, session.auth?.csrfToken]);

  function close() {
    if (busyRef.current) return;
    if (dirty || uncertain) setDiscard(true);
    else onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !session.auth || !replay && (loading || loadError)) return;
    if (!replay && participants.length + guests.length + 1 > space.capacity) {
      setFailure({ field: 'participants', message: '참석 인원이 공간 정원을 초과했습니다.' });
      return;
    }
    if (!title.trim() || title.trim().length > 100) {
      setFailure({ field: 'title', message: '예약 제목을 1~100자로 입력해 주세요.' });
      titleInput.current?.focus();
      return;
    }
    if (!replay && (!starts.includes(minute) || !durations.includes(duration))) {
      setFailure({ field: 'time', message: '운영 시간 안의 미래 시간을 선택해 주세요.' });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await request.current.send(space.id, input, session.auth.csrfToken);
      if (alive.current) onSuccess(result);
    } catch (error) {
      if (!alive.current) return;
      setFailure(reservationMessage(error));
      setUncertain(!(error instanceof AuthError) || error.status >= 500);
      if (error instanceof AuthError && error.status === 409) {
        setRevision(value => value + 1);
        onRefresh();
      }
      if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <dialog ref={dialog} className="space-detail-dialog reservation-dialog" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, summary, [tabindex]')]
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const index = nodes.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === nodes.length - 1) {
        event.preventDefault();
        (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
      }
    }}>
    <div className="space-detail-dialog__layout">
      <header className="space-detail-dialog__header">
        <div><p>{spaceTypes[space.type]}</p><h2 id={`${id}-title`}>{space.name} 예약</h2></div>
        <Button className="button--secondary" disabled={busy} onClick={close}>예약 닫기</Button>
      </header>
      <div className="space-detail-dialog__body">
        <p>{space.buildingName} · {space.floorName} · 최대 {space.capacity}명</p>
        {discard && <div className="panel" role="alert">
          <p>{uncertain ? '예약 결과가 불명확합니다. 닫기 전에 같은 입력으로 다시 요청해 결과를 확인할 수 있습니다.' : '입력한 예약 초안을 버릴까요?'}</p>
          <Button type="button" onClick={onClose}>초안 버리고 닫기</Button>{' '}
          <Button type="button" className="button--secondary" onClick={() => setDiscard(false)}>계속 작성</Button>
        </div>}
        <form className="auth-form" noValidate={replay} onSubmit={submit} aria-label="단건 예약 생성">
          <fieldset disabled={busy} className="reservation-fields">
            {space.type === 'MEETING_ROOM' && <p className="auth-help" role="note">일반 회의실 예약의 제목과 예약자 이름은 승인된 모든 회원에게 공개됩니다. 설명과 참석자 명단은 예약자와 회원 참석자만 볼 수 있습니다.</p>}
            <div className="field"><label htmlFor={`${id}-name`}>예약 제목</label><input ref={titleInput} id={`${id}-name`} required maxLength={100} value={title} onChange={event => setTitle(event.target.value)} aria-invalid={failure?.field === 'title'} aria-describedby={failure?.field === 'title' ? `${id}-error` : undefined} /></div>
            <Input label="예약 날짜" type="date" required min={todaySeoul()} max={addDays(todaySeoul(), 30)} value={date} onChange={event => { if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) setDate(event.target.value); }} />
            <div className="reservation-time-fields" aria-describedby={`${id}-time-help${failure?.field === 'time' ? ` ${id}-error` : ''}`}>
              <div className="field"><label htmlFor={`${id}-start`}>시작 시간</label><select id={`${id}-start`} value={minute} onChange={event => setMinute(Number(event.target.value))} aria-invalid={failure?.field === 'time'}>
                {!starts.includes(minute) && <option value={minute}>{minuteLabel(minute)} · 시간 확인 필요</option>}
                {starts.map(value => <option key={value} value={value}>{minuteLabel(value)}</option>)}
              </select></div>
              <div className="field"><label htmlFor={`${id}-end`}>종료 시간</label><select id={`${id}-end`} value={duration} onChange={event => setDuration(Number(event.target.value))} aria-invalid={failure?.field === 'time'}>
                {!durations.includes(duration) && <option value={duration}>{minuteLabel(minute + duration)} · 시간 확인 필요</option>}
                {durations.map(value => <option key={value} value={value}>{minute + value >= 1440 ? '다음날 ' : ''}{minuteLabel(minute + value)} · {value}분</option>)}
              </select></div>
            </div>
            <p id={`${id}-time-help`} className="auth-help">한국 시간 · {duration}분 · 30분 단위·최대 2시간{nextDay ? ` · 다음날 ${nextDate} ${minuteLabel(minute + duration)} 종료` : ''}</p>
            <details><summary>설명 추가 · 선택</summary><div className="field"><label htmlFor={`${id}-description`}>예약 설명</label><textarea id={`${id}-description`} maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} aria-describedby={`${id}-privacy${failure?.field === 'description' ? ` ${id}-error` : ''}`} aria-invalid={failure?.field === 'description'} /><p id={`${id}-privacy`} className="auth-help">민감한 상담 내용이나 불필요한 개인정보는 입력하지 마세요.</p></div></details>
            <MemberParticipantPicker selected={participants} onChange={setParticipants} guests={guests} onGuestsChange={setGuests} capacity={space.capacity} disabled={busy} />
          </fieldset>
          {failure && <p id={`${id}-error`} role="alert" className="field-error">{failure.message}</p>}
          <Button type="submit" disabled={busy || !replay && (loading || Boolean(loadError))}>{busy ? '예약 중…' : '예약하기'}</Button>
          <span className="sr-only" role="status">{busy ? '예약 요청을 처리하고 있습니다.' : ''}</span>
        </form>
        <section aria-labelledby={`${id}-occupancy`} aria-busy={loading}>
          <h3 id={`${id}-occupancy`}>선택 날짜 이용 현황</h3>
          {loading ? <p role="status">이용 현황 조회 중…</p> : loadError ? <div role="alert"><p>이용 현황을 불러오지 못했습니다. 빈 시간으로 간주하지 않습니다.</p><Button onClick={() => setRevision(value => value + 1)}>현황 새로고침</Button></div> : [0, ...(nextDay ? [1] : [])].map(index => {
            const row = rows[index];
            const selectedDate = index ? nextDate : date;
            return <div key={selectedDate}><h4>{index ? '다음날 ' : ''}{selectedDate}</h4>
              <p>{row?.operatingIntervals.length ? `운영 시간 · ${row.operatingIntervals.map(range => intervalLabel(range, selectedDate)).join(', ')}` : '휴무 또는 운영하지 않는 공간입니다.'}</p>
              {row?.busyIntervals.length ? <ul>{row.busyIntervals.map((range, i) => <li key={i}>{range.kind === 'RESERVED' ? '예약됨' : '이용 제한'} · {intervalLabel(range, selectedDate)}</li>)}</ul> : row?.operatingIntervals.length ? <p>등록된 점유가 없습니다.</p> : null}
            </div>;
          })}
        </section>
      </div>
    </div>
  </dialog>;
}
