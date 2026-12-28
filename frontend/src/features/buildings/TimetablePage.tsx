import { ReservationDetailDialog } from './ReservationDetail.tsx';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { canReadBuildings, parseBuilding, type Building } from './buildings.ts';
import { parseFloorPage, type Floor } from './floors.ts';
import { parseAmenities, responseObject, spaceTypes, type Amenity } from './spaces.ts';
import { SpaceDetailDialog } from './SpaceDetailDialog.tsx';
import { discoveryError, discoveryMessage, discoveryRequest, filtersFrom, todaySeoul, type DiscoverySpace } from './discovery.ts';
import { parseTimetable, timetableParams, type TimetablePage as SearchPage } from './timetable.ts';
import { ReservationDialog } from './ReservationDialog.tsx';
import { type ReservationResult } from './reservation.ts';
import { TimetableGrid, type TimetableScrollMemory } from './TimetableGrid.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';

// UI15: 결과 위 날짜 제목. 서울 기준 날짜 문자열을 요일과 함께 보여준다.
const weekdays = ['일', '월', '화', '수', '목', '금', '토'];
function dateHeading(date: string) {
  const [year, month, day] = date.split('-').map(Number);
  const weekday = weekdays[new Date(Date.UTC(year, month - 1, day)).getUTCDay()];
  return `${year}. ${String(month).padStart(2, '0')}. ${String(day).padStart(2, '0')}. (${weekday})`;
}

export function TimetablePage() {
  const session = useAuth();
  const [params, setParams] = useSearchParams();
  const buildingId = params.get('buildingId') ?? '';
  const [fields, setFields] = useState(() => filtersFrom(params));
  const advancedCount = (fields.type ? 1 : 0) + (fields.capacity ? 1 : 0) + fields.amenityIds.length;
  // 처음 열 때 적용된 상세 조건이 있으면 펼친다. 이후 열림 상태는 사용자가 정한다.
  const [advancedOpen] = useState(() => advancedCount > 0);
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [buildingCursor, setBuildingCursor] = useState<string | null>(null);
  const [floors, setFloors] = useState<Floor[]>([]);
  const [floorCursor, setFloorCursor] = useState<string | null>(null);
  const [amenities, setAmenities] = useState<Amenity[]>([]);
  const [metadataError, setMetadataError] = useState('');
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [page, setPage] = useState<SearchPage | null>(null);
  const [selected, setSelected] = useState<DiscoverySpace | null>(null);
  const [reservation, setReservation] = useState<{ space: DiscoverySpace; date: string; minute: number; trigger: HTMLButtonElement } | null>(null);
  const [reservationDetail, setReservationDetail] = useState<{ id: string; trigger: HTMLButtonElement; scope: string } | null>(null);
  const [success, setSuccess] = useState('');
  const reservationFallback = useRef<HTMLHeadingElement | null>(null);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const scrollMemory = useRef<TimetableScrollMemory | null>(null);
  const scrollNode = useRef<HTMLDivElement | null>(null);
  const resultKey = useRef('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const metadataRequest = useRef<AbortController | null>(null);
  const allowed = canReadBuildings(session.auth) && !session.logoutUncertain;
  const identity = `${session.auth?.user?.id}:${session.auth?.access}:${session.auth?.user?.role}:${session.auth?.csrfToken}:${allowed}`;
  const reservationIdentity = `${identity}:${session.auth?.csrfToken}`;
  useEffect(() => { setReservation(null); setReservationDetail(null); setSuccess(''); }, [reservationIdentity]);
  const queryKey = params.toString();
  const reservationDetailScope = `${reservationIdentity}:${queryKey}`;
  const applied = params.get('search') === '1';
  useEffect(() => { scrollMemory.current = null; }, [identity]);
  function cacheKey(source: URLSearchParams) {
    return JSON.stringify([identity, source.get('buildingId'), timetableParams(filtersFrom(source)).toString()]);
  }
  function captureScroll() {
    const node = scrollNode.current;
    if (node && resultKey.current) scrollMemory.current = { key: resultKey.current, top: node.scrollTop, left: node.scrollLeft };
  }


  async function metadata(kind: 'buildings' | 'floors', more = false, signal?: AbortSignal) {
    const cursor = more ? kind === 'buildings' ? buildingCursor : floorCursor : null;
    const query = new URLSearchParams({ limit: '50' });
    if (cursor) query.set('cursor', cursor);
    const path = kind === 'buildings' ? '/api/buildings' : `/api/buildings/${buildingId}/floors`;
    const body = responseObject(await discoveryRequest(`${path}?${query}`, signal!));
    if (kind === 'buildings') {
      if (!Array.isArray(body.items) || !(body.nextCursor === null || typeof body.nextCursor === 'string')) throw new Error('Invalid building list');
      const rows = body.items.map(value => parseBuilding(value));
      if (!signal?.aborted) { setBuildings(previous => more ? [...previous, ...rows] : rows); setBuildingCursor(body.nextCursor as string | null); }
    } else {
      const result = parseFloorPage(body, buildingId, false);
      if (!signal?.aborted) { setFloors(previous => more ? [...previous, ...result.items] : result.items); setFloorCursor(result.nextCursor); }
    }
  }
  async function handleFailure(failure: unknown, signal: AbortSignal, metadata = false) {
    if (signal.aborted) return;
    if (metadata) setMetadataError(discoveryMessage(failure));
    else { setPage(null); setSelected(null); setError(discoveryMessage(failure)); }
    if (failure instanceof AuthError && (failure.status === 401 || failure.status === 403)) {
      setPage(null); setSelected(null);
      await session.controller.refresh(true);
    }
  }
  useEffect(() => {
    if (!allowed) { setBuildings([]); setAmenities([]); return; }
    const run = new AbortController();
    setMetadataError('');
    void Promise.all([
      metadata('buildings', false, run.signal),
      discoveryRequest('/api/amenities', run.signal).then(value => { const rows = parseAmenities(value); if (!run.signal.aborted) setAmenities(rows); }),
    ]).catch(failure => handleFailure(failure, run.signal, true));
    return () => run.abort();
  }, [identity, revision]);
  useEffect(() => {
    metadataRequest.current?.abort(); setMetadataBusy(false); setMetadataError('');
    setFloors([]); setFloorCursor(null);
    if (!allowed || !buildingId) return;
    const run = new AbortController();
    void metadata('floors', false, run.signal).catch(failure => handleFailure(failure, run.signal, true));
    return () => run.abort();
  }, [buildingId, identity, revision]);
  useEffect(() => {
    setFields(filtersFrom(new URLSearchParams(queryKey)));
    setSelected(null); setReservationDetail(null); setPage(null); setError('');
    request.current?.abort();
    if (!allowed || !buildingId || !applied) { setBusy(false); return; }
    void search(false, new URLSearchParams(queryKey));
    return () => request.current?.abort();
  }, [queryKey, identity, revision]);
  useEffect(() => () => metadataRequest.current?.abort(), []);

  async function search(more = false, source = params, resetScroll = false) {
    if (resetScroll) scrollMemory.current = null;
    else captureScroll();
    request.current?.abort();
    const run = new AbortController(); request.current = run;
    setBusy(true); setError(''); setSelected(null);
    if (!more) setPage(null);
    const query = timetableParams(filtersFrom(source));
    query.set('detailLinks', '1');
    if (more && page?.nextCursor) query.set('cursor', page.nextCursor);
    try {
      const result = parseTimetable(await discoveryRequest(`/api/buildings/${buildingId}/timetable?${query}`, run.signal), buildingId, true);
      if (!run.signal.aborted) {
        resultKey.current = cacheKey(source);
        setPage(previous => ({ ...result, items: more ? [...(previous?.items ?? []), ...result.items] : result.items }));
      }
    } catch (failure) { await handleFailure(failure, run.signal); }
    finally { if (!run.signal.aborted) setBusy(false); }
  }
  async function moreMetadata(kind: 'buildings' | 'floors') {
    metadataRequest.current?.abort(); const run = new AbortController(); metadataRequest.current = run;
    setMetadataBusy(true); setMetadataError('');
    try { await metadata(kind, true, run.signal); }
    catch (failure) { await handleFailure(failure, run.signal, true); }
    finally { if (!run.signal.aborted) setMetadataBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const failure = discoveryError({ ...fields, start: '', end: '' });
    if (!buildingId || failure) { setError(failure ?? '건물을 선택해 주세요.'); return; }
    const next = timetableParams(fields); next.set('buildingId', buildingId); next.set('search', '1');
    captureScroll();
    if (next.toString() === params.toString()) void search(); else setParams(next);
  }
  function reset() {
    const next = new URLSearchParams(); if (buildingId) next.set('buildingId', buildingId);
    setParams(next); setFields(filtersFrom(next)); setError(''); setSelected(null);
  }
  function moveDate(amount: number | 'today') {
    const current = filtersFrom(params);
    if (amount !== 'today' && !Number.isFinite(Date.parse(current.date))) { setError('올바른 날짜를 선택해 주세요.'); return; }
    const nextDate = amount === 'today' ? todaySeoul() : new Date(Date.parse(current.date + 'T00:00:00Z') + amount * 86400000).toISOString().slice(0, 10);
    const next = timetableParams({ ...current, date: nextDate });
    if (buildingId) next.set('buildingId', buildingId);
    next.set('search', '1');
    if (cacheKey(next) === cacheKey(params)) {
      scrollMemory.current = null;
      if (scrollNode.current) {
        scrollNode.current.scrollTop = Math.max(0, (Date.now() - Date.parse(nextDate + 'T00:00:00+09:00')) / 60000 - 120);
        scrollNode.current.scrollLeft = 0;
      }
      void search(false, next, true);
    } else setParams(next);
  }
  if (!allowed) return <section className="page discovery-page timetable-page"><h1>공간 예약</h1><p>승인된 회원만 공간을 예약할 수 있습니다.</p></section>;
  return <section className="page discovery-page timetable-page">
    <header className="page-heading">
      <div>
        <h1 ref={reservationFallback} tabIndex={-1}>공간 예약</h1>
        <p>공간별 예약 현황을 보고 빈 시간에 바로 예약하세요.</p>
        <ol className="booking-steps" aria-label="예약 순서">
          <li><span>1</span>건물·날짜 선택</li>
          <li><span>2</span>빈 칸 누르기</li>
          <li><span>3</span>제목 입력 후 예약</li>
        </ol>
      </div>
    </header>
    <form className="panel auth-form discovery-form timetable-filters" onSubmit={submit} aria-label="예약 현황 조건">
      <div className="timetable-main-fields">
      <div className="field">
        <label htmlFor="discovery-building">건물</label>
        <select id="discovery-building" required value={buildingId} onChange={event => { const next = new URLSearchParams(); if (event.target.value) next.set('buildingId', event.target.value); setParams(next); }}>
          <option value="">건물 선택</option>
          {buildingId && !buildings.some(row => row.id === buildingId) && <option value={buildingId}>선택한 건물 · 목록 확인 중</option>}
          {buildings.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </div>
        <div className="field"><label htmlFor="discovery-floor">층</label><select id="discovery-floor" value={fields.floorId} onChange={event => setFields({ ...fields, floorId: event.target.value })} disabled={!buildingId}>
          <option value="">모든 층</option>
          {fields.floorId && !floors.some(row => row.id === fields.floorId) && <option value={fields.floorId}>선택한 층</option>}
          {floors.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></div>
        <Input label="이용 날짜" required type="date" value={fields.date} onChange={event => setFields({ ...fields, date: event.target.value })} />
      </div>
      {buildingCursor && <Button type="button" disabled={metadataBusy} onClick={() => void moreMetadata('buildings')}>건물 더 불러오기</Button>}
      {floorCursor && <Button type="button" disabled={metadataBusy} onClick={() => void moreMetadata('floors')}>층 더 불러오기</Button>}
      <details className="timetable-more" open={advancedOpen}>
        <summary>상세 조건 · 유형·인원·설비{advancedCount ? ` (${advancedCount}개 적용)` : ''}</summary>
        <div className="discovery-grid">
        <div className="field"><label htmlFor="discovery-type">유형</label><select id="discovery-type" value={fields.type} onChange={event => setFields({ ...fields, type: event.target.value })}><option value="">전체 유형</option>{Object.entries(spaceTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <Input label="필요 인원" type="number" min="1" max="1000" placeholder="인원 제한 없음" value={fields.capacity} onChange={event => setFields({ ...fields, capacity: event.target.value })} />
        </div>
        <fieldset><legend>필요한 설비 · 선택한 항목 모두 포함</legend><div className="discovery-amenities">{amenities.map(row => <label key={row.id}><input type="checkbox" checked={fields.amenityIds.includes(row.id)} onChange={event => setFields({ ...fields, amenityIds: event.target.checked ? [...fields.amenityIds, row.id] : fields.amenityIds.filter(id => id !== row.id) })} />{row.name}</label>)}</div></fieldset>
      </details>
      <div className="discovery-actions"><Button type="submit" disabled={!buildingId || busy}>현황 보기</Button><Button type="button" className="button--secondary" onClick={reset}>필터 초기화</Button></div>
    </form>
    {metadataError && <div role="alert" className="panel"><p>{metadataError}</p><Button type="button" onClick={() => setRevision(value => value + 1)}>목록 새로고침</Button></div>}
    <div className="timetable-toolbar">
      <div className="timetable-date-actions" role="group" aria-label="날짜 이동">
        <Button className="button--secondary" onClick={() => moveDate(-1)} disabled={!buildingId || busy} aria-label="이전 날짜">‹ 이전</Button>
        <Button className="button--secondary" onClick={() => moveDate('today')} disabled={!buildingId || busy}>오늘</Button>
        <Button className="button--secondary" onClick={() => moveDate(1)} disabled={!buildingId || busy} aria-label="다음 날짜">다음 ›</Button>
      </div>
      <div className="discovery-status timetable-status" role="status" aria-live="polite">{busy ? '예약 현황 확인 중…' : page ? <><strong>{dateHeading(page.date)}</strong> · {page.items.length}개 공간</> : !error ? '건물과 날짜를 고르고 현황 보기를 눌러 주세요.' : ''}</div>
      {page && resultKey.current === cacheKey(params) && !busy && <span className="timetable-asof"><time dateTime={page.asOf}>{new Date(page.asOf).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit' })}</time> 기준</span>}
    </div>
    {success && <p className="panel" role="status">{success}</p>}
    {error && <div className="panel" role="alert"><p>{error}</p><Button onClick={() => void search()}>다시 조회</Button></div>}
    {page && resultKey.current === cacheKey(params) && !busy && <>
      {page.items.length ? <TimetableGrid page={page} queryKey={resultKey.current} scrollNode={scrollNode} scrollMemory={scrollMemory} onReservation={(id, trigger) => { setSelected(null); setReservationDetail({ id, trigger, scope: reservationDetailScope }); }} onReserve={(space, minute, trigger) => setReservation({ space, date: page.date, minute, trigger })} onSpace={(space, trigger) => { detailTrigger.current = trigger; setSelected(space); }} /> : <div className="panel"><p>조건에 맞는 운영 중 공간이 없습니다. 필터를 줄이거나 다른 건물을 선택해 주세요.</p></div>}
      {page.nextCursor && <Button disabled={busy} onClick={() => void search(true)}>다음 공간 더 보기</Button>}
    </>}
    {reservationDetail?.scope === reservationDetailScope && <ReservationDetailDialog
      key={reservationIdentity + reservationDetail.id}
      reservationId={reservationDetail.id} returnFocus={reservationDetail.trigger} fallbackFocus={reservationFallback.current}
      onClose={() => setReservationDetail(null)}
      onChanged={() => { void search(); }}
      onUnavailable={() => setPage(previous => previous && ({ ...previous, items: previous.items.map(row => ({
        ...row, busyIntervals: row.busyIntervals.map(range => range.reservationId === reservationDetail.id
          ? { startAt: range.startAt, endAt: range.endAt, kind: 'RESERVED', detailAccess: 'NONE' } : range),
      })) }))}
    />}
    {reservation && <ReservationDialog key={reservationIdentity + reservation.space.id}
      space={reservation.space} initialDate={reservation.date} initialMinute={reservation.minute} returnFocus={reservation.trigger} fallbackFocus={reservationFallback.current}
      onClose={() => setReservation(null)} onRefresh={() => { void search(); }}
      onSuccess={(result: ReservationResult) => {
        const format = (value: string) => new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
        setSuccess(`예약이 확정되었습니다. ${reservation.space.name} · ${format(result.startAt)} ~ ${format(result.endAt)}${result.warnings.includes('ORGANIZER_TIME_OVERLAP') ? ' · 다른 공간의 본인 예약과 시간이 겹칩니다.' : ''}`);
        setReservation(null);
        void search();
      }}
    />}
    {selected && <SpaceDetailDialog
      key={selected.id}
      space={selected}
      returnFocus={detailTrigger.current}
      onClose={() => setSelected(null)}
      onSpace={(latest) => setSelected((previous) => previous?.id === latest.id ? { ...previous, ...latest } : previous)}
    />}
  </section>;
}
