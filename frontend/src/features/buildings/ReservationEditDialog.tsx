import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { discoveryRequest, discoveryParams, filtersFrom, parseDiscovery, todaySeoul, type DiscoverySpace } from './discovery.ts';
import { dayStart, parseTimetable, type TimetableRow } from './timetable.ts';
import { addDays, atMinute, minuteLabel, operatingCovers } from './reservation.ts';
import { MemberParticipantPicker } from './MemberParticipantPicker.tsx';
import { type GuestParticipant } from './guest-participants.ts';
import type { MemberParticipant } from './member-participants.ts';
import type { ReservationDetail } from './reservation-detail.ts';
import { buildPatch, editOutcome, originalOf, patchReservation, type EditResult, type Outcome } from './reservation-edit.ts';
import { spaceTypes } from './spaces.ts';

type Full = Extract<ReservationDetail, { access: 'FULL' }>;
type Props = {
  detail: Full;
  returnFocus: HTMLElement | null;
  fallbackFocus: HTMLElement | null;
  onClose: () => void;
  onReload: () => void;
  onSuccess: (result: EditResult) => void;
};

const seoulDate = (value: string) => new Date(Date.parse(value) + 9 * 3600000).toISOString().slice(0, 10);

async function loadFloor(buildingId: string, floorId: string, date: string, signal: AbortSignal): Promise<TimetableRow[]> {
  const rows: TimetableRow[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const query = new URLSearchParams({ date, floorId, limit: '50' });
    if (cursor) query.set('cursor', cursor);
    const page = parseTimetable(await discoveryRequest(`/api/buildings/${buildingId}/timetable?${query}`, signal), buildingId);
    rows.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw new Error('Repeated timetable cursor');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}

export function ReservationEditDialog({ detail, returnFocus, fallbackFocus, onClose, onReload, onSuccess }: Props) {
  const session = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const busyRef = useRef(false);
  const known = useRef(new Map<string, DiscoverySpace>());
  const id = useId();
  // Pinned at open so a background refresh cannot hide a version conflict.
  const [pinned] = useState(() => ({ original: originalOf(detail, session.auth?.user?.id), version: detail.version, detail }));
  const original = pinned.original;
  const originalDate = seoulDate(detail.startAt);
  const originalMinute = (Date.parse(detail.startAt) - dayStart(originalDate)) / 60000;
  const originalDuration = (Date.parse(detail.endAt) - Date.parse(detail.startAt)) / 60000;
  const [spaceId, setSpaceId] = useState(detail.space.id);
  const [date, setDate] = useState(originalDate);
  const [minute, setMinute] = useState(originalMinute);
  const [duration, setDuration] = useState(originalDuration);
  const [title, setTitle] = useState(detail.title ?? '');
  const [description, setDescription] = useState(detail.description ?? '');
  const [publicSummary, setPublicSummary] = useState(original.publicSummary);
  const [, setSpaces] = useState<DiscoverySpace[]>([]);
  const [spacesError, setSpacesError] = useState('');
  const [participants, setParticipants] = useState<MemberParticipant[]>(() => pinned.original.memberIds.map(memberId => ({ id: memberId, name: detail.participants.find(person => person.kind !== 'GUEST' && person.memberId === memberId)?.name ?? '', department: null })));
  const [guests, setGuests] = useState<GuestParticipant[]>(original.guests);
  const [rows, setRows] = useState<[TimetableRow[], TimetableRow[]] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Outcome | null>(null);
  const [discard, setDiscard] = useState(false);
  const nextDate = addDays(date, 1);
  const space = known.current.get(spaceId) ?? null;
  const loading = (rows === null && !loadError) || (!space && !spacesError);
  const floorId = space?.floorId ?? detail.space.floorId;
  const consultation = space?.type === 'CONSULTATION_ROOM';
  const spaceRows = rows ? rows.map(list => list.find(row => row.space.id === spaceId) ?? null) : [];
  const start = dayStart(date) + minute * 60000;
  const startAt = atMinute(date, minute);
  const endAt = atMinute(date, minute + duration);
  const nextDay = minute + duration >= 1440;
  const starts = Array.from({ length: 48 }, (_, i) => i * 30).filter(value => {
    const time = dayStart(date) + value * 60000;
    return time >= Date.now() && operatingCovers(spaceRows.slice(0, 1), time, time + 1800000);
  });
  const durations = [30, 60, 90, 120].filter(value => operatingCovers(spaceRows, start, start + value * 60000));
  const patch = buildPatch(original, {
    spaceId, startAt, endAt, title, description,
    publicSummary: consultation ? false : publicSummary,
    memberParticipantIds: participants.map(member => member.id),
    guestParticipants: guests,
  }, pinned.version);
  const dirty = Boolean(patch);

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
      (returnFocus?.isConnected ? returnFocus : fallbackFocus)?.focus({ preventScroll: true });
    };
  }, [returnFocus, fallbackFocus]);

  useEffect(() => {
    const run = new AbortController();
    setRows(null);
    setLoadError('');
    void Promise.all([loadFloor(detail.space.buildingId, floorId, date, run.signal), loadFloor(detail.space.buildingId, floorId, nextDate, run.signal)]).then(result => {
      if (run.signal.aborted) return;
      // The reserved space always comes with its own timetable row, so it never depends on the search list.
      for (const row of result.flat()) if (!known.current.has(row.space.id)) known.current.set(row.space.id, row.space);
      setRows([result[0], result[1]]);
    }).catch(() => {
      if (!run.signal.aborted) setLoadError('조회 실패');
    });
    return () => run.abort();
  }, [date, nextDate, revision, detail.space.buildingId, floorId]);

  useEffect(() => {
    const run = new AbortController();
    setSpacesError('');
    async function loadSpaces() {
      const list: DiscoverySpace[] = [];
      const seen = new Set<string>();
      let cursor: string | null = null;
      for (let guard = 0; guard < 40; guard += 1) {
        const query = discoveryParams(filtersFrom(new URLSearchParams({ date })));
        if (cursor) query.set('cursor', cursor);
        const page = parseDiscovery(await discoveryRequest(`/api/buildings/${detail.space.buildingId}/spaces/search?${query}`, run.signal), detail.space.buildingId);
        list.push(...page.items);
        cursor = page.nextCursor;
        if (!cursor || seen.has(cursor)) break;
        seen.add(cursor);
      }
      return list;
    }
    void loadSpaces().then(list => {
      if (run.signal.aborted) return;
      for (const item of list) known.current.set(item.id, item);
      setSpacesError('');
      setSpaces(list);
    }).catch(() => { if (!run.signal.aborted) setSpacesError('공간 목록을 불러오지 못했습니다.'); });
    return () => run.abort();
  }, [detail.space.buildingId, date, revision]);

  function close() {
    if (busyRef.current) return;
    if (dirty) setDiscard(true);
    else onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !session.auth || loading || loadError || spacesError || !space) return;
    if (participants.length + guests.length + 1 > space.capacity) {
      setFailure({ kind: 'field', field: 'participants', message: '참석 인원이 공간 정원을 초과했습니다.' });
      return;
    }
    if (!title.trim() || title.trim().length > 100) {
      setFailure({ kind: 'field', field: 'title', message: '예약 제목을 1~100자로 입력해 주세요.' });
      titleInput.current?.focus();
      return;
    }
    if (!starts.includes(minute) || !durations.includes(duration)) {
      setFailure({ kind: 'field', field: 'time', message: '운영 시간 안의 미래 시간을 선택해 주세요.' });
      return;
    }
    if (!patch) {
      setFailure({ kind: 'field', message: '변경한 내용이 없습니다.' });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await patchReservation(detail.id, patch, session.auth.csrfToken);
      if (alive.current) onSuccess(result);
    } catch (error) {
      if (!alive.current) return;
      const outcome = editOutcome(error);
      setFailure(outcome);
      if (outcome.kind === 'time') setRevision(value => value + 1);
      if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  const stale = failure && ['version', 'notEditable', 'gone'].includes(failure.kind);
  return <dialog ref={dialog} className="space-detail-dialog reservation-dialog" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); close(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      event.stopPropagation();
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
        <div><p>예약 변경</p><h2 id={`${id}-title`}>{detail.title || '예약'} 변경</h2></div>
        <Button className="button--secondary" disabled={busy} onClick={close}>변경 닫기</Button>
      </header>
      <div className="space-detail-dialog__body">
        {discard && <div className="panel" role="alert">
          <p>변경한 내용을 버릴까요?</p>
          <Button type="button" onClick={onClose}>변경 버리고 닫기</Button>{' '}
          <Button type="button" className="button--secondary" onClick={() => setDiscard(false)}>계속 수정</Button>
        </div>}
        <form className="auth-form" onSubmit={submit} aria-label="예약 변경">
          <fieldset disabled={busy || Boolean(stale)} className="reservation-fields">
            <div className="field"><label htmlFor={`${id}-space`}>공간</label><select id={`${id}-space`} value={spaceId} onChange={event => setSpaceId(event.target.value)}>
              {!known.current.has(spaceId) && <option value={spaceId}>{detail.space.name}</option>}
              {[...known.current.values()].map(item => <option key={item.id} value={item.id}>{item.floorName} · {item.name} · {spaceTypes[item.type]} · 최대 {item.capacity}명</option>)}
            </select></div>
            <p className="auth-help">{detail.space.buildingName}의 모든 층 공간으로 옮길 수 있습니다. 다른 건물은 취소 후 새로 예약해 주세요. 새 공간 기준으로 운영 시간·정원·충돌을 다시 검사합니다.</p>
            {space?.type === 'MEETING_ROOM' && <label className="field"><span><input type="checkbox" checked={publicSummary} onChange={event => setPublicSummary(event.target.checked)} /> 제목과 예약자 이름을 승인된 모든 회원에게 공개</span></label>}
            {consultation && <p className="auth-help" role="note">상담실 예약은 비공개입니다.</p>}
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
            <div className="field"><label htmlFor={`${id}-description`}>예약 설명 · 선택</label><textarea id={`${id}-description`} maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} aria-invalid={failure?.field === 'description'} aria-describedby={failure?.field === 'description' ? `${id}-error` : undefined} /></div>
            <p className="auth-help">예약자(본인)는 항상 참석자에 포함되며 제거할 수 없습니다.</p>
            {space && <MemberParticipantPicker selected={participants} onChange={setParticipants} guests={guests} onGuestsChange={setGuests} capacity={space.capacity} disabled={busy} />}
          </fieldset>
          {loading && <p role="status">공간 정보 조회 중…</p>}
          {(loadError || spacesError) && <div role="alert"><p>{spacesError || '공간·이용 현황을 불러오지 못했습니다.'} 빈 시간으로 간주하지 않습니다.</p><Button type="button" onClick={() => setRevision(value => value + 1)}>현황 새로고침</Button></div>}
          {failure && <p id={`${id}-error`} role="alert" className="field-error">{failure.message}</p>}
          {stale && <Button type="button" onClick={onReload}>새로 불러오기</Button>}
          <Button type="submit" disabled={busy || Boolean(stale) || loading || Boolean(loadError) || Boolean(spacesError) || !dirty}>{busy ? '저장 중…' : '변경 저장'}</Button>
          <span className="sr-only" role="status">{busy ? '변경 요청을 처리하고 있습니다.' : ''}</span>
        </form>
      </div>
    </div>
  </dialog>;
}
