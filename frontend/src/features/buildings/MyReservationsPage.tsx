import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { StatusBadge } from '../../shared/ui/Feedback.tsx';
import { canReadBuildings } from './buildings.ts';
import { spaceTypes } from './spaces.ts';
import {
  appendItems, emptyMessages, filtersFromParams, itemStatus, loadMyPage, myMessage, myTimeRange, roleFilters, roleLabel,
  scopeTabs, tabParams, type MyItem,
} from './my-reservations.ts';

type State = { key: string; items: MyItem[]; nextCursor: string | null; error: string; busy: boolean; more: boolean };
const idle: State = { key: '', items: [], nextCursor: null, error: '', busy: true, more: false };

export function MyReservationItem({ item, now }: { item: MyItem; now?: number }) {
  const status = itemStatus(item, now);
  return <li className="my-reservation">
    <Link className="my-reservation__link" to={`/reservations/${item.id}`}>
      <span className="my-reservation__time"><time dateTime={item.startAt}>{myTimeRange(item)}</time></span>
      <span className="my-reservation__title">{item.title || '제목 없음'}</span>
      <span className="my-reservation__place">{item.building.name} · {item.floor.name} · {item.space.name} ({spaceTypes[item.space.type]})</span>
      <span className="my-reservation__badges">
        <StatusBadge tone={item.role === 'ORGANIZER' ? 'neutral' : 'success'}>{roleLabel(item.role)}</StatusBadge>
        {status && <StatusBadge tone={status === '취소됨' ? 'error' : 'warning'}>{status}</StatusBadge>}
      </span>
    </Link>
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

  const select = (nextScope: typeof scope, nextRole: typeof role) => setParams(tabParams(nextScope, nextRole), { replace: true });
  const current = state.key === key ? state : idle;

  return <section className="page my-reservations-page">
    <h1>내 예약</h1>
    <p className="auth-help">내가 만들었거나 참석자로 등록된 예약입니다. 한국 시간 · Asia/Seoul</p>
    {!allowed ? <p role="status">승인된 회원으로 로그인한 뒤 내 예약을 확인해 주세요.</p> : <>
      <div className="my-reservations__tabs" role="group" aria-label="예약 구분">
        {scopeTabs.map(tab => <Button key={tab.value} type="button" aria-pressed={scope === tab.value}
          className={scope === tab.value ? '' : 'button--secondary'} onClick={() => select(tab.value, role)}>{tab.label}</Button>)}
      </div>
      <div className="my-reservations__tabs my-reservations__roles" role="group" aria-label="내 역할">
        {roleFilters.map(filter => <Button key={filter.value} type="button" aria-pressed={role === filter.value}
          className={role === filter.value ? '' : 'button--secondary'} onClick={() => select(scope, filter.value)}>{filter.label}</Button>)}
      </div>
      <div aria-busy={current.busy}>
        <p className="reservation-detail-loading" role="status">{current.busy ? '내 예약 확인 중…' : ''}</p>
        {current.error && <div role="alert" className="my-reservations__error">
          <p>{current.error}</p>
          <Button type="button" onClick={() => (current.items.length ? void loadMore() : setRevision(value => value + 1))}>다시 시도</Button>
        </div>}
        {!current.busy && !current.error && current.items.length === 0 && <p className="panel" role="status">{emptyMessages[scope]}</p>}
        {current.items.length > 0 && <ul className="my-reservations__list">
          {current.items.map(item => <MyReservationItem key={item.id} item={item} />)}
        </ul>}
        {current.nextCursor && <Button type="button" className="button--secondary" disabled={current.more}
          onClick={() => void loadMore()}>{current.more ? '불러오는 중…' : '더 보기'}</Button>}
      </div>
    </>}
  </section>;
}
