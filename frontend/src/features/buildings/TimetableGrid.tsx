import { useEffect, useState } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { todaySeoul, type DiscoverySpace } from './discovery.ts';
import { dayStart, intervalLabel, layoutBusy, outsideRanges, type TimetablePage, type TimeRange } from './timetable.ts';
import { freeSlots, minuteLabel } from './reservation.ts';
import { spaceTypes } from './spaces.ts';
import { useTimetableSlotHint } from './TimetableSlotHint.tsx';
const kindNames = { RESERVED: '예약됨', BLOCKED: '점검·공사' };
const position = (row: TimeRange, date: string) => ({ top: (Date.parse(row.startAt) - dayStart(date)) / 60000, height: (Date.parse(row.endAt) - Date.parse(row.startAt)) / 60000 });
export type TimetableScrollMemory = { key: string; top: number; left: number };
type Props = { page: TimetablePage; queryKey: string; scrollNode: { current: HTMLDivElement | null }; scrollMemory: { current: TimetableScrollMemory | null }; onSpace: (space: DiscoverySpace, trigger: HTMLButtonElement) => void; onReservation?: (id: string, trigger: HTMLButtonElement) => void; onReserve?: (space: DiscoverySpace, minute: number, trigger: HTMLButtonElement) => void };
export function TimetableGrid({ page, queryKey, scrollNode, scrollMemory, onSpace, onReserve, onReservation }: Props) {
  const scroll = scrollNode;
  const [clock, setClock] = useState(Date.now());
  const [mobileSpace, setMobileSpace] = useState('');
  const slotHint = useTimetableSlotHint(page.date, queryKey + page.asOf, clock);
  const today = page.date === todaySeoul();
  const minute = (clock - dayStart(page.date)) / 60000;
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  function remember(node: HTMLDivElement) {
    scrollMemory.current = { key: queryKey, top: node.scrollTop, left: node.scrollLeft };
  }
  useEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const saved = scrollMemory.current;
    // UI15: 처음에는 가장 이른 운영 시작 30분 전부터 보여준다(오늘은 지금 2시간 전과 비교해 늦은 쪽).
    const opens = page.items.flatMap(row => row.operatingIntervals.map(range => (Date.parse(range.startAt) - dayStart(page.date)) / 60000));
    const firstOpen = opens.length ? Math.max(0, Math.min(...opens) - 30) : 0;
    node.scrollTop = saved?.key === queryKey ? saved.top : today ? Math.max(firstOpen, minute - 120) : firstOpen;
    node.scrollLeft = saved?.key === queryKey ? saved.left : 0;
    remember(node);
    return () => { if (node.isConnected) remember(node); };
  }, [page.date, queryKey]);
  const row = page.items.find(row => row.space.id === mobileSpace) ?? page.items[0];
  function open(event: MouseEvent<HTMLButtonElement>, space: DiscoverySpace) { slotHint.dismiss(); onSpace(space, event.currentTarget); }
  return <>
    <div className="timetable-legend-row">
      <div className="timetable-legend" aria-label="예약 현황 범례"><span className="legend-open">예약 가능</span><span className="legend-reserved">예약됨</span><span className="legend-blocked">점검·공사</span><span className="legend-outside">운영 시간 외</span></div>
      <p className="auth-help">빈 30분 칸을 누르면 예약 창이 열립니다.</p>
    </div>
    <div className="timetable-desktop timetable-scroll" ref={scroll} onScroll={event => remember(event.currentTarget)} onPointerLeave={slotHint.dismiss} onKeyDown={event => { if (event.key === 'Escape') slotHint.dismiss(); }} role="region" aria-label="공간별 예약 현황" tabIndex={0}>
      <table className="timetable-table" style={{ minWidth: 64 + page.items.length * 220 }}>
        <caption className="sr-only">{page.date} 공간별 예약 현황</caption>
        <thead><tr><th className="timetable-axis-heading" scope="col">시간</th>{page.items.map((row, index) => <th key={row.space.id} scope="col" style={{ '--room-color': `var(--timetable-room-${index % 3})` } as CSSProperties}>
          <button type="button" className="timetable-room" aria-haspopup="dialog" onClick={event => open(event, row.space)}><strong>{row.space.floorName} · {row.space.name}</strong><span>{spaceTypes[row.space.type]} · {row.space.capacity}명</span></button>
        </th>)}</tr></thead>
        <tbody><tr><th scope="row" className="timetable-axis"><div>{Array.from({ length: 25 }, (_, hour) => <span key={hour} style={{ top: hour * 60 }}>{String(hour).padStart(2, '0')}:00</span>)}</div></th>
          {page.items.map((row, index) => <td key={row.space.id} style={{ '--room-color': `var(--timetable-room-${index % 3})` } as CSSProperties}><div className="timetable-day" onPointerMove={event => {
            if (event.pointerType === 'touch') return;
            if ((event.target as Element).closest('.timetable-event')) { slotHint.dismiss(); return; }
            const minute = Math.max(0, Math.min(1410, Math.floor((event.clientY - event.currentTarget.getBoundingClientRect().top) / 30) * 30));
            slotHint.show(row, minute, event.clientX, event.clientY);
          }}>
            {row.operatingIntervals.map((range, i) => <div key={i} className="timetable-open" style={position(range, page.date)} />)}
            <div className="timetable-lines" aria-hidden="true" />
            {slotHint.hint?.spaceId === row.space.id && <div className="timetable-hint-slot" aria-hidden="true" style={{ top: slotHint.hint.minute }} />}
            {onReserve && freeSlots(row, page.date, clock).map(minute => <button key={minute} type="button" className="timetable-reserve-slot"
              style={{ top: minute }} aria-describedby={slotHint.describedBy(row.space.id, minute)} onFocus={event => { const rect = event.currentTarget.getBoundingClientRect(); slotHint.show(row, minute, rect.left + rect.width / 2, rect.bottom, true, event.currentTarget); }} onBlur={slotHint.dismiss} aria-haspopup="dialog" aria-label={`${row.space.name} ${page.date} ${minuteLabel(minute)} 예약`}
              onClick={event => { slotHint.dismiss(); if (freeSlots(row, page.date, Date.now()).includes(minute)) onReserve(row.space, minute, event.currentTarget); }}><span className="sr-only">{minuteLabel(minute)} 예약</span></button>)}
            {layoutBusy(row.busyIntervals).map(range => {
              const readable = range.kind === 'RESERVED' && range.reservationId && onReservation
                && (range.detailAccess === 'FULL' || range.detailAccess === 'SUMMARY');
              const props = {
                className: `timetable-event timetable-event--${range.kind.toLowerCase()}${position(range, page.date).height <= 30 ? ' timetable-event--short' : ''}${position(range, page.date).height < 18 ? ' timetable-event--tiny' : ''}`,
                title: `${kindNames[range.kind]} ${intervalLabel(range, page.date)}`,
                'aria-label': `${row.space.name} ${kindNames[range.kind]} ${intervalLabel(range, page.date)}${readable ? ' 예약 상세 보기' : ''}`,
                style: { ...position(range, page.date), left: `calc(${range.lane / range.lanes * 100}% + 4px)`, width: `calc(${100 / range.lanes}% - 8px)` },
              };
              const content = <><strong>{kindNames[range.kind]}</strong><span>{intervalLabel(range, page.date)}</span></>;
              return readable ? <button key={range.index} {...props} type="button" aria-haspopup="dialog"
                onClick={event => { slotHint.dismiss(); onReservation!(range.reservationId!, event.currentTarget); }}>{content}</button>
                : <div key={range.index} {...props} role="note" tabIndex={0}>{content}</div>;
            })}
            {today && minute >= 0 && minute < 1440 && <div className="timetable-now" style={{ top: minute }} aria-label="현재 시각" />}
          </div></td>)}
        </tr></tbody>
      </table>
    </div>
    {slotHint.tooltip}
    <div className="timetable-mobile">
      <div className="field"><label htmlFor="timetable-mobile-space">공간 선택</label><select id="timetable-mobile-space" value={row?.space.id ?? ''} onChange={event => setMobileSpace(event.target.value)}>{page.items.map(row => <option key={row.space.id} value={row.space.id}>{row.space.floorName} · {row.space.name}</option>)}</select></div>
      {row && <article className="auth-card timetable-mobile-card"><button type="button" className="button button--secondary" aria-haspopup="dialog" onClick={event => open(event, row.space)}>{row.space.name} 상세 보기</button>
        <h3>예약·점검·공사</h3>{row.busyIntervals.length ? <ul>{row.busyIntervals.map((range, i) => <li key={i}>{range.reservationId && onReservation && (range.detailAccess === 'FULL' || range.detailAccess === 'SUMMARY')
          ? <button type="button" className="button button--secondary timetable-mobile-detail" aria-haspopup="dialog" onClick={event => { slotHint.dismiss(); onReservation(range.reservationId!, event.currentTarget); }}>{kindNames[range.kind]} · {intervalLabel(range, page.date)} · 상세 보기</button>
          : <>{kindNames[range.kind]} · {intervalLabel(range, page.date)}</>}</li>)}</ul> : <p>등록된 예약이 없습니다.</p>}
        <h3>예약 가능 시간</h3>{row.unoccupiedIntervals.length ? <ul>{row.unoccupiedIntervals.map((range, i) => <li key={i}>{intervalLabel(range, page.date)}</li>)}</ul> : <p>운영 시간 내 예약 가능한 시간이 없습니다.</p>}
        {onReserve && <div className="timetable-mobile-reserve"><h3>시간을 눌러 예약</h3>{freeSlots(row, page.date, clock).map(minute => <button key={minute} type="button" className="button button--secondary" aria-haspopup="dialog" aria-label={`${minuteLabel(minute)} 이 시간 예약`} onClick={event => { if (freeSlots(row, page.date, Date.now()).includes(minute)) onReserve(row.space, minute, event.currentTarget); }}>{minuteLabel(minute)}</button>)}</div>}
        <h3>운영 시간 외</h3><ul>{outsideRanges(row.operatingIntervals, page.date).map((range, i) => <li key={i}>{intervalLabel(range, page.date)}</li>)}</ul>
      </article>}
    </div>
  </>;
}
