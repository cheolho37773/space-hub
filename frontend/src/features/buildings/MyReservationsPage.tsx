import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { StatusBadge } from '../../shared/ui/Feedback.tsx';
import { ReservationActions } from './ReservationActions.tsx';
import { canReadBuildings } from './buildings.ts';
import { spaceTypes } from './spaces.ts';
import {
  appendItems, clockRange, emptyMessages, filtersFromParams, groupByDay, itemStatus, loadMyPage, myMessage, myTimeRange, roleFilters, roleLabel,
  scopeTabs, tabParams, type MyItem,
} from './my-reservations.ts';

type State = { key: string; items: MyItem[]; nextCursor: string | null; error: string; busy: boolean; more: boolean };
const idle: State = { key: '', items: [], nextCursor: null, error: '', busy: true, more: false };

export function MyReservationItem({ item, now, onChanged }: { item: MyItem; now?: number; onChanged?: (notice: string) => void }) {
  const status = itemStatus(item, now);
  return <li className="my-reservation">
    <Link className="my-reservation__link" to={`/reservations/${item.id}`}>
      <span className="my-reservation__time"><time dateTime={item.startAt} aria-label={myTimeRange(item)}>{clockRange(item)}</time></span>
      <span className="my-reservation__title">{item.title || '제목 없음'}</span>
      <span className="my-reservation__place">{item.building.name} · {item.floor.name} · {item.space.name} ({spaceTypes[item.space.type]})</span>
      <span className="my-reservation__badges">
        {item.role === 'PARTICIPANT' && <StatusBadge tone="success">{roleLabel(item.role)}</StatusBadge>}
        {status && <StatusBadge tone={status === '취소됨' ? 'error' : 'warning'}>{status}</StatusBadge>}
      </span>
    </Link>
    {item.editable && onChanged && <ReservationActions id={item.id} title={item.title} onChanged={onChanged} />}
  </li>;
}

export function MyReservationsPage() {
  const session = useAuth();
  const [params, setParams] = useSearchParams();
  const { scope, role } = filtersFromParams(params);
  const allowed = session.ready && !session.busy && !session.logoutUncertain && canReadBuildings(session.auth);
  const key = `${session.auth?.user?.id}:${session.auth?.access}:${allowed}:${scope}:${role}`;
  const [state, setState] = useState<State>(idle);
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState('');
  const moreRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!allowed) return;
    const request = new AbortController();
    moreRequest.current?.abort();
    setState({ ...idle, key });
    loadMyPage(scope, role, null, request.signal).then(
      page => { if (!request.signal.aborted) setState({ key, items: page.items, nextCursor: page.nextCursor, error: '', busy: false, more: false }); },
      async error => {
        if (request.signal.aborted) return;
        setState({ ...idle, key, error: myMessage(error), busy: false });
        if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
      },
    );
    return () => request.abort();
  }, [key, revision]);

  async function loadMore() {
    const cursor = state.nextCursor;
    if (!cursor || state.more) return;
    const request = new AbortController();
    moreRequest.current = request;
    setState(previous => ({ ...previous, more: true, error: '' }));
    try {
      const page = await loadMyPage(scope, role, cursor, request.signal);
      if (request.signal.aborted) return;
      setState(previous => previous.key !== key ? previous
        : { ...previous, items: appendItems(previous.items, page.items), nextCursor: page.nextCursor, more: false });
    } catch (error) {
      if (request.signal.aborted) return;
      setState(previous => ({ ...previous, more: false, error: myMessage(error) }));
      if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
    }
  }

  const select = (nextScope: typeof scope, nextRole: typeof role) => { setNotice(''); setParams(tabParams(nextScope, nextRole), { replace: true }); };
  const current = state.key === key ? state : idle;

  return <section className="page my-reservations-page">
    <header className="my-reservations__head">
      <h1>내 예약</h1>
      <Link className="button" to="/timetable"><Icon name="calendar" size={18} />새 예약</Link>
    </header>
    {!allowed ? <p role="status">승인된 회원으로 로그인한 뒤 내 예약을 확인해 주세요.</p> : <>
      <div className="my-reservations__toolbar">
        <div className="underline-tabs" role="group" aria-label="예약 구분">
          {scopeTabs.map(tab => <button
            key={tab.value}
            type="button"
            aria-pressed={scope === tab.value}
            onClick={() => select(tab.value, role)}
          >{tab.label}</button>)}
        </div>
        <div className="segmented" role="group" aria-label="내 역할">
          {roleFilters.map(filter => <button
            key={filter.value}
            type="button"
            aria-pressed={role === filter.value}
            onClick={() => select(scope, filter.value)}
          >{filter.label}</button>)}
        </div>
      </div>
      <div aria-busy={current.busy}>
        <p className="my-reservations__status" role="status">{current.busy ? '내 예약 확인 중…' : notice}</p>
        {current.error && <div role="alert" className="my-reservations__error">
          <p>{current.error}</p>
          <Button type="button" onClick={() => (current.items.length ? void loadMore() : setRevision(value => value + 1))}>다시 시도</Button>
        </div>}
        {!current.busy && !current.error && current.items.length === 0 && <div className="my-reservations__empty"><p role="status">{emptyMessages[scope]}</p>
          {scope === 'upcoming' && <Link className="button button--secondary" to="/timetable?view=find">빈 곳 찾기</Link>}</div>}
        {groupByDay(current.items).map(group => <section className="my-day" key={group.day + group.items[0]!.id}>
          <h2>{group.day}</h2>
          <ul>{group.items.map(item => <MyReservationItem key={item.id} item={item} onChanged={text => { setNotice(text); setRevision(value => value + 1); }} />)}</ul>
        </section>)}
        {current.nextCursor && <Button type="button" className="button--secondary" disabled={current.more}
          onClick={() => void loadMore()}>{current.more ? '불러오는 중…' : '더 보기'}</Button>}
      </div>
    </>}
  </section>;
}
