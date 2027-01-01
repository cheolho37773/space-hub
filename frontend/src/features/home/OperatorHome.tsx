import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../shared/ui/Button.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { dateLabel, minuteOf } from '../booking/booking.ts';
import { useBuildings, useClock, useDay } from '../booking/useBookingData.ts';
import { todaySeoul } from '../buildings/discovery.ts';
import { intervalLabel } from '../buildings/timetable.ts';
import { minuteLabel } from '../buildings/reservation.ts';
import { loadWaiting, reviewMessage, type AdminApplication, type Page } from '../membership/review.ts';
import { hoursLabel, operatorToday, waitingLabel } from './operator-home.ts';

const SHOWN = 6;

function useWaiting(identity: string) {
  const { controller } = useAuth();
  const [state, setState] = useState<{ page: Page<AdminApplication> | null; error: string }>({ page: null, error: '' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const run = new AbortController();
    loadWaiting(run.signal).then(
      page => { if (!run.signal.aborted) setState({ page, error: '' }); },
      error => {
        if (run.signal.aborted) return;
        setState({ page: null, error: reviewMessage(error) });
        if (error instanceof AuthError && [401, 403].includes(error.status)) void controller.refresh(true);
      }
    );
    return () => run.abort();
  }, [identity, revision]);

  return { ...state, reload: () => setRevision(value => value + 1) };
}

export function OperatorHome() {
  const { auth } = useAuth();
  const identity = `${auth?.user?.id}:${auth?.access}:${auth?.csrfToken}`;
  const now = useClock(), today = todaySeoul(now);
  const waiting = useWaiting(identity);
  const list = useBuildings(identity, true);
  const day = useDay(identity, true, today, (list.buildings ?? []).map(building => building.id));
  const { blocks, coming, usage } = operatorToday(day.rows ?? [], now);
  const error = list.error || day.error;
  const ready = Boolean(day.rows) || list.buildings?.length === 0;
  const people = waiting.page?.items ?? [];
  const many = (list.buildings?.length ?? 0) > 1;
  const place = (item: { space: { buildingName: string; floorName: string } }) => `${many ? `${item.space.buildingName} ` : ''}${item.space.floorName}`;

  return <div className="page operator-home">
    <header className="operator-head"><h1>오늘 할 일</h1><p>{dateLabel(today)}</p></header>

    <ul className="operator-tasks" aria-label="처리할 일">
      {people.length > 0 && <li>
        <div><strong>{waitingLabel(people.length, Boolean(waiting.page?.nextCursor))}</strong>
          <span>{people.slice(0, 2).map(item => `${item.snapshot.name}${item.snapshot.department ? ` · ${item.snapshot.department}` : ''}`).join(', ')}{people.length > 2 ? ' 외' : ''}</span></div>
        <Link className="button" to="/admin/membership-applications">심사하기</Link>
      </li>}
      {waiting.error && <li role="alert"><div><strong>가입 신청을 확인하지 못했습니다</strong><span>{waiting.error}</span></div><Button className="button--secondary" onClick={waiting.reload}>다시 시도</Button></li>}
      {blocks.slice(0, 3).map(item => <li key={`${item.space.id}:${item.range.startAt}`}>
        <div><strong>{item.space.name} {Date.parse(item.range.startAt) <= now ? '점검 중입니다' : `점검이 ${minuteLabel(minuteOf(item.range.startAt, today))}에 시작됩니다`}</strong>
          <span>{place(item)} · {intervalLabel(item.range, today)}</span></div>
        <Link className="button button--secondary" to={`/admin/space-blocks?buildingId=${item.space.buildingId}`} aria-label={`${item.space.name} 차단 보기`}>차단 보기</Link>
      </li>)}
      {blocks.length > 3 && <li><div><span>오늘 점검이 {blocks.length - 3}건 더 있습니다.</span></div><Link className="button button--secondary" to="/admin/space-blocks">모두 보기</Link></li>}
      {ready && waiting.page && !people.length && !blocks.length && <li><div><strong>지금 처리할 일이 없습니다</strong><span>새 가입 신청이나 오늘 점검이 생기면 여기에 나옵니다.</span></div></li>}
      {!error && !waiting.error && !(ready && waiting.page) && <li><div role="status"><span>확인 중…</span></div></li>}
    </ul>

    {error && <div className="booking-error" role="alert"><p>{error}</p><Button onClick={() => (list.error ? list.retry() : day.reload())}>다시 시도</Button></div>}
    {ready && !error && <div className="home-columns">
      <section className="home-section" aria-labelledby="usage">
        <div className="home-section__head"><h2 id="usage">오늘 공간별 예약 시간</h2><Link to="/timetable">예약 현황 보기</Link></div>
        {usage.length
          ? <ul className="usage">{usage.slice(0, SHOWN + 2).map(item => <li key={item.space.id}>
            <div><strong>{item.space.name}</strong><span>{place(item)}</span></div>
            <i aria-hidden="true"><b style={{ width: `${Math.min(100, item.booked / Math.max(item.open, item.booked) * 100)}%` }} /></i>
            <span>{hoursLabel(item.booked)}</span>
          </li>)}</ul>
          : <p className="home-note">오늘 예약이 없습니다.</p>}
      </section>
      <section className="home-section" aria-labelledby="coming">
        <div className="home-section__head"><h2 id="coming">곧 시작하는 예약</h2><Link to="/admin/reservations">예약 관리</Link></div>
        {coming.length
          ? <ul>{coming.slice(0, SHOWN).map(item => <li key={`${item.space.id}:${item.range.startAt}`}>
            <time dateTime={item.range.startAt}>{minuteLabel(minuteOf(item.range.startAt, today))}</time>
            <div><strong>{item.space.name}</strong><span>{place(item)} · {intervalLabel(item.range, today).split('~')[1]}까지</span></div>
          </li>)}</ul>
          : <p className="home-note">오늘 남은 예약이 없습니다.</p>}
      </section>
    </div>}
  </div>;
}
