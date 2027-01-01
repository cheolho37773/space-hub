import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react';
import type { DiscoverySpace } from '../buildings/discovery.ts';
import { freeSlots, minuteLabel } from '../buildings/reservation.ts';
import { spaceTypes } from '../buildings/spaces.ts';
import { firstVisibleMinute, intervalLabel, layoutBusy, type BusyRange, type TimetableRow } from '../buildings/timetable.ts';
import { useTimetableSlotHint } from '../buildings/TimetableSlotHint.tsx';
import { axisPercent, busyLabel, dayAxis, isFree, minuteOf, phoneItems, readable, type Axis } from './booking.ts';

export type Selection = { spaceId: string; minute: number; duration: number };
export type TimelineProps = {
  rows: TimetableRow[];
  date: string;
  version: string;
  now: number;
  selection: Selection | null;
  onSelect: (row: TimetableRow, minute: number, trigger: HTMLElement) => void;
  onSpace: (space: DiscoverySpace, trigger: HTMLElement) => void;
  onReservation: (id: string, trigger: HTMLElement) => void;
};

const tone = (range: BusyRange) => range.kind === 'BLOCKED' ? 'blocked' : range.detailAccess === 'FULL' ? 'mine' : 'reserved';
const spaceMeta = (space: DiscoverySpace) => `${space.floorName} · ${spaceTypes[space.type]} · ${space.capacity}명`;

function SpaceName({ space, onSpace }: { space: DiscoverySpace; onSpace: TimelineProps['onSpace'] }) {
  return <button type="button" className="timeline-space" aria-haspopup="dialog" onClick={event => onSpace(space, event.currentTarget)}>
    <strong>{space.name}</strong>
    <span>{spaceMeta(space)}</span>
  </button>;
}

function Entry({ range, row, date, axis, onReservation }: {
  range: ReturnType<typeof layoutBusy>[number];
  row: TimetableRow;
  date: string;
  axis: Axis;
  onReservation: TimelineProps['onReservation'];
}) {
  const from = minuteOf(range.startAt, date), to = minuteOf(range.endAt, date), minutes = to - from;
  const time = intervalLabel(range, date), label = busyLabel(range);
  const props = {
    className: `timeline-entry timeline-entry--${tone(range)}`,
    title: `${label} ${time}`,
    'aria-label': `${row.space.name} ${label} ${time}${readable(range) ? ' 예약 상세 보기' : ''}`,
    style: {
      left: axisPercent(from, axis), width: `calc(${axisPercent(axis.start + minutes, axis)} - 2px)`,
      top: `calc(8px + (100% - 16px) * ${range.lane / range.lanes})`, height: `calc((100% - 16px) / ${range.lanes})`
    }
  };
  // Half an hour is too narrow for words; the color, the title and the name still tell what it is.
  const content = minutes >= 60 && range.lanes === 1 && <>
    <strong>{label}</strong>
    <span>{minutes >= 120 ? time : minuteLabel(from)}</span>
  </>;

  return readable(range)
    ? <button type="button" aria-haspopup="dialog" {...props} onClick={event => onReservation(range.reservationId!, event.currentTarget)}>{content}</button>
    : <div role="note" tabIndex={0} {...props}>{content}</div>;
}

// Arrow keys walk through free times; Tab moves from space to space.
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const current = (event.target as HTMLElement).closest<HTMLElement>('.timeline-slot');
  const steps: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
  const step = steps[event.key];
  if (!current || !step) return;
  event.preventDefault();

  const lanes = [...event.currentTarget.querySelectorAll<HTMLElement>('.timeline-lane')]
    .map(lane => [...lane.querySelectorAll<HTMLElement>('.timeline-slot')]).filter(slots => slots.length);
  const lane = lanes.findIndex(slots => slots.includes(current));
  const target = step[1]
    ? lanes[lane]![lanes[lane]!.indexOf(current) + step[1]]
    : lanes[lane + step[0]]?.reduce((best, slot) => Math.abs(Number(slot.dataset.minute) - Number(current.dataset.minute))
      < Math.abs(Number(best.dataset.minute) - Number(current.dataset.minute)) ? slot : best);
  if (!target) return;

  target.closest('.timeline-lane')?.querySelectorAll<HTMLElement>('.timeline-slot').forEach(slot => { slot.tabIndex = slot === target ? 0 : -1; });
  target.focus();
}

export function DayTimeline({ rows, date, version, now, selection, onSelect, onSpace, onReservation }: TimelineProps) {
  const scroll = useRef<HTMLDivElement>(null);
  const axis = dayAxis(rows, date);
  const hint = useTimetableSlotHint(date, version, now);
  const minute = minuteOf(new Date(now).toISOString(), date);
  const hours = Array.from({ length: (axis.end - axis.start) / 60 }, (_, index) => axis.start + index * 60);
  const shown = `${date}:${axis.start}:${axis.end}`;

  useLayoutEffect(() => {
    const node = scroll.current;
    if (!node) return;
    const first = firstVisibleMinute({ date, items: rows }, now);
    const names = node.querySelector<HTMLElement>('.timeline-corner')?.offsetWidth ?? 0;
    node.scrollLeft = Math.max(0, (first - axis.start) / (axis.end - axis.start)) * (node.scrollWidth - names);
  }, [shown]);

  return <>
    <div className="timeline" ref={scroll} role="region" aria-label="공간별 예약 현황" tabIndex={-1} onKeyDown={moveFocus} onPointerLeave={hint.dismiss}>
      <div className="timeline-body" style={{ '--hours': hours.length } as CSSProperties}>
        <div className="timeline-head" aria-hidden="true">
          <div className="timeline-corner" />
          <div className="timeline-hours">{hours.filter((_, index) => index % 2 === 0).map(hour => <span key={hour} style={{ left: axisPercent(hour, axis) }}>{minuteLabel(hour)}</span>)}</div>
        </div>
        {rows.map(row => {
          const slots = freeSlots(row, date, now);
          const chosen = selection?.spaceId === row.space.id ? selection : null;
          const tabStop = chosen && slots.includes(chosen.minute) ? chosen.minute : slots[0];

          return <div className="timeline-row" role="group" aria-label={`${row.space.name} · ${spaceMeta(row.space)}`} key={row.space.id}>
            <SpaceName space={row.space} onSpace={onSpace} />
            <div className="timeline-lane" onPointerMove={event => {
              if (event.pointerType === 'touch') return;
              if ((event.target as Element).closest('.timeline-entry')) { hint.dismiss(); return; }
              const box = event.currentTarget.getBoundingClientRect();
              const at = axis.start + (event.clientX - box.left) / box.width * (axis.end - axis.start);
              hint.show(row, Math.max(0, Math.min(1410, Math.floor(at / 30) * 30)), event.clientX, event.clientY);
            }}>
              {row.operatingIntervals.map(range => <div key={range.startAt} className="timeline-open" style={{
                left: axisPercent(minuteOf(range.startAt, date), axis),
                right: `calc(100% - ${axisPercent(minuteOf(range.endAt, date), axis)})`
              }} />)}
              {minute > axis.start && <div className="timeline-past" style={{ width: axisPercent(minute, axis) }} />}
              <div className="timeline-lines" />
              {minute > axis.start && minute < axis.end && <div className="timeline-now" style={{ left: axisPercent(minute, axis) }} />}
              {slots.map(slot => <button key={slot} type="button" className="timeline-slot" data-minute={slot}
                tabIndex={slot === tabStop ? 0 : -1} aria-pressed={chosen?.minute === slot}
                aria-label={`${row.space.name} ${date} ${minuteLabel(slot)} 예약`} aria-describedby={hint.describedBy(row.space.id, slot)}
                style={{ left: axisPercent(slot, axis), width: axisPercent(axis.start + 30, axis) }}
                onFocus={event => { const box = event.currentTarget.getBoundingClientRect(); hint.show(row, slot, box.left, box.bottom, true, event.currentTarget); }}
                onBlur={hint.dismiss}
                onClick={event => { hint.dismiss(); onSelect(row, slot, event.currentTarget); }} />)}
              {layoutBusy(row.busyIntervals).map(range => <Entry key={range.index} range={range} row={row} date={date} axis={axis} onReservation={onReservation} />)}
              {/* Hidden once someone else has taken the time, so their entry shows instead. */}
              {chosen && isFree(row, date, chosen.minute, 30, now) && <div className="timeline-choice" aria-hidden="true" style={{
                left: axisPercent(chosen.minute, axis),
                width: `calc(${axisPercent(Math.min(chosen.minute + chosen.duration, axis.end), axis)} - ${axisPercent(chosen.minute, axis)} - 2px)`
              }}>{chosen.duration >= 60 && <><strong>선택</strong><span>{minuteLabel(chosen.minute)}</span></>}</div>}
              {!row.operatingIntervals.length && <p className="timeline-closed">운영하지 않는 날입니다</p>}
            </div>
          </div>;
        })}
      </div>
    </div>
    {hint.tooltip}
    <div className="timeline-legend" aria-label="예약 현황 범례">
      <span>빈 칸을 누르면 바로 선택됩니다</span>
      <span className="timeline-key timeline-key--mine">내 예약</span>
      <span className="timeline-key timeline-key--reserved">예약됨</span>
      <span className="timeline-key timeline-key--blocked">점검·공사</span>
      <span className="timeline-key timeline-key--closed">운영 시간 외</span>
    </div>
  </>;
}

function PhoneSlots({ row, date, now, selection, onSelect, onReservation }: Omit<TimelineProps, 'rows' | 'version' | 'onSpace'> & { row: TimetableRow }) {
  const strip = useRef<HTMLDivElement>(null);
  const items = phoneItems(row, date, now);
  const chosen = selection?.spaceId === row.space.id ? selection : null;

  useEffect(() => { strip.current?.scrollTo(0, 0); }, [date]);

  const note = !row.operatingIntervals.length ? '운영하지 않는 날입니다.' : items.some(item => item.kind === 'slot') ? '' : '이날은 더 예약할 수 없습니다.';

  return <>
    {note && <p className="phone-note">{note}</p>}
    {items.length > 0 && <div className="phone-slots" ref={strip}>
      {items.map(item => {
        if (item.kind === 'slot') {
          const on = Boolean(chosen && item.minute >= chosen.minute && item.minute < chosen.minute + chosen.duration);
          return <button key={item.minute} type="button" className="phone-slot" aria-pressed={on} aria-haspopup="dialog"
            aria-label={`${row.space.name} ${date} ${minuteLabel(item.minute)} 예약`}
            onClick={event => onSelect(row, item.minute, event.currentTarget)}>{minuteLabel(item.minute)}</button>;
        }
        const text = `${busyLabel(item.range)} ${intervalLabel(item.range, date)}`;
        const className = `phone-entry phone-entry--${tone(item.range)}`;
        return readable(item.range)
          ? <button key={`busy-${item.minute}`} type="button" className={className} aria-haspopup="dialog" aria-label={`${row.space.name} ${text} 예약 상세 보기`}
            onClick={event => onReservation(item.range.reservationId!, event.currentTarget)}>{text}</button>
          : <span key={`busy-${item.minute}`} className={className}>{text}</span>;
      })}
    </div>}
  </>;
}

export function PhoneTimeline({ rows, onSpace, ...rest }: TimelineProps) {
  return <div className="phone-timeline">
    {rows.map(row => <section key={row.space.id} aria-label={row.space.name}>
      <SpaceName space={row.space} onSpace={onSpace} />
      <PhoneSlots row={row} {...rest} />
    </section>)}
  </div>;
}
