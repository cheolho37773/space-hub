import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '../../shared/ui/Button.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { clockRange, dayHeading, itemStatus, loadMyPage, myMessage, untilStart, type MyItem } from '../buildings/my-reservations.ts';
import { ReservationActions } from '../buildings/ReservationActions.tsx';
import { todaySeoul } from '../buildings/discovery.ts';
import { spaceTypes } from '../buildings/spaces.ts';
import { bookingLink, statusNow } from '../booking/booking.ts';
import { lastBuilding, rememberBuilding, useBuildings, useClock, useDay } from '../booking/useBookingData.ts';

const SHOWN = 5;

function useUpcoming(identity: string) {
  const { controller } = useAuth();
  const [state, setState] = useState<{ items: MyItem[] | null; error: string }>({ items: null, error: '' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const run = new AbortController();
    loadMyPage('upcoming', 'all', null, run.signal).then(
      page => { if (!run.signal.aborted) setState({ items: page.items, error: '' }); },
      error => {
        if (run.signal.aborted) return;
        setState({ items: null, error: myMessage(error) });
        if (error instanceof AuthError && [401, 403].includes(error.status)) void controller.refresh(true);
      }
    );
    return () => run.abort();
  }, [identity, revision]);

  return { ...state, reload: () => setRevision(value => value + 1) };
}

function NextReservation({ item, now, onChanged }: { item: MyItem; now: number; onChanged: (notice: string) => void }) {
  const running = itemStatus(item, now) === '진행 중';

  return <section className="next-reservation" aria-label="내 다음 예약">
    <div>
      <p>{running ? '지금 이용 중' : `내 다음 예약 · ${untilStart(item.startAt, now)}`}</p>
      <h2><Link to={`/reservations/${item.id}`}>{clockRange(item)} {item.space.name}</Link></h2>
      <p>{item.title || '제목 없음'} · {item.building.name} {item.floor.name}{item.role === 'PARTICIPANT' ? ' · 참석자로 등록됨' : ''}</p>
    </div>
    {item.editable && <ReservationActions id={item.id} title={item.title} onChanged={onChanged} />}
  </section>;
}

function FreeNow({ identity, now }: { identity: string; now: number }) {
  const list = useBuildings(identity, true);
  const [chosen, setChosen] = useState(lastBuilding);
  const buildings = list.buildings ?? [];
  const building = buildings.find(item => item.id === chosen) ?? buildings[0];
  const day = useDay(identity, true, todaySeoul(now), building ? [building.id] : []);
  const free = (day.rows ?? []).map(row => ({ row, status: statusNow(row, now) })).filter(item => item.status.free);
  const error = list.error || day.error;

  return <section className="home-section" aria-labelledby="free-now">
    <div className="home-section__head">
      <h2 id="free-now">지금 비어 있는 곳</h2>
      {buildings.length > 1 && <select aria-label="건물" value={building?.id} onChange={event => { setChosen(event.target.value); rememberBuilding(event.target.value); }}>
        {buildings.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>}
      <Link to={building ? `/timetable?buildingId=${building.id}` : '/timetable'}>전체 현황 보기</Link>
    </div>
    {error
      ? <div className="home-note" role="alert"><p>{error}</p><Button className="button--secondary" onClick={() => (list.error ? list.retry() : day.reload())}>다시 시도</Button></div>
      : !day.rows
        ? <p className="home-note" role="status">{list.buildings && !buildings.length ? '이용할 수 있는 건물이 없습니다.' : '확인 중…'}</p>
        : !free.length
          ? <div className="home-note"><p>지금은 비어 있는 곳이 없습니다.</p><Link className="button button--secondary" to="/timetable?view=find">다른 시간 찾기</Link></div>
          : <ul>{free.slice(0, SHOWN).map(({ row, status }) => <li key={row.space.id}>
            <div><strong>{row.space.name}</strong><span>{row.space.floorName} · {spaceTypes[row.space.type]} · {row.space.capacity}명</span></div>
            <span className="free-text">{status.text.split(' · ')[1] ?? '이후 예약 없음'}</span>
            <Link className="button button--secondary" to={bookingLink(row.space)} aria-label={`${row.space.name} 예약하기`}>예약</Link>
          </li>)}</ul>}
  </section>;
}

export function MemberHome() {
  const { auth } = useAuth();
  const identity = `${auth?.user?.id}:${auth?.access}:${auth?.csrfToken}`;
  const now = useClock();
  const mine = useUpcoming(identity);
  const [notice, setNotice] = useState('');
  const changed = (text: string) => { setNotice(text); mine.reload(); };
  const items = (mine.items ?? []).filter(item => Date.parse(item.endAt) > now);
  const [next, ...rest] = items;

  return <div className="page member-home">
    <h1>안녕하세요, {auth?.user?.name}님</h1>
    {notice && <p className="home-notice" role="status">{notice}</p>}
    {next
      ? <NextReservation item={next} now={now} onChanged={changed} />
      : <section className="next-reservation next-reservation--empty" aria-label="내 다음 예약" role={mine.error ? 'alert' : 'status'}>
        <div><h2>{mine.error ? '내 예약을 불러오지 못했습니다' : mine.items ? '예정된 예약이 없습니다' : '내 예약 확인 중…'}</h2>
          <p>{mine.error || (mine.items ? '시간과 인원을 고르면 비어 있는 공간만 보여 드립니다.' : '')}</p></div>
        {mine.error ? <Button onClick={mine.reload}>다시 시도</Button> : mine.items && <Link className="button" to="/timetable?view=find">빈 곳 찾기</Link>}
      </section>}
    <div className="home-columns">
      <FreeNow identity={identity} now={now} />
      <section className="home-section" aria-labelledby="coming">
        <div className="home-section__head"><h2 id="coming">그다음 예약</h2><Link to="/my-reservations">내 예약 모두 보기</Link></div>
        {rest.length
          ? <ul>{rest.slice(0, SHOWN).map(item => <li key={item.id}>
            <div><strong><Link to={`/reservations/${item.id}`}>{item.title || '제목 없음'}</Link></strong><span>{dayHeading(item.startAt, now)} {clockRange(item)} · {item.space.name}</span></div>
          </li>)}</ul>
          : <p className="home-note">{mine.items ? '더 예정된 예약이 없습니다.' : mine.error ? '' : '확인 중…'}</p>}
      </section>
    </div>
  </div>;
}
