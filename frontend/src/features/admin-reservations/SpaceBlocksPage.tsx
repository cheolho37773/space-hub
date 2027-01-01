import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { StatusBadge } from '../../shared/ui/Feedback.tsx';
import { canReadBuildings, type ManagedBuilding } from '../buildings/buildings.ts';
import { isFresh } from '../membership/review.ts';
import { rememberBuilding, startBuilding } from '../booking/useBookingData.ts';
import { AdminReservationRow } from './AdminReservationsPage.tsx';
import {
  blockOutcome, canCreate, createBlock, defaultListFilters, groupBlocks, groupByFloor, inputError, listBlockMessage, listRangeError, loadBlocks, loadGroupMembers, maxConflicts,
  previewKey, reasonError, releaseBlock, releaseGroup, requestPreview, toggleGroup, toggleSpace,
  type BlockCreated, type BlockInput, type BlockItem, type BlockListFilters, type BlockOutcome, type BlockPreview, type BlockSpace, type GroupRelease,
} from './blocks.ts';
import { dateInSeoul, isSessionProblem, rangeLabel, reasonLimit, stamp } from './common.ts';
import { buildingLabel, loadAllBuildings, loadAllSpaces } from './reservations.ts';

const slots = Array.from({ length: 49 }, (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`);
const emptyInput = (): BlockInput => {
  const today = dateInSeoul(Date.now());
  return { startDate: today, startTime: '09:00', endDate: today, endTime: '18:00', reason: '', spaceIds: [] };
};

function ReleaseSummary({ result }: { result: GroupRelease }) {
  const failed = result.results.filter(row => !row.ok);
  return <div className="panel" role="status">
    <strong>해제 결과 · 성공 {result.results.length - failed.length}건 · 실패 {failed.length}건{result.skipped ? ` · 처리하지 않음 ${result.skipped}건` : ''}</strong>
    {failed.length > 0 && <ul>{failed.map(row => <li key={row.id}>{row.spaceName}: {row.message}</li>)}</ul>}
    {result.stopped && <p className="field-error">오류로 중단했습니다. 목록을 새로 불러온 뒤 남은 차단을 다시 해제해 주세요.</p>}
  </div>;
}

function BlockList({ children, buildingId, spaces, refreshKey, fresh }: { children: ReactNode; buildingId: string; spaces: BlockSpace[]; refreshKey: number; fresh: boolean }) {
  const session = useAuth();
  const [filters, setFilters] = useState<BlockListFilters>(() => defaultListFilters(buildingId));
  const [items, setItems] = useState<BlockItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState('');
  const [working, setWorking] = useState(false);
  const [summary, setSummary] = useState<GroupRelease | null>(null);
  const workingRef = useRef(false);
  const applied = { ...filters, buildingId };
  const rangeMessage = listRangeError(applied);
  const rangeInvalid = Boolean(rangeMessage);

  useEffect(() => {
    setItems([]); setCursor(null); setError('');
    if (!buildingId || rangeInvalid) return;
    const request = new AbortController();
    setBusy(true);
    loadBlocks(applied, null, request.signal).then(
      page => { if (!request.signal.aborted) { setItems(page.items); setCursor(page.nextCursor); setBusy(false); } },
      async failure => {
        if (request.signal.aborted) return;
        setBusy(false);
        setError(listBlockMessage(failure));
        if (isSessionProblem(failure)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [buildingId, filters.status, filters.from, filters.to, refreshKey, revision]);

  async function more() {
    if (!cursor || busy) return;
    setBusy(true);
    try {
      const page = await loadBlocks(applied, cursor, new AbortController().signal);
      setItems(previous => [...previous, ...page.items.filter(item => !previous.some(row => row.id === item.id))]);
      setCursor(page.nextCursor);
    } catch (failure) { setError(listBlockMessage(failure)); }
    finally { setBusy(false); }
  }
  async function release(blocks: BlockItem[], token: string, groupId?: string) {
    if (workingRef.current || !session.auth) return;
    if (pending !== token) { setPending(token); return; }
    workingRef.current = true;
    setWorking(true);
    setPending('');
    setSummary(null);
    const csrf = session.auth.csrfToken;
    let targets = blocks;
    if (groupId) {
      try { targets = await loadGroupMembers(buildingId, groupId, new AbortController().signal); }
      catch (failure) {
        setSummary({ results: [], skipped: 0, stopped: true });
        setError(listBlockMessage(failure));
        if (isSessionProblem(failure)) await session.controller.refresh(true);
        workingRef.current = false;
        setWorking(false);
        return;
      }
    }
    const result = await releaseGroup(targets, block => releaseBlock(block.id, block.version, csrf));
    setSummary(result);
    if (result.results.some(row => !row.ok && row.message.includes('추가 인증'))) await session.controller.refresh(true);
    workingRef.current = false;
    setWorking(false);
    setRevision(value => value + 1);
  }
  const groups = groupBlocks(items);
  const names = new Map(spaces.map(space => [space.id, space.name]));

  return <section className="admin-blocks" aria-label="차단 목록">
    <div className="admin-filters admin-filters--compact">
      {children}
      <label className="field"><span>상태</span>
        <select value={filters.status} onChange={event => setFilters({ ...filters, status: event.target.value as BlockListFilters['status'] })}>
          <option value="active">활성</option><option value="released">해제됨</option><option value="all">전체</option>
        </select>
      </label>
      <label className="field"><span>시작일</span><input type="date" value={filters.from} onChange={event => setFilters({ ...filters, from: event.target.value })} /></label>
      <label className="field"><span>종료일</span><input type="date" value={filters.to} onChange={event => setFilters({ ...filters, to: event.target.value })} /></label>
    </div>
    {rangeInvalid && <p role="alert" className="field-error">{rangeMessage}</p>}
    {summary && <ReleaseSummary result={summary} />}
    <div aria-busy={busy}>
      <p className="reservation-detail-loading" role="status">{busy ? '차단 목록 확인 중…' : ''}</p>
      {error && <div role="alert" className="my-reservations__error"><p>{error}</p><Button type="button" onClick={() => setRevision(value => value + 1)}>다시 시도</Button></div>}
      {!busy && !error && !rangeInvalid && items.length === 0 && <p className="empty-note" role="status">조건에 맞는 차단이 없습니다.</p>}
      <ul className="admin-list">
        {groups.map(group => {
          const active = group.blocks.filter(block => block.status === 'ACTIVE');
          const first = group.blocks[0];
          return <li key={group.groupId} className="admin-group">
            <div className="admin-group__head">
              <div>
                <strong>{rangeLabel(first)}</strong>
                <p className="auth-help">사유: {first.reason} · {first.createdBy.name} 등록 {stamp(first.createdAt)} · 공간 {group.blocks.length}곳</p>
              </div>
              {group.blocks.length > 1 && active.length > 0 && fresh && <Button type="button" className="button--secondary" disabled={working} onClick={() => void release(active, group.groupId, group.groupId)}>
                {pending === group.groupId ? '그룹 전체 해제 확인 (구성원 전체 조회 후 활성만)' : '그룹 전체 해제'}
              </Button>}
            </div>
            <ul className="admin-list admin-list--nested">
              {group.blocks.map(block => <li key={block.id} className="admin-row">
                <div className="admin-row__main">
                  <strong className="admin-row__title">{block.floor.name} · {names.get(block.space.id) ?? block.space.name}</strong>
                  <span className="admin-row__time">{rangeLabel(block)}</span>
                  {block.releasedBy && block.releasedAt && <span className="admin-row__who">{block.releasedBy.name} 해제 {stamp(block.releasedAt)}</span>}
                </div>
                <div className="admin-row__badges"><StatusBadge tone={block.status === 'ACTIVE' ? 'warning' : 'neutral'}>{block.status === 'ACTIVE' ? '활성' : '해제됨'}</StatusBadge></div>
                {block.status === 'ACTIVE' && fresh && <Button type="button" className="button--secondary admin-row__action" disabled={working}
                  aria-label={`${block.space.name} 차단 해제`} onClick={() => void release([block], block.id)}>
                  {pending === block.id ? '해제 확인' : '해제'}
                </Button>}
              </li>)}
            </ul>
          </li>;
        })}
      </ul>
      {cursor && <Button type="button" className="button--secondary" disabled={busy} onClick={() => void more()}>{busy ? '불러오는 중…' : '더 보기'}</Button>}
      {pending && <p className="auth-help" role="status">한 번 더 누르면 해제합니다.</p>}
    </div>
  </section>;
}

export function SpaceBlocksPage() {
  const session = useAuth();
  const allowed = session.ready && !session.busy && !session.logoutUncertain && canReadBuildings(session.auth, true);
  const fresh = isFresh(session.auth);
  const identity = `${session.auth?.user?.id}:${allowed}`;
  const [buildings, setBuildings] = useState<ManagedBuilding[]>([]);
  const [params] = useSearchParams();
  const [buildingId, setBuildingId] = useState(params.get('buildingId') ?? '');
  const [creating, setCreating] = useState(false);
  const [floors, setFloors] = useState<{ id: string; name: string }[]>([]);
  const [spaces, setSpaces] = useState<BlockSpace[]>([]);
  const [input, setInput] = useState<BlockInput>(emptyInput);
  const [lookupError, setLookupError] = useState('');
  const [preview, setPreview] = useState<BlockPreview | null>(null);
  const [previewFor, setPreviewFor] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<BlockOutcome | null>(null);
  const [created, setCreated] = useState<BlockCreated | null>(null);
  const [touched, setTouched] = useState(false);
  const [listRevision, setListRevision] = useState(0);
  const busyRef = useRef(false);
  const currentKey = previewKey(buildingId, input);
  const stalePreview = Boolean(preview) && previewFor !== currentKey;
  const problem = inputError(input) ?? reasonError(input.reason);
  const ready = canCreate({ input, preview, previewFor, currentKey, confirmed, busy });
  const active = buildings.find(building => building.id === buildingId)?.status === 'ACTIVE';
  const spaceNames = new Map(spaces.map(space => [space.id, space.name]));

  useEffect(() => {
    if (!allowed) return;
    const request = new AbortController();
    loadAllBuildings(request.signal).then(rows => {
      if (request.signal.aborted) return;
      setBuildings(rows);
      setBuildingId(current => rows.some(row => row.id === current) ? current : startBuilding(rows)?.id ?? '');
    },
      () => { if (!request.signal.aborted) setLookupError('건물 목록을 불러오지 못했습니다.'); });
    return () => request.abort();
  }, [identity]);
  useEffect(() => {
    setFloors([]); setSpaces([]); setPreview(null); setConfirmed(false); setCreated(null); setFailure(null);
    setInput(previous => ({ ...previous, spaceIds: [] }));
    if (!allowed || !buildingId) return;
    const request = new AbortController();
    setLookupError('');
    if (!active) return;
    loadAllSpaces(buildingId, request.signal, true).then(
      result => {
        if (request.signal.aborted) return;
        setFloors(result.floors);
        setSpaces(result.spaces);
      },
      () => { if (!request.signal.aborted) setLookupError('층·공간 목록을 불러오지 못했습니다. 건물을 다시 선택해 주세요.'); },
    );
    return () => request.abort();
  }, [identity, buildingId, active]);

  const change = (patch: Partial<BlockInput>) => { setInput(previous => ({ ...previous, ...patch })); setConfirmed(false); setCreated(null); };
  const groups = groupByFloor(floors, spaces);
  const allIds = spaces.map(space => space.id);

  async function runPreview(afterConflict?: BlockOutcome) {
    if (busyRef.current || !session.auth || problem || !buildingId) { setTouched(true); return; }
    busyRef.current = true;
    setBusy(true);
    setFailure(afterConflict ?? null);
    setConfirmed(false);
    setCreated(null);
    try {
      const result = await requestPreview(buildingId, input, session.auth.csrfToken, new AbortController().signal);
      setPreview(result);
      setPreviewFor(currentKey);
    } catch (error) {
      setPreview(null);
      setFailure(blockOutcome(error));
      if (isSessionProblem(error)) await session.controller.refresh(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function create() {
    if (busyRef.current || !session.auth || !preview || !ready) return;
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await createBlock(buildingId, input, preview, session.auth.csrfToken);
      setCreated(result);
      setCreating(false);
      setTouched(false);
      setInput(emptyInput());
      setPreview(null);
      setConfirmed(false);
      setListRevision(value => value + 1);
    } catch (error) {
      const outcome = blockOutcome(error);
      setFailure(outcome);
      if (isSessionProblem(error)) await session.controller.refresh(true);
      busyRef.current = false;
      setBusy(false);
      if (outcome.kind === 'reload' || outcome.kind === 'time') { await runPreview(outcome); }
      return;
    }
    busyRef.current = false;
    setBusy(false);
  }

  return <section className="page admin-page admin-blocks-page">
    <header className="page-heading">
      <div>
        <h1>점검·공사 차단</h1>
      </div>
      {allowed && !creating && <Button disabled={!fresh || !active} onClick={() => { setCreated(null); setCreating(true); }}>차단 만들기</Button>}
    </header>
    {!allowed ? <p role="status">전체 운영자만 사용할 수 있습니다.</p> : <>
      {!fresh && <p className="panel" role="note">차단을 만들거나 해제하려면 추가 인증이 필요합니다. <Link to="/security/mfa">계정 보안에서 인증하기</Link></p>}
      {lookupError && <p role="alert" className="field-error">{lookupError}</p>}
      {buildingId && !active && buildings.length > 0 && <p role="note" className="auth-help">비활성 건물에는 새 차단을 만들 수 없습니다. 기존 차단은 아래에서 확인하거나 해제할 수 있습니다.</p>}
      {creating && <form className="panel auth-form admin-block-form" aria-label="차단 만들기" onSubmit={event => { event.preventDefault(); void runPreview(); }}>
        <h2>{buildings.find(building => building.id === buildingId)?.name} 차단 만들기</h2>
        <p className="auth-help">고른 공간과 시간을 예약할 수 없게 막습니다. 겹치는 예약은 미리보기에서 확인한 뒤 함께 취소됩니다.</p>
        {buildingId && active && <fieldset className="admin-spaces" disabled={busy}>
          <legend>차단할 공간 · {input.spaceIds.length}개 선택</legend>
          <div className="admin-spaces__bulk">
            <Button type="button" className="button--ghost" onClick={() => change({ spaceIds: toggleGroup(input.spaceIds, allIds) })}
              disabled={allIds.length === 0}>{allIds.length > 0 && allIds.every(id => input.spaceIds.includes(id)) ? '건물 전체 해제' : '건물 전체 선택'}</Button>
          </div>
          {groups.length === 0 && <p role="status">선택할 수 있는 공간이 없습니다.</p>}
          {groups.map(floor => {
            const ids = floor.spaces.map(space => space.id);
            const all = ids.every(id => input.spaceIds.includes(id));
            return <div key={floor.id} className="admin-floor">
              <div className="admin-floor__head">
                <strong>{floor.name}</strong>
                <Button type="button" className="button--ghost" aria-pressed={all}
                  onClick={() => change({ spaceIds: toggleGroup(input.spaceIds, ids) })}>{all ? '층 전체 해제' : '층 전체 선택'}</Button>
              </div>
              <div className="admin-floor__spaces">
                {floor.spaces.map(space => <label key={space.id} className="admin-check">
                  <input type="checkbox" checked={input.spaceIds.includes(space.id)} onChange={() => change({ spaceIds: toggleSpace(input.spaceIds, space.id) })} />
                  <span>{space.name}</span>
                </label>)}
              </div>
            </div>;
          })}
        </fieldset>}
        <div className="admin-time-grid">
          <label className="field"><span>시작 날짜</span><input type="date" value={input.startDate} required
            onChange={event => change({ startDate: event.target.value, endDate: input.endDate < event.target.value ? event.target.value : input.endDate })} /></label>
          <label className="field"><span>시작 시각</span>
            <select value={input.startTime} onChange={event => change({ startTime: event.target.value })}>{slots.slice(0, 48).map(slot => <option key={slot}>{slot}</option>)}</select></label>
          <label className="field"><span>종료 날짜</span><input type="date" value={input.endDate} required min={input.startDate} onChange={event => change({ endDate: event.target.value })} /></label>
          <label className="field"><span>종료 시각</span>
            <select value={input.endTime} onChange={event => change({ endTime: event.target.value })}>{slots.map(slot => <option key={slot}>{slot}</option>)}</select></label>
        </div>
        <label className="field"><span>차단 사유 · 필수</span>
          <textarea value={input.reason} maxLength={reasonLimit} required onChange={event => change({ reason: event.target.value })} aria-describedby="block-reason-help" />
        </label>
        <p id="block-reason-help" className="auth-help">{[...input.reason].length}/{reasonLimit}자 · 겹치는 예약을 취소하면 이 사유가 예약자와 참석 회원에게 표시됩니다. 일반 회원의 공간 예약 화면에는 "점검·공사"만 보입니다.</p>
        {touched && problem && <p role="alert" className="field-error">{problem}</p>}
        <div className="review-actions">
          <Button type="submit" disabled={busy || !fresh || !active}>{busy ? '확인 중…' : '미리보기'}</Button>
          <Button className="button--secondary" disabled={busy} onClick={() => { setCreating(false); setPreview(null); setFailure(null); setTouched(false); }}>닫기</Button>
        </div>
      </form>}
      {failure && <p role="alert" className="field-error panel">{failure.message}{failure.kind === 'mfa' && <> <Link to="/security/mfa">추가 인증하러 가기</Link></>}</p>}
      {created && <div className="panel" role="status">
        <strong>차단을 만들었습니다.</strong>
        <p>공간 {created.blocks.length}곳 차단 · 운영자 취소된 예약 {created.cancelledReservationIds.length}건</p>
      </div>}
      {preview && <section className="panel admin-preview" aria-labelledby="preview-title" aria-live="polite">
        <h2 id="preview-title">미리보기</h2>
        {stalePreview && <p role="alert" className="field-error">입력이 바뀌었습니다. 미리보기를 다시 해 주세요.</p>}
        {preview.blockedAlready.length > 0 && <div role="alert" className="field-error">
          <strong>이미 차단된 시간이 있어 만들 수 없습니다.</strong>
          <ul>{preview.blockedAlready.map((range, index) => <li key={index}>{spaceNames.get(range.spaceId) ?? '공간'} · {rangeLabel(range)}</li>)}</ul>
        </div>}
        {preview.conflicts.length === 0 ? <p>겹치는 예약이 없습니다.</p> : <>
          <p><strong>겹치는 예약 {preview.conflicts.length}건</strong> (최대 {maxConflicts}건)</p>
          <ul className="admin-list">{preview.conflicts.map(item => <AdminReservationRow key={item.id} item={item} />)}</ul>
          <label className="admin-check admin-confirm">
            <input type="checkbox" checked={confirmed} disabled={stalePreview || preview.blockedAlready.length > 0} onChange={event => setConfirmed(event.target.checked)} />
            <span>확인하면 이 예약들이 운영자 취소됩니다({preview.conflicts.length}건)</span>
          </label>
        </>}
        <Button type="button" className="button--danger" disabled={!ready || !fresh} onClick={() => void create()}>
          {busy ? '처리 중…' : preview.conflicts.length ? `차단 생성 · 예약 ${preview.conflicts.length}건 취소` : '차단 생성'}
        </Button>
      </section>}
      {buildingId && <BlockList buildingId={buildingId} spaces={spaces} refreshKey={listRevision} fresh={fresh}>
        <label className="field"><span>건물</span>
          <select value={buildingId} disabled={busy} onChange={event => { rememberBuilding(event.target.value); setBuildingId(event.target.value); }}>
            {buildings.map(building => <option key={building.id} value={building.id}>{buildingLabel(building)}</option>)}
          </select>
        </label>
      </BlockList>}
      <span className="sr-only" role="status">{busy ? '요청을 처리하고 있습니다.' : ''}</span>
    </>}
  </section>;
}
