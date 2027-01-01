import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { Button } from '../../shared/ui/Button.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { canReadBuildings } from '../buildings/buildings.ts';
import { todaySeoul, type DiscoverySpace } from '../buildings/discovery.ts';
import { addDays, freeSlots, minuteLabel, type ReservationResult } from '../buildings/reservation.ts';
import { ReservationDetailDialog } from '../buildings/ReservationDetail.tsx';
import { SpaceDetailDialog } from '../buildings/SpaceDetailDialog.tsx';
import { amenityNames, spaceTypes } from '../buildings/spaces.ts';
import type { TimetableRow } from '../buildings/timetable.ts';
import { dateLabel, DURATIONS, freeUntil, isFree, MAX_DAYS_AHEAD, minuteOf, searchStarts, validDate, weekday, type FindQuery } from './booking.ts';
import { BookingForm, BookingSheet, emptyDraft, isDirty, type Draft, type Lock } from './BookingPanel.tsx';
import { DayTimeline, PhoneTimeline, type Selection } from './DayTimeline.tsx';
import { capacityOptions, FinderForm, FinderResults, Select, typeOptions } from './SpaceFinder.tsx';
import { lastBuilding, rememberBuilding, useBuildings, useClock, useDay, useMedia } from './useBookingData.ts';

// The old search address keeps working.
export function FinderRedirect() {
  const from = new URLSearchParams(useLocation().search);
  const to = new URLSearchParams({ view: 'find' });
  if (validDate(from.get('date'))) to.set('date', from.get('date')!);
  if (from.get('buildingId')) to.set('within', from.get('buildingId')!);
  return <Navigate replace to={`/timetable?${to}`} />;
}

function findQuery(params: URLSearchParams, date: string, now: number): FindQuery {
  const duration = DURATIONS.find(minutes => String(minutes) === params.get('duration')) ?? 60;
  const start = params.get('start');
  const chosen = start && /^\d{1,4}$/.test(start) && Number(start) % 30 === 0 && Number(start) + duration <= 1440 ? Number(start) : null;
  const starts = searchStarts(date, duration, now);
  const type = params.get('type') ?? '';
  return {
    duration, start: chosen ?? starts.find(minute => minute >= 540) ?? starts.at(-1) ?? 540,
    capacity: Number(params.get('capacity')) || 1,
    type: Object.hasOwn(spaceTypes, type) ? type : '',
    amenities: (params.get('amenities') ?? '').split(',').filter(code => Object.hasOwn(amenityNames, code))
  };
}

export function BookingPage() {
  const session = useAuth();
  const allowed = canReadBuildings(session.auth) && !session.logoutUncertain;
  if (!allowed) return <section className="page"><h1>공간 예약</h1><p>승인된 회원만 공간을 예약할 수 있습니다.</p></section>;

  // Another account or a renewed session starts from a clean screen: no draft and no data carries over.
  const { user, access, csrfToken } = session.auth!;
  const identity = `${user?.id}:${access}:${user?.role}:${csrfToken}`;
  return <Booking key={identity} identity={identity} />;
}

function Booking({ identity }: { identity: string }) {
  const [params, setParams] = useSearchParams();
  const now = useClock();
  const phone = useMedia('(max-width: 768px)');
  const sheet = useMedia('(max-width: 1100px)');
  const heading = useRef<HTMLHeadingElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const today = todaySeoul(now);
  const finding = params.get('view') === 'find';
  const date = validDate(params.get('date')) ?? today;
  const query = findQuery(params, date, now);
  const within = params.get('within') ?? '';

  const list = useBuildings(identity, true);
  const buildings = list.buildings ?? [];
  const wanted = params.get('buildingId') ?? lastBuilding();
  const building = buildings.find(item => item.id === wanted) ?? buildings[0];
  const ids = finding ? buildings.filter(item => !within || item.id === within).map(item => item.id) : building ? [building.id] : [];
  const day = useDay(identity, true, date, ids);

  const [selection, setSelection] = useState<Selection | null>(null);
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const [focusKey, setFocusKey] = useState(0);
  const [lock, setLock] = useState<Lock>(null);
  const [warned, setWarned] = useState(false);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [done, setDone] = useState<{ row: TimetableRow; result: ReservationResult } | null>(null);
  const [space, setSpace] = useState<{ space: DiscoverySpace; trigger: HTMLElement } | null>(null);
  const [detail, setDetail] = useState<{ id: string; trigger: HTMLElement } | null>(null);
  const doneHeading = useRef<HTMLHeadingElement>(null);

  const rows = day.rows ?? [];
  const selected = selection ? rows.find(row => row.space.id === selection.spaceId) ?? null : null;
  // The chosen space keeps its form while the day reloads or fails to load.
  const lastRow = useRef<TimetableRow | null>(null);
  if (selected) lastRow.current = selected;
  const formRow = selection && lastRow.current?.space.id === selection.spaceId ? selected ?? lastRow.current : null;

  useEffect(() => { if (building && !finding) rememberBuilding(building.id); }, [building?.id, finding]);
  useEffect(() => {
    const node = strip.current, chosen = node?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (node && chosen) node.scrollLeft = chosen.offsetLeft - (node.clientWidth - chosen.offsetWidth) / 2;
  }, [date, phone, finding]);
  useEffect(() => { if (done) doneHeading.current?.focus(); }, [done]);

  // Links from the home page and the building guide open with the space's next empty time chosen.
  const asked = params.get('space');
  useEffect(() => {
    if (!asked || !day.rows) return;
    const row = day.rows.find(item => item.space.id === asked);
    const minute = row && freeSlots(row, date, now)[0];
    change({ space: '' });
    if (row && minute !== undefined && heading.current) select(row, minute, heading.current);
  }, [asked, day.rows]);

  // Nothing may replace the input while a request runs or while its answer is unknown.
  function free(): boolean {
    if (lock === 'busy') return false;
    if (lock === 'uncertain') { setWarned(true); return false; }
    return true;
  }
  function change(changes: Record<string, string>) {
    if (!free()) return;
    const next = new URLSearchParams(params);
    next.delete('search');
    for (const [key, value] of Object.entries(changes)) if (value) next.set(key, value); else next.delete(key);
    if ('view' in changes || 'date' in changes || 'buildingId' in changes || 'start' in changes || 'duration' in changes || 'within' in changes) setSelection(null);
    setParams(next, { replace: true });
  }
  function select(row: TimetableRow, minute: number, source: HTMLElement, duration?: number) {
    if (!free()) return;
    const length = duration ?? [60, 30].find(minutes => isFree(row, date, minute, minutes, now)) ?? 30;
    setDone(null);
    setWarned(false);
    setTrigger(source);
    setSelection({ spaceId: row.space.id, minute, duration: length });
    setFocusKey(value => value + 1);
  }
  function close() {
    setSelection(null);
    setWarned(false);
    setLock(null);
    setDraft(emptyDraft);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true }); else heading.current?.focus();
  }

  const shown = finding ? rows : rows.filter(row => {
    const capacity = Number(params.get('capacity')) || 1;
    return row.space.capacity >= capacity && (!params.get('type') || row.space.type === params.get('type'))
      && (!params.get('floorId') || row.space.floorId === params.get('floorId'))
      && (params.get('now') !== '1' || date !== today || freeUntil(row, date, minuteOf(new Date(now).toISOString(), date)) !== null);
  });
  const floors = [...new Map(rows.map(row => [row.space.floorId, row.space.floorName])).entries()];
  const filterCount = ['capacity', 'type', 'floorId'].filter(key => params.get(key)).length;
  const filtered = filterCount > 0 || params.get('now') === '1';
  const openSpace = (target: DiscoverySpace, source: HTMLElement) => setSpace({ space: target, trigger: source });
  const openDetail = (id: string, source: HTMLElement) => setDetail({ id, trigger: source });
  const error = list.error || day.error;
  const retry = () => (list.error ? list.retry() : day.reload());

  const dateField = <div className="field">
    <label htmlFor="booking-date">이용 날짜</label>
    <input id="booking-date" type="date" value={date} min={finding ? today : undefined} max={addDays(today, MAX_DAYS_AHEAD)} onChange={event => { if (validDate(event.target.value)) change({ date: event.target.value }); }} />
  </div>;

  const form = formRow && selection && <BookingForm row={formRow} date={date} selection={selection} now={now} focusKey={focusKey} sheet={sheet}
    draft={draft} onDraft={change => setDraft(previous => ({ ...previous, ...change }))}
    warned={warned} onWarned={setWarned} onLock={setLock} onChange={setSelection} onClose={close} onRefresh={day.reload}
    onSuccess={(result, row) => {
      setLock(null);
      setSelection(null);
      setDraft(emptyDraft);
      setDone({ row, result });
      day.reload();
    }} />;

  const success = done && <section className="booking-done" aria-label="예약 결과">
    <span className="booking-done__mark"><Icon name="check" size={24} /></span>
    <h2 ref={doneHeading} tabIndex={-1}>예약했습니다</h2>
    <p><strong>{done.row.space.name}</strong><br />{dateLabel(todaySeoul(Date.parse(done.result.startAt)))} {minuteLabel(minuteOf(done.result.startAt, todaySeoul(Date.parse(done.result.startAt))))}~{minuteLabel(minuteOf(done.result.endAt, todaySeoul(Date.parse(done.result.endAt))))}</p>
    {done.result.warnings.includes('ORGANIZER_TIME_OVERLAP') && <p className="booking-warning">같은 시간에 다른 공간에도 내 예약이 있습니다.</p>}
    <div><Link className="button" to="/my-reservations">내 예약 보기</Link><Button className="button--secondary" onClick={() => setDone(null)}>닫기</Button></div>
  </section>;

  return <section className="page booking-page">
    <header className="booking-head">
      <h1 ref={heading} tabIndex={-1}>공간 예약</h1>
      <div className="segmented" role="group" aria-label="보기 방식">
        <button type="button" aria-pressed={!finding} onClick={() => change({ view: '' })}>예약 현황</button>
        <button type="button" aria-pressed={finding} onClick={() => change({ view: 'find' })}>빈 곳 찾기</button>
      </div>
      {!finding && <div className="date-nav" role="group" aria-label="날짜 이동">
        {!phone && <Button className="button--secondary" disabled={date === today} onClick={() => change({ date: '' })}>오늘</Button>}
        {!phone && <button type="button" className="icon-button" aria-label="이전 날짜" onClick={() => change({ date: addDays(date, -1) })}><Icon name="left" /></button>}
        {dateField}
        {!phone && <button type="button" className="icon-button" aria-label="다음 날짜" disabled={date >= addDays(today, MAX_DAYS_AHEAD)} onClick={() => change({ date: addDays(date, 1) })}><Icon name="right" /></button>}
      </div>}
    </header>

    {sheet && success}
    {finding
      ? <FinderForm compact={phone} query={query} within={within} buildings={buildings} date={date} now={now} onChange={change}>{dateField}</FinderForm>
      : <>
        {phone && <div className="day-strip" ref={strip} role="group" aria-label="가까운 날짜">{Array.from({ length: 14 }, (_, index) => addDays(today, index)).map(item => <button
          key={item} type="button" aria-pressed={item === date} aria-label={dateLabel(item)} onClick={() => change({ date: item === today ? '' : item })}>
          <span>{weekday(item)}</span><strong>{Number(item.slice(8))}</strong>
        </button>)}</div>}
        <div className="booking-filters">
          <Select id="booking-building" label="건물" value={building?.id ?? ''} disabled={!buildings.length} onChange={buildingId => change({ buildingId, floorId: '' })}
            options={buildings.length ? buildings.map(item => [item.id, item.name]) : [['', '건물 확인 중']]} />
          {phone && <button type="button" className="chip" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>조건{filterCount ? ` ${filterCount}` : ''}</button>}
          {(!phone || filtersOpen) && <><Select id="booking-floor" label="층" value={params.get('floorId') ?? ''} disabled={!rows.length} onChange={floorId => change({ floorId })} options={[['', '모든 층'], ...floors]} />
          <Select id="booking-type" label="유형" value={params.get('type') ?? ''} onChange={type => change({ type })} options={typeOptions} />
          <Select id="booking-capacity" label="인원" value={params.get('capacity') ?? ''} onChange={capacity => change({ capacity })} options={capacityOptions} /></>}
          {date === today && <button type="button" className="chip" aria-pressed={params.get('now') === '1'} onClick={() => change({ now: params.get('now') === '1' ? '' : '1' })}>지금 빈 곳</button>}
        </div>
      </>}

    {error && <div className="booking-error" role="alert"><p>{error}</p><Button onClick={retry}>다시 시도</Button></div>}

    <div className="booking-layout">
      <div className="booking-main">
        {!finding && <div className="booking-status" role="status">
          <strong>{dateLabel(date)}</strong>
          <span>{day.rows ? `${phone ? '' : `${building?.name} `}${shown.length}개 공간` : error ? '' : list.buildings && !buildings.length ? '이용할 수 있는 건물이 없습니다' : '예약 현황 확인 중…'}</span>
          {day.asOf && <button type="button" className="booking-refresh" disabled={day.busy} onClick={day.reload}>{day.busy ? '확인 중…' : `${minuteLabel(Math.floor(minuteOf(day.asOf, todaySeoul(Date.parse(day.asOf)))))} 기준 · 새로고침`}</button>}
        </div>}
        {!day.rows && !error && buildings.length > 0 && <div className="booking-skeleton" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <i key={index} />)}</div>}
        {day.rows && !finding && (shown.length
          ? phone
            ? <PhoneTimeline rows={shown} date={date} version={day.asOf} now={now} selection={selection} onSelect={select} onSpace={openSpace} onReservation={openDetail} />
            : <DayTimeline rows={shown} date={date} version={day.asOf} now={now} selection={selection} onSelect={select} onSpace={openSpace} onReservation={openDetail} />
          : <div className="empty-note"><p>{rows.length ? '조건에 맞는 공간이 없습니다.' : '이 건물에는 아직 이용할 수 있는 공간이 없습니다.'}</p>
            {filtered && <Button className="button--secondary" onClick={() => change({ capacity: '', type: '', floorId: '', now: '' })}>조건 지우기</Button>}</div>)}
        {day.rows && finding && <FinderResults rows={rows} date={date} query={query} now={now} selection={selection}
          onSelect={(row, minute, source) => select(row, minute, source, query.duration)} onSpace={(row, source) => openSpace(row.space, source)}
          onMove={(row, minute, source) => { if (!free()) return; change({ start: String(minute) }); select(row, minute, source, query.duration); }} />}
      </div>
      {!sheet && <aside className="booking-side" aria-label="예약하기">
        {form || success || <div className="booking-empty">
          <Icon name="calendar" size={28} />
          <p>{finding ? '카드에서 공간을 고르면' : '빈 칸을 누르면'}<br />여기에서 바로 예약합니다.</p>
        </div>}
      </aside>}
    </div>

    {sheet && form && <BookingSheet returnFocus={trigger} onCancel={() => { if (lock === 'busy') return; if (isDirty(draft) || lock === 'uncertain') setWarned(true); else close(); }}>{form}</BookingSheet>}
    {detail && <ReservationDetailDialog key={detail.id} reservationId={detail.id} returnFocus={detail.trigger} fallbackFocus={heading.current}
      onClose={() => setDetail(null)} onChanged={day.reload} onUnavailable={day.reload} />}
    {space && <SpaceDetailDialog key={space.space.id} space={space.space} returnFocus={space.trigger} onClose={() => setSpace(null)}
      onSpace={latest => setSpace(previous => previous && { ...previous, space: { ...previous.space, ...latest } })} />}
  </section>;
}
