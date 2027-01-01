import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { StatusBadge } from '../../shared/ui/Feedback.tsx';
import { canReadBuildings, type ManagedBuilding } from '../buildings/buildings.ts';
import { spaceTypes } from '../buildings/spaces.ts';
import { isFresh } from '../membership/review.ts';
import { rememberBuilding, startBuilding } from '../booking/useBookingData.ts';
import { AdminCancelDialog } from './AdminCancelDialog.tsx';
import { isSessionProblem, rangeLabel } from './common.ts';
import {
  appendUnique, buildingLabel, filtersError, filtersFromParams, itemTitle, reopenGoneNotice, reopenMissingNotice, reopenResult, savedReasonFor, listMessage, loadAdminReservations, loadAllBuildings, loadAllSpaces,
  paramsFromFilters, sourceLabel, statusOptions, type AdminReservation, type AdminSpaceOption, type ReservationFilters, type SavedReason, type StatusFilter,
} from './reservations.ts';

type State = { key: string; items: AdminReservation[]; nextCursor: string | null; error: string; busy: boolean; more: boolean };
const idle: State = { key: '', items: [], nextCursor: null, error: '', busy: false, more: false };

export function AdminReservationRow({ item, onCancel }: { item: AdminReservation; onCancel?: (item: AdminReservation, trigger: HTMLElement) => void }) {
  return <li className="admin-row">
    <div className="admin-row__main">
      <span className="admin-row__time"><time dateTime={item.startAt}>{rangeLabel(item)}</time></span>
      <strong className="admin-row__title">{itemTitle(item)}</strong>
      <span className="admin-row__place">{item.floor.name} · {item.space.name} ({spaceTypes[item.space.type]})</span>
      <span className="admin-row__who">예약자 {item.organizer.name}</span>
    </div>
    <div className="admin-row__badges">
      <StatusBadge tone={item.status === 'CONFIRMED' ? 'success' : 'error'}>{item.status === 'CONFIRMED' ? '확정' : sourceLabel(item.cancelSource)}</StatusBadge>
      {item.visibility === 'PRIVATE' && <StatusBadge tone="neutral">비공개</StatusBadge>}
      {item.organizer.suspended && <StatusBadge tone="warning">정지 회원</StatusBadge>}
    </div>
    {item.editableByAdmin && onCancel && <Button type="button" className="button--secondary admin-row__action"
      aria-label={`${itemTitle(item)} ${item.space.name} 운영자 취소`}
      onClick={event => onCancel(item, event.currentTarget)}>취소</Button>}
  </li>;
}

export function AdminReservationsPage() {
  const session = useAuth();
  const [params, setParams] = useSearchParams();
  const applied = filtersFromParams(params);
  const appliedKey = paramsFromFilters(applied).toString();
  const allowed = session.ready && !session.busy && !session.logoutUncertain && canReadBuildings(session.auth, true);
  const [draft, setDraft] = useState<ReservationFilters>(applied);
  const [buildings, setBuildings] = useState<ManagedBuilding[]>([]);
  const [spaces, setSpaces] = useState<AdminSpaceOption[]>([]);
  const [lookupError, setLookupError] = useState('');
  const [formError, setFormError] = useState('');
  const [state, setState] = useState<State>(idle);
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<{ item: AdminReservation; trigger: HTMLElement } | null>(null);
  const [notice, setNotice] = useState('');
  const [reopen, setReopen] = useState<{ id: string; reason: string; trigger: HTMLElement | null } | null>(null);
  const reopenSeenBusy = useRef(false);
  const [saved, setSaved] = useState<SavedReason>(null);
  const moreRequest = useRef<AbortController | null>(null);
  const identity = `${session.auth?.user?.id}:${allowed}`;
  const key = `${identity}:${appliedKey}`;
  const invalid = filtersError(applied);
  const fresh = isFresh(session.auth);

  useEffect(() => { setDraft(filtersFromParams(params)); }, [appliedKey]);
  // Open with a building already chosen: the last one used here or on the booking screen.
  useEffect(() => {
    const building = startBuilding(buildings);
    if (applied.buildingId || !building) return;
    setParams(paramsFromFilters({ ...applied, buildingId: building.id }), { replace: true });
  }, [buildings, applied.buildingId]);
  useEffect(() => {
    if (!allowed) return;
    const request = new AbortController();
    setLookupError('');
    loadAllBuildings(request.signal).then(rows => { if (!request.signal.aborted) setBuildings(rows); },
      () => { if (!request.signal.aborted) setLookupError('건물 목록을 불러오지 못했습니다. 새로고침해 주세요.'); });
    return () => request.abort();
  }, [identity]);
  useEffect(() => {
    setSpaces([]);
    if (!allowed || !draft.buildingId || filtersError({ ...draft, from: applied.from, to: applied.to })?.startsWith('건물')) return;
    const request = new AbortController();
    loadAllSpaces(draft.buildingId, request.signal, false).then(rows => { if (!request.signal.aborted) setSpaces(rows.spaces); },
      () => { if (!request.signal.aborted) setLookupError('공간 목록을 불러오지 못했습니다.'); });
    return () => request.abort();
  }, [identity, draft.buildingId]);
  useEffect(() => {
    moreRequest.current?.abort();
    if (!allowed || invalid) { setState({ ...idle, key }); return; }
    const request = new AbortController();
    setState({ ...idle, key, busy: true });
    loadAdminReservations(applied, null, request.signal).then(
      page => { if (!request.signal.aborted) setState({ key, items: page.items, nextCursor: page.nextCursor, error: '', busy: false, more: false }); },
      async error => {
        if (request.signal.aborted) return;
        setState({ ...idle, key, error: listMessage(error) });
        if (isSessionProblem(error)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [key, revision]);

  useEffect(() => {
    if (!reopen) return;
    if (state.busy) { reopenSeenBusy.current = true; return; }
    if (!reopenSeenBusy.current || state.key !== key) return;
    reopenSeenBusy.current = false;
    const result = state.error ? null : reopenResult(state.items, reopen.id);
    if (result?.kind === 'reopen') {
      setTarget({ item: result.item, trigger: reopen.trigger! });
    } else if (result?.kind === 'gone') {
      setSaved(null);
      setNotice(reopenGoneNotice);
    } else if (result?.kind === 'missing') {
      setNotice(reopenMissingNotice);
    }
    setReopen(null);
  }, [state, reopen]);

  async function loadMore() {
    const cursor = state.nextCursor;
    if (!cursor || state.more) return;
    const request = new AbortController();
    moreRequest.current = request;
    setState(previous => ({ ...previous, more: true, error: '' }));
    try {
      const page = await loadAdminReservations(applied, cursor, request.signal);
      if (request.signal.aborted) return;
      setState(previous => previous.key !== key ? previous
        : { ...previous, items: appendUnique(previous.items, page.items), nextCursor: page.nextCursor, more: false });
    } catch (error) {
      if (request.signal.aborted) return;
      setState(previous => ({ ...previous, more: false, error: listMessage(error) }));
      if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const error = filtersError(draft);
    setFormError(error ?? '');
    if (error) return;
    setNotice('');
    setParams(paramsFromFilters(draft), { replace: true });
    setRevision(value => value + 1);
  }
  const change = (patch: Partial<ReservationFilters>) => setDraft(previous => ({ ...previous, ...patch }));
  // Everything but the typed name applies at once.
  function applyNow(patch: Partial<ReservationFilters>) {
    const next = { ...draft, ...patch }, error = filtersError(next);
    setDraft(next);
    setFormError(error ?? '');
    setNotice('');
    if (error) return;
    if (patch.buildingId) rememberBuilding(patch.buildingId);
    setParams(paramsFromFilters(next), { replace: true });
  }
  const current = state.key === key ? state : idle;

  return <section className="page admin-page admin-reservations-page">
    <header className="page-heading">
      <div>
        <h1>예약 관리</h1>
      </div>
    </header>
    {!allowed ? <p role="status">전체 운영자만 사용할 수 있습니다.</p> : <>
      <form className="panel admin-filters" onSubmit={submit} aria-label="예약 조회 조건">
        <label className="field"><span>건물</span>
          <select value={draft.buildingId} required onChange={event => applyNow({ buildingId: event.target.value, spaceId: '' })}>
            {!draft.buildingId && <option value="">건물 선택</option>}
            {buildings.map(building => <option key={building.id} value={building.id}>{buildingLabel(building)}</option>)}
          </select>
        </label>
        <label className="field"><span>공간</span>
          <select value={draft.spaceId} disabled={!draft.buildingId} onChange={event => applyNow({ spaceId: event.target.value })}>
            <option value="">전체 공간</option>
            {spaces.map(space => <option key={space.id} value={space.id}>{space.floorName} · {space.name}</option>)}
          </select>
        </label>
        <label className="field"><span>시작일</span>
          <input type="date" value={draft.from} required onChange={event => applyNow({ from: event.target.value })} />
        </label>
        <label className="field"><span>종료일</span>
          <input type="date" value={draft.to} required onChange={event => applyNow({ to: event.target.value })} />
        </label>
        <label className="field"><span>상태</span>
          <select value={draft.status} onChange={event => applyNow({ status: event.target.value as StatusFilter })}>
            {statusOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
          </select>
        </label>
        <label className="field"><span>예약자 이름</span>
          <input type="search" value={draft.organizer} maxLength={50} onChange={event => change({ organizer: event.target.value })} />
        </label>
        <label className="admin-check">
          <input type="checkbox" checked={draft.suspendedOnly} onChange={event => applyNow({ suspendedOnly: event.target.checked })} />
          <span>정지 회원 예약만</span>
        </label>
        <Button type="submit" className="button--secondary" disabled={current.busy}>조회</Button>
      </form>
      {formError && <p role="alert" className="field-error">{formError}</p>}
      {lookupError && <p role="alert" className="field-error">{lookupError}</p>}
      {!fresh && <p className="panel" role="note">취소하려면 추가 인증이 필요합니다. <Link to="/security/mfa">계정 보안에서 인증하기</Link></p>}
      {notice && <p className="panel" role="status">{notice}</p>}
      <div aria-busy={current.busy}>
        <p className="reservation-detail-loading" role="status">{current.busy ? '예약 확인 중…' : ''}</p>
        {!applied.buildingId && <p className="empty-note" role="status">{buildings.length || lookupError ? '' : '건물 확인 중…'}</p>}
        {applied.buildingId && invalid && <p className="panel" role="alert">{invalid}</p>}
        {current.error && <div role="alert" className="my-reservations__error">
          <p>{current.error}</p>
          <Button type="button" onClick={() => (current.items.length ? void loadMore() : setRevision(value => value + 1))}>다시 시도</Button>
        </div>}
        {!current.busy && !current.error && !invalid && applied.buildingId && current.key === key && current.items.length === 0
          && <p className="empty-note" role="status">조건에 맞는 예약이 없습니다.</p>}
        {current.items.length > 0 && <ul className="admin-list">
          {current.items.map(item => <AdminReservationRow key={item.id} item={item} onCancel={fresh ? (row, trigger) => { setNotice(''); setTarget({ item: row, trigger }); } : undefined} />)}
        </ul>}
        {current.nextCursor && <Button type="button" className="button--secondary" disabled={current.more}
          onClick={() => void loadMore()}>{current.more ? '불러오는 중…' : '더 보기'}</Button>}
      </div>
      {target && <AdminCancelDialog key={`${target.item.id}:${target.item.version}`} item={target.item} returnFocus={target.trigger}
        initialReason={savedReasonFor(saved, target.item.id)}
        onClose={() => { setSaved(null); setTarget(null); }}
        onReload={(reason, keep) => {
          const current = target!;
          reopenSeenBusy.current = false;
          setSaved(keep && reason ? { id: current.item.id, reason } : null);
          setReopen(keep && reason ? { id: current.item.id, reason, trigger: current.trigger } : null);
          setTarget(null);
          setRevision(value => value + 1);
        }}
        onDone={() => { setSaved(null); setTarget(null); setNotice('예약을 운영자 취소했습니다.'); setRevision(value => value + 1); }} />}
    </>}
  </section>;
}
