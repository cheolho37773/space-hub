import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Button } from '../../shared/ui/Button.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { axisPercent, bookingLink, busyLabel, dateLabel, dayAxis, minuteOf, statusNow } from '../booking/booking.ts';
import { SpaceCover } from '../booking/SpaceCover.tsx';
import { lastBuilding, rememberBuilding, useBuildings, useClock, useDay, useMedia } from '../booking/useBookingData.ts';
import { canReadBuildings, type Building } from '../buildings/buildings.ts';
import { discoveryRequest, todaySeoul, type DiscoverySpace } from '../buildings/discovery.ts';
import { loadUpcomingClosures, parseOperatingPolicy, shiftOperatingMonth, type OperatingTarget } from '../buildings/operating.ts';
import { effectiveWeeklyWindows, groupedWeeklyHours } from '../buildings/OperatingHours.tsx';
import { minuteLabel } from '../buildings/reservation.ts';
import { SpaceDetailDialog } from '../buildings/SpaceDetailDialog.tsx';
import { spaceTypes } from '../buildings/spaces.ts';
import { intervalLabel, type TimetableRow } from '../buildings/timetable.ts';

const TABS = 5;

type Opening = { hours: string[]; closed: string | null };

async function loadOpening(building: Building, today: string, signal: AbortSignal): Promise<Opening> {
  const target: OperatingTarget = { scope: 'BUILDING', buildingId: building.id, targetId: building.id };
  const policy = parseOperatingPolicy(await discoveryRequest(`/api/buildings/${building.id}/operating-policy`, signal), target);
  const month = today.slice(0, 7);
  const closures = (await Promise.all([month, shiftOperatingMonth(month, 1)].map(item => loadUpcomingClosures(target, false, policy, item, signal)))).flat();
  return {
    hours: groupedWeeklyHours(effectiveWeeklyWindows(policy)).map(group => `${group.label} ${group.hours === '00:00~24:00' ? '24시간' : group.hours}`),
    closed: closures[0]?.date ?? null
  };
}

function useOpening(identity: string, building: Building | undefined, today: string) {
  const { controller } = useAuth();
  const [state, setState] = useState<{ key: string; opening: Opening | null; failed: boolean }>({ key: '', opening: null, failed: false });
  const key = `${identity}:${building?.id}:${today}`;

  useEffect(() => {
    if (!building) return;
    const run = new AbortController();
    loadOpening(building, today, run.signal).then(
      opening => { if (!run.signal.aborted) setState({ key, opening, failed: false }); },
      error => {
        if (run.signal.aborted) return;
        setState({ key, opening: null, failed: true });
        if (error instanceof AuthError && [401, 403].includes(error.status)) void controller.refresh(true);
      }
    );
    return () => run.abort();
  }, [key]);

  return state.key === key ? state : { opening: null, failed: false };
}

function Facts({ building, opening, failed }: { building: Building; opening: Opening | null; failed: boolean }) {
  const waiting = failed ? '지금 확인할 수 없습니다' : '확인 중…';

  return <dl className="guide-facts">
    <div><dt>주소</dt><dd>{building.address || '등록된 주소가 없습니다'}</dd></div>
    <div><dt>찾아오는 길</dt><dd className="guide-text">{building.locationGuide || '등록된 안내가 없습니다'}</dd></div>
    <div><dt>운영 시간</dt><dd>{opening ? opening.hours.map(line => <span key={line}>{line}</span>) : waiting}</dd></div>
    <div><dt>다가오는 휴무</dt><dd>{opening ? opening.closed ? dateLabel(opening.closed) : '다음 달까지 없습니다' : waiting}</dd></div>
  </dl>;
}

function SpaceInfo({ row, now, inline, onDetail }: { row: TimetableRow; now: number; inline: boolean; onDetail: (space: DiscoverySpace, trigger: HTMLElement) => void }) {
  const { space } = row;
  const node = useRef<HTMLDivElement>(null);
  const date = todaySeoul(now), axis = dayAxis([row], date), status = statusNow(row, now), minute = minuteOf(new Date(now).toISOString(), date);

  // On narrow screens it opens under its floor, which can be below the fold.
  useEffect(() => { if (inline) node.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [space.id, inline]);

  return <div className="space-info" ref={node}>
    <SpaceCover space={space} key={space.id} />
    <div className="space-info__body">
      <div>
        <h3>{space.name}</h3>
        <p>{space.floorName} · {spaceTypes[space.type]} · 최대 {space.capacity}명</p>
      </div>
      <p className={status.free ? 'free-text' : 'busy-text'}>{status.text}</p>
      {row.operatingIntervals.length > 0 && <div>
        <div className="space-day" role="img" aria-label={row.busyIntervals.length ? `오늘 ${row.busyIntervals.map(range => `${busyLabel(range)} ${intervalLabel(range, date)}`).join(', ')}` : '오늘 예약이 없습니다'}>
          {row.busyIntervals.map((range, index) => <i key={index} data-kind={range.kind} style={{
            left: axisPercent(minuteOf(range.startAt, date), axis), right: `calc(100% - ${axisPercent(minuteOf(range.endAt, date), axis)})`
          }} />)}
          {minute > axis.start && minute < axis.end && <b style={{ left: axisPercent(minute, axis) }} />}
        </div>
        <div className="space-day__ends" aria-hidden="true"><span>{minuteLabel(axis.start)}</span><span>오늘 예약</span><span>{axis.end === 1440 ? '24:00' : minuteLabel(axis.end)}</span></div>
      </div>}
      <dl>
        <div><dt>설비</dt><dd>{space.amenities.map(item => item.name).join(', ') || '등록된 설비 없음'}</dd></div>
        {space.guide && <div><dt>안내</dt><dd className="guide-text">{space.guide}</dd></div>}
      </dl>
      <div className="space-info__actions">
        <Link className="button" to={bookingLink(space)}>이 공간 예약하기</Link>
        <Button className="button--ghost" aria-haspopup="dialog" onClick={event => onDetail(space, event.currentTarget)}>사진·운영 시간 더 보기</Button>
      </div>
    </div>
  </div>;
}

export function BuildingGuide() {
  const { auth, logoutUncertain } = useAuth();
  const allowed = canReadBuildings(auth) && !logoutUncertain;
  if (!allowed) return <section className="page"><h1>건물 안내</h1><p>승인된 회원만 건물 안내를 볼 수 있습니다.</p></section>;

  const identity = `${auth?.user?.id}:${auth?.access}:${auth?.user?.role}:${auth?.csrfToken}`;
  return <Guide key={identity} identity={identity} />;
}

function Guide({ identity }: { identity: string }) {
  const [params, setParams] = useSearchParams();
  const now = useClock(), today = todaySeoul(now);
  const narrow = useMedia('(max-width: 1100px)');
  const list = useBuildings(identity, true);
  const buildings = list.buildings ?? [];
  const wanted = params.get('buildingId') ?? lastBuilding();
  const building = buildings.find(item => item.id === wanted) ?? buildings[0];
  const day = useDay(identity, true, today, building ? [building.id] : []);
  const { opening, failed } = useOpening(identity, building, today);
  const [chosen, setChosen] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ space: DiscoverySpace; trigger: HTMLElement } | null>(null);

  const rows = day.rows ?? [];
  // Top floor first, like looking at the building from outside.
  const floors = [...new Set(rows.map(row => row.space.floorId))].map(id => rows.filter(row => row.space.floorId === id)).reverse();
  const selected = rows.find(row => row.space.id === chosen) ?? (narrow ? undefined : floors[0]?.[0]);
  const error = list.error || day.error;
  const pick = (id: string) => { rememberBuilding(id); setChosen(null); setParams({ buildingId: id }, { replace: true }); };
  const info = selected && <SpaceInfo row={selected} now={now} inline={narrow} onDetail={(space, trigger) => setDetail({ space, trigger })} />;

  return <section className="page guide-page">
    <header className="guide-head">
      <h1>건물 안내</h1>
      {buildings.length > 1 && (buildings.length <= TABS
        ? <div className="segmented" role="group" aria-label="건물 선택">{buildings.map(item => <button key={item.id} type="button" aria-pressed={item.id === building?.id} onClick={() => pick(item.id)}>{item.name}</button>)}</div>
        : <div className="field"><label htmlFor="guide-building">건물</label><select id="guide-building" value={building?.id} onChange={event => pick(event.target.value)}>{buildings.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>)}
    </header>
    {error && <div className="booking-error" role="alert"><p>{error}</p><Button onClick={() => (list.error ? list.retry() : day.reload())}>다시 시도</Button></div>}
    {list.buildings && !buildings.length && <p className="empty-note">운영 중인 건물이 없습니다.</p>}
    {building && <>
      <Facts building={building} opening={opening} failed={failed} />
      <div className="guide-layout">
        <section aria-labelledby="guide-floors">
          <div className="guide-title">
            <h2 id="guide-floors">{building.name}{day.rows ? ` · 지금 ${rows.filter(row => statusNow(row, now).free).length}곳 비어 있음` : ''}</h2>
            <span>{day.rows ? rows.length ? '공간을 누르면 자세한 안내가 나옵니다' : '' : error ? '' : '층별 공간 확인 중…'}</span>
          </div>
          {day.rows && !rows.length && <p className="empty-note">아직 이용할 수 있는 공간이 없습니다.</p>}
          {floors.length > 0 && <>
            <div className="building">
              {floors.map(floor => <div className="building-floor" key={floor[0]!.space.floorId}>
                <h3>{floor[0]!.space.floorName}</h3>
                <div className="building-rooms">
                  {floor.map(row => {
                    const status = statusNow(row, now), on = selected?.space.id === row.space.id;
                    return <button key={row.space.id} type="button" className="building-room" data-free={status.free} aria-pressed={on}
                      style={{ flexGrow: Math.min(Math.max(row.space.capacity, 4), 20) }}
                      onClick={() => setChosen(on && narrow ? null : row.space.id)}>
                      <span className="building-room__name"><strong>{row.space.name}</strong><span>{row.space.capacity}명</span></span>
                      <span className="building-room__tools">{row.space.amenities.map(item => item.name).join(' · ') || spaceTypes[row.space.type]}</span>
                      <span className="building-room__status">{status.text.split(/(?<= · )/).map(part => <span key={part}>{part}</span>)}</span>
                    </button>;
                  })}
                  {narrow && selected && floor.includes(selected) && info}
                </div>
              </div>)}
            </div>
            <p className="guide-note">칸 크기는 정원에 맞춘 것으로 실제 위치와 다를 수 있습니다.</p>
          </>}
        </section>
        {!narrow && info && <aside className="guide-side" aria-label="공간 안내" aria-live="polite">{info}</aside>}
      </div>
    </>}
    {detail && <SpaceDetailDialog key={detail.space.id} space={detail.space} returnFocus={detail.trigger} onClose={() => setDetail(null)}
      onSpace={latest => setDetail(previous => previous && { ...previous, space: { ...previous.space, ...latest } })} />}
  </section>;
}
