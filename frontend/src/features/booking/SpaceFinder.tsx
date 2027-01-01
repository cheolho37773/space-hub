import { useState, type ReactNode } from 'react';
import { Button } from '../../shared/ui/Button.tsx';
import type { Building } from '../buildings/buildings.ts';
import { minuteLabel } from '../buildings/reservation.ts';
import { amenityNames, spaceTypes } from '../buildings/spaces.ts';
import type { TimetableRow } from '../buildings/timetable.ts';
import { dateLabel, DURATIONS, durationLabel, findSpaces, freeUntil, searchStarts, type FindQuery } from './booking.ts';
import { SpaceCover } from './SpaceCover.tsx';
import type { Selection } from './DayTimeline.tsx';

export const CAPACITIES = [2, 4, 6, 8, 10, 20];

export function Select({ id, label, value, disabled, onChange, options }: {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
  options: [string, string][];
}) {
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <select id={id} value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </div>;
}

export const typeOptions: [string, string][] = [['', '모든 유형'], ...Object.entries(spaceTypes) as [string, string][]];
export const capacityOptions: [string, string][] = [['', '인원 제한 없음'], ...CAPACITIES.map(count => [String(count), `${count}명 이상`] as [string, string])];

function rangeLabel({ start, duration }: FindQuery): string {
  return `${minuteLabel(start)}~${start + duration === 1440 ? '24:00' : minuteLabel(start + duration)}`;
}

// The conditions live in the address, so a search can be shared and survives a reload.
export function FinderForm({ compact, query, within, buildings, date, now, children, onChange }: {
  compact: boolean;
  query: FindQuery;
  within: string;
  buildings: Building[];
  date: string;
  now: number;
  children: ReactNode;
  onChange: (changes: Record<string, string>) => void;
}) {
  const starts = searchStarts(date, query.duration, now);
  const [open, setOpen] = useState(false);
  const extras = [query.capacity > 1 ? `${query.capacity}명 이상` : '', query.type ? spaceTypes[query.type as keyof typeof spaceTypes] : '',
    buildings.find(building => building.id === within)?.name ?? '모든 건물', query.amenities.length ? `설비 ${query.amenities.length}개` : ''].filter(Boolean);

  return <form className="finder-form" aria-label="빈 곳 찾기 조건" onSubmit={event => event.preventDefault()}>
    {compact && <button type="button" className="finder-summary" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span><strong>{dateLabel(date)} {rangeLabel(query)}</strong>{extras.join(' · ')}</span>
      <em>{open ? '접기' : '조건 바꾸기'}</em>
    </button>}
    {(!compact || open) && <><div className="finder-fields">
      {children}
      <Select id="find-start" label="시작" value={String(query.start)} onChange={start => onChange({ start })} options={[
        ...(starts.includes(query.start) ? [] : [[String(query.start), `${minuteLabel(query.start)} · 지난 시간`] as [string, string]]),
        ...starts.map(minute => [String(minute), minuteLabel(minute)] as [string, string])
      ]} />
      <Select id="find-duration" label="이용 시간" value={String(query.duration)} onChange={duration => onChange({ duration })}
        options={DURATIONS.map(minutes => [String(minutes), durationLabel(minutes)])} />
      <Select id="find-capacity" label="인원" value={query.capacity > 1 ? String(query.capacity) : ''} onChange={capacity => onChange({ capacity })} options={capacityOptions} />
      <Select id="find-type" label="유형" value={query.type} onChange={type => onChange({ type })} options={typeOptions} />
      <Select id="find-building" label="건물" value={within} onChange={value => onChange({ within: value })}
        options={[['', '모든 건물'], ...buildings.map(building => [building.id, building.name] as [string, string])]} />
    </div>
    <div className="chips" role="group" aria-label="필요한 설비">
      {Object.entries(amenityNames).map(([code, name]) => {
        const on = query.amenities.includes(code);
        return <button key={code} type="button" className="chip" aria-pressed={on} onClick={() => onChange({
          amenities: (on ? query.amenities.filter(item => item !== code) : [...query.amenities, code]).join(',')
        })}>{name}</button>;
      })}
    </div></>}
  </form>;
}

function untilText(row: TimetableRow, date: string, minute: number): string {
  const until = freeUntil(row, date, minute);
  if (!until) return '';
  return until.booked ? `${minuteLabel(until.minute)}까지 비어 있음` : '이후 예약 없음';
}

export function FinderResults({ rows, date, query, now, selection, onSelect, onSpace, onMove }: {
  rows: TimetableRow[];
  date: string;
  query: FindQuery;
  now: number;
  selection: Selection | null;
  onSelect: (row: TimetableRow, minute: number, trigger: HTMLElement) => void;
  onSpace: (row: TimetableRow, trigger: HTMLElement) => void;
  onMove: (row: TimetableRow, minute: number, trigger: HTMLElement) => void;
}) {
  const { open, near } = findSpaces(rows, date, query, now);
  const time = rangeLabel(query);

  return <>
    <h2 className="finder-title" role="status">{open.length ? `${time}에 비어 있는 곳 ${open.length}` : `${time}에 조건에 맞는 빈 곳이 없습니다`}</h2>
    {open.length > 0 && <div className="finder-cards">
      {open.map(row => {
        const on = selection?.spaceId === row.space.id;
        return <article className="finder-card" data-selected={on} key={row.space.id}>
          <SpaceCover space={row.space} />
          <div className="finder-card__body">
            <div className="finder-card__name"><h3>{row.space.name}</h3><strong>{row.space.capacity}명</strong></div>
            <p>{row.space.buildingName} {row.space.floorName}<br />{row.space.amenities.map(item => item.name).join(' · ') || '등록된 설비 없음'}</p>
            <p className="free-text">{untilText(row, date, query.start)}</p>
            <div className="finder-card__actions">
              <Button className={on ? '' : 'button--secondary'} aria-pressed={on} aria-label={`${row.space.name} ${on ? '선택됨' : '선택'}`}
                onClick={event => onSelect(row, query.start, event.currentTarget)}>{on ? '선택됨' : '선택'}</Button>
              <Button className="button--ghost" aria-haspopup="dialog" aria-label={`${row.space.name} 자세히`} onClick={event => onSpace(row, event.currentTarget)}>자세히</Button>
            </div>
          </div>
        </article>;
      })}
    </div>}
    {near.length > 0 && <section className="finder-near" aria-label="다른 시간에 가능한 곳">
      <h2>시간을 조금 옮기면 가능한 곳</h2>
      <ul>{near.slice(0, 5).map(({ row, start }) => <li key={row.space.id}>
        <div><strong>{row.space.name}</strong><span>{row.space.buildingName} {row.space.floorName} · {row.space.capacity}명</span></div>
        <Button className="button--secondary" aria-label={`${row.space.name} ${minuteLabel(start)} 시작으로 바꾸기`} onClick={event => onMove(row, start, event.currentTarget)}>{minuteLabel(start)}로 바꾸기</Button>
      </li>)}</ul>
    </section>}
    {!open.length && !near.length && <p className="empty-note">인원이나 설비 조건을 줄이거나 다른 날짜를 골라 보세요.</p>}
  </>;
}
