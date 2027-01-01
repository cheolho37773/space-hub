import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../../shared/ui/Button.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import type { GuestParticipant } from '../buildings/guest-participants.ts';
import type { MemberParticipant } from '../buildings/member-participants.ts';
import { MemberParticipantPicker } from '../buildings/MemberParticipantPicker.tsx';
import { addDays, atMinute, freeSlots, minuteLabel, ReservationRequest, reservationMessage, type ReservationResult } from '../buildings/reservation.ts';
import type { TimetableRow } from '../buildings/timetable.ts';
import { dateLabel, DURATIONS, durationLabel, isFree } from './booking.ts';
import type { Selection } from './DayTimeline.tsx';
import { loadDay } from './useBookingData.ts';

// 'busy': a request is running. 'uncertain': the answer was lost, so the same input must be able to ask again.
export type Lock = 'busy' | 'uncertain' | null;

// Kept by the page, so looking at another day or space does not lose what was typed.
export type Draft = { title: string; description: string; participants: MemberParticipant[]; guests: GuestParticipant[] };
export const emptyDraft: Draft = { title: '', description: '', participants: [], guests: [] };
export const isDirty = (draft: Draft) => Boolean(draft.title || draft.description || draft.participants.length || draft.guests.length);

type Props = {
  row: TimetableRow;
  date: string;
  selection: Selection;
  now: number;
  focusKey: number;
  sheet: boolean;
  draft: Draft;
  onDraft: (change: Partial<Draft>) => void;
  warned: boolean;
  onWarned: (warned: boolean) => void;
  onLock: (lock: Lock) => void;
  onChange: (selection: Selection) => void;
  onClose: () => void;
  onRefresh: () => void;
  onSuccess: (result: ReservationResult, row: TimetableRow) => void;
};

export function BookingForm({ row, date, selection, now, focusKey, sheet, draft, onDraft, warned, onWarned, onLock, onChange, onClose, onRefresh, onSuccess }: Props) {
  const session = useAuth();
  const id = useId();
  const { space } = row;
  const { minute, duration } = selection;
  const { title, description, participants, guests } = draft;
  const heading = useRef<HTMLHeadingElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const request = useRef(new ReservationRequest());
  const alive = useRef(true);
  const busyRef = useRef(false);
  const [nextDay, setNextDay] = useState<{ key: string; row: TimetableRow | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [failure, setFailure] = useState<ReturnType<typeof reservationMessage> | null>(null);

  const overnight = minute + DURATIONS.at(-1)! > 1440;
  const nextKey = `${space.id}:${date}`;
  const next = nextDay?.key === nextKey ? nextDay.row : null;
  const starts = freeSlots(row, date, now);
  const available = (minutes: number) => isFree(row, date, minute, minutes, now, next);

  const input = {
    memberParticipantIds: participants.map(member => member.id),
    ...(guests.length ? { guestParticipants: guests } : {}),
    ...(space.type === 'MEETING_ROOM' ? { publicSummary: true } : {}),
    title,
    ...(description ? { description } : {}),
    startAt: atMinute(date, minute),
    endAt: atMinute(date, minute + duration)
  };
  const replay = uncertain && request.current.matches(space.id, input);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  // On a phone the keyboard would cover the sheet, so it starts at its heading instead.
  useEffect(() => { (sheet ? heading : titleInput).current?.focus({ preventScroll: true }); }, [focusKey, sheet]);
  useEffect(() => { onLock(busy ? 'busy' : uncertain ? 'uncertain' : null); }, [busy, uncertain]);
  useEffect(() => { setFailure(previous => previous?.field === 'time' ? null : previous); }, [space.id, date, minute, duration]);

  // A stay over midnight also depends on the following day.
  useEffect(() => {
    if (!overnight) return;
    const run = new AbortController();
    loadDay(space.buildingId, addDays(date, 1), run.signal, space.floorId).then(
      day => { if (!run.signal.aborted) setNextDay({ key: nextKey, row: day.rows.find(item => item.space.id === space.id) ?? null }); },
      () => { if (!run.signal.aborted) setNextDay(null); }
    );
    return () => run.abort();
  }, [overnight, nextKey]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !session.auth) return;
    if (!replay) {
      if (participants.length + guests.length + 1 > space.capacity) {
        setFailure({ field: 'participants', message: '참석 인원이 공간 정원을 초과했습니다.' });
        return;
      }
      if (!title.trim() || title.trim().length > 100) {
        setFailure({ field: 'title', message: '예약 제목을 1~100자로 입력해 주세요.' });
        titleInput.current?.focus();
        return;
      }
      if (!available(duration)) {
        setFailure({ field: 'time', message: '선택한 시간은 예약할 수 없습니다. 시작 시간이나 이용 시간을 바꿔 주세요.' });
        return;
      }
    }

    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    onWarned(false);
    try {
      const result = await request.current.send(space.id, input, session.auth.csrfToken);
      if (alive.current) onSuccess(result, row);
    } catch (error) {
      if (!alive.current) return;
      setFailure(reservationMessage(error));
      setUncertain(!(error instanceof AuthError) || error.status >= 500);
      if (error instanceof AuthError && error.status === 409) onRefresh();
      if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const invalid = (field: string) => failure?.field === field;
  const end = minute + duration;

  return <form className="booking-form" noValidate={replay} onSubmit={submit} aria-label="예약 내용">
    <div>
      <h2 ref={heading} tabIndex={-1}>{space.name}</h2>
      <p className="booking-form__meta">{space.buildingName} {space.floorName} · 최대 {space.capacity}명</p>
    </div>
    {warned && <div className="booking-warning" role="alert">
      <p>{uncertain ? '예약이 됐는지 아직 확인하지 못했습니다. 같은 내용으로 다시 누르면 결과를 확인합니다.' : '작성한 내용을 버릴까요?'}</p>
      <div>
        <Button onClick={() => onWarned(false)}>계속 작성</Button>
        <Button className="button--secondary" onClick={onClose}>버리고 닫기</Button>
      </div>
    </div>}
    <fieldset disabled={busy}>
      <p className="booking-form__time"><strong>{dateLabel(date)}</strong> {minuteLabel(minute)}~{end > 1440 ? '다음날 ' : ''}{end === 1440 ? '24:00' : minuteLabel(end)}</p>
      <div className="field">
        <label htmlFor={`${id}-start`}>시작 시간</label>
        <select id={`${id}-start`} value={minute} aria-invalid={invalid('time')} aria-describedby={invalid('time') ? `${id}-error` : undefined}
          onChange={event => onChange({ ...selection, minute: Number(event.target.value) })}>
          {!starts.includes(minute) && <option value={minute}>{minuteLabel(minute)} · 시간 확인 필요</option>}
          {starts.map(value => <option key={value} value={value}>{minuteLabel(value)}</option>)}
        </select>
      </div>
      <div className="duration-options" role="group" aria-label="이용 시간">
        {DURATIONS.map(minutes => <button key={minutes} type="button" aria-pressed={duration === minutes} disabled={!available(minutes)}
          onClick={() => onChange({ ...selection, duration: minutes })}>{durationLabel(minutes)}</button>)}
      </div>
      <div className="field">
        <label htmlFor={`${id}-title`}>예약 제목</label>
        <input ref={titleInput} id={`${id}-title`} required maxLength={100} placeholder="예: 주간 회의" autoComplete="off" value={title} onChange={event => onDraft({ title: event.target.value })}
          aria-invalid={invalid('title')} aria-describedby={`${id}-privacy${invalid('title') ? ` ${id}-error` : ''}`} />
        <p className="booking-form__hint" id={`${id}-privacy`}>{space.type === 'MEETING_ROOM'
          ? '제목과 내 이름은 회원 모두에게 보입니다. 설명과 참석자는 참석 회원만 봅니다.'
          : '상담실 예약 내용은 나와 참석 회원만 볼 수 있습니다.'}</p>
      </div>
      <details open={invalid('participants') || invalid('description') || undefined}>
        <summary>참석자·설명 추가{participants.length + guests.length ? ` (${participants.length + guests.length}명)` : ''}</summary>
        <MemberParticipantPicker selected={participants} onChange={members => onDraft({ participants: members })} guests={guests} onGuestsChange={people => onDraft({ guests: people })} capacity={space.capacity} disabled={busy} />
        <div className="field">
          <label htmlFor={`${id}-description`}>예약 설명</label>
          <textarea id={`${id}-description`} maxLength={1000} value={description} onChange={event => onDraft({ description: event.target.value })}
            aria-invalid={invalid('description')} aria-describedby={`${id}-sensitive`} />
          <p className="booking-form__hint" id={`${id}-sensitive`}>민감한 상담 내용이나 불필요한 개인정보는 입력하지 마세요.</p>
        </div>
      </details>
    </fieldset>
    {failure && <p id={`${id}-error`} role="alert" className="field-error">{failure.message}</p>}
    <div className="booking-form__actions">
      <Button type="submit" disabled={busy}>{busy ? '예약 중…' : '예약하기'}</Button>
      <Button className="button--ghost" disabled={busy} onClick={() => (isDirty(draft) || uncertain ? onWarned(true) : onClose())}>선택 취소</Button>
    </div>
  </form>;
}

// Small screens open the same form as a sheet from the bottom.
export function BookingSheet({ children, returnFocus, onCancel }: { children: ReactNode; returnFocus: HTMLElement | null; onCancel: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current!;
    const overflow = document.documentElement.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = 'hidden';
    return () => {
      node.close();
      document.documentElement.style.overflow = overflow;
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, []);

  function keepFocus(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return;
    const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, summary')]
      .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
    const edge = event.shiftKey ? nodes[0] : nodes.at(-1);
    if (document.activeElement !== edge && nodes.includes(document.activeElement as HTMLElement)) return;
    event.preventDefault();
    (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
  }

  return <dialog ref={dialog} className="booking-sheet" aria-label="예약하기" onKeyDown={keepFocus} onCancel={event => { event.preventDefault(); onCancel(); }}>
    {children}
  </dialog>;
}
