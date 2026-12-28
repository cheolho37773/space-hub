import { useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { StatusBadge } from '../../shared/ui/Feedback.tsx';
import { canReadBuildings } from './buildings.ts';
import { spaceTypes } from './spaces.ts';
import { detailDateTime, detailMessage, ReservationDetailRequest, type ReservationDetail } from './reservation-detail.ts';
import { statusNote } from './reservation-edit.ts';
import { ReservationEditDialog } from './ReservationEditDialog.tsx';
import { ReservationCancelDialog } from './ReservationCancelDialog.tsx';

export function ReservationDetailContent({ detail }: { detail: ReservationDetail }) {
  return <div className="reservation-detail-content">
    <div className="reservation-detail-heading">
      <h3>{detail.title || '제목 없음'}</h3>
      <StatusBadge tone={detail.status === 'CONFIRMED' ? 'success' : 'error'}>{detail.status === 'CONFIRMED' ? '확정된 예약' : '취소된 예약'}</StatusBadge>
    </div>
    <dl>
      <div><dt>공간</dt><dd>{detail.space.name} · {spaceTypes[detail.space.type]}</dd></div>
      <div><dt>위치</dt><dd>{detail.space.buildingName} · {detail.space.floorName}</dd></div>
      <div><dt>시작</dt><dd><time dateTime={detail.startAt}>{detailDateTime(detail.startAt)}</time></dd></div>
      <div><dt>종료</dt><dd><time dateTime={detail.endAt}>{detailDateTime(detail.endAt)}</time></dd></div>
      <div><dt>예약자</dt><dd>{detail.organizer.name}</dd></div>
    </dl>
    {detail.access === 'FULL' && statusNote(detail) && <p className="panel" role="note">{statusNote(detail)}</p>}
    {detail.access === 'FULL' && detail.cancelledAt && <p role="note">취소 시각 · <time dateTime={detail.cancelledAt}>{detailDateTime(detail.cancelledAt)}</time>{detail.cancelSource === 'ADMIN' || detail.cancelSource === 'BLOCK' ? <><br />{detail.cancelSource === 'BLOCK' ? '점검·공사로 취소' : '운영자 취소'}{detail.cancelReason ? <> · 사유 · <span className="reservation-detail-description">{detail.cancelReason}</span></> : null}</>
      : 'cancelReason' in detail && detail.cancelReason ? <><br />취소 사유 · <span className="reservation-detail-description">{detail.cancelReason}</span></> : null}</p>}
    {detail.access === 'SUMMARY' ? <p className="panel" role="note">제목과 예약자 이름만 공개됩니다. 설명과 참석자 명단은 예약자와 회원 참석자만 볼 수 있습니다.</p> : <>
      <section><h4>설명</h4><p className="reservation-detail-description">{detail.description || '등록된 설명이 없습니다.'}</p></section>
      <section><h4>참석자</h4>{detail.participants.length ? <ul>{detail.participants.map((person, index) => <li key={index}>{person.kind === 'GUEST' ? `${person.name}${person.affiliation ? ` (${person.affiliation})` : ''} · 직접 입력` : person.name}</li>)}</ul> : <p>등록된 참석자가 없습니다.</p>}</section>
    </>}
  </div>;
}

type State = { scope: string; detail: ReservationDetail | null; error: string; busy: boolean };
export function ReservationDetailReader({ reservationId, onUnavailable, onChanged }: { reservationId: string; onUnavailable?: () => void; onChanged?: () => void }) {
  const session = useAuth();
  const allowed = session.ready && !session.busy && !session.logoutUncertain && canReadBuildings(session.auth);
  const scope = `${session.auth?.user?.id}:${session.auth?.access}:${session.auth?.user?.role}:${session.auth?.csrfToken}:${allowed}:${reservationId}`;
  const [state, setState] = useState<State>({ scope: '', detail: null, error: '', busy: true });
  const [revision, setRevision] = useState(0);
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;
  const [mode, setMode] = useState<{ kind: 'edit' | 'cancel'; trigger: HTMLElement; version: number } | null>(null);
  const [notice, setNotice] = useState('');
  const fallback = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!allowed) return;
    const request = new ReservationDetailRequest();
    let alive = true;
    async function load() {
      setState(previous => ({ scope, detail: previous.scope === scope ? previous.detail : null, error: '', busy: true }));
      try {
        const detail = await request.load(reservationId);
        if (alive && detail) setState({ scope, detail, error: '', busy: false });
      } catch (error) {
        if (!alive) return;
        setState({ scope, detail: null, error: detailMessage(error), busy: false });
        if (error instanceof AuthError && [401, 403, 404].includes(error.status)) unavailable.current?.();
        if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
      }
    }
    const focus = () => { if (document.visibilityState === 'visible') void load(); };
    void load();
    window.addEventListener('focus', focus);
    document.addEventListener('visibilitychange', focus);
    return () => {
      alive = false;
      request.cancel();
      window.removeEventListener('focus', focus);
      document.removeEventListener('visibilitychange', focus);
    };
  }, [scope, revision, session.controller]);

  if (!allowed) return <p role="status">승인된 회원으로 로그인한 뒤 예약 상세를 확인해 주세요.</p>;
  const current = state.scope === scope ? state : { detail: null, error: '', busy: true };
  return <div className="reservation-detail-reader" aria-busy={current.busy}>
    <p className="reservation-detail-loading" role="status">{current.busy ? '예약 상세 확인 중…' : ''}</p>
    {current.error && <div role="alert"><p>{current.error}</p><Button onClick={() => setRevision(value => value + 1)}>상세 다시 조회</Button></div>}
    {notice && <p className="panel" role="status">{notice}</p>}
    {current.detail && <ReservationDetailContent detail={current.detail} />}
    {current.detail?.access === 'FULL' && current.detail.editable && <div className="reservation-detail-actions">
      <Button type="button" onClick={event => { setNotice(''); setMode({ kind: 'edit', trigger: event.currentTarget, version: 0 }); }}>예약 변경</Button>{' '}
      <Button type="button" className="button--secondary" onClick={event => { setNotice(''); setMode({ kind: 'cancel', trigger: event.currentTarget, version: current.detail?.version ?? 0 }); }}>예약 취소</Button>
    </div>}
    <div ref={fallback} tabIndex={-1} />
    {current.detail?.access === 'FULL' && mode?.kind === 'edit' && <ReservationEditDialog detail={current.detail}
      returnFocus={mode.trigger} fallbackFocus={fallback.current}
      onClose={() => setMode(null)}
      onReload={() => { setMode(null); setRevision(value => value + 1); onChanged?.(); }}
      onSuccess={result => { setMode(null); setNotice(`예약을 변경했습니다.${result.warnings.includes('ORGANIZER_TIME_OVERLAP') ? ' 다른 공간의 본인 예약과 시간이 겹칩니다.' : ''}`); setRevision(value => value + 1); onChanged?.(); }} />}
    {current.detail?.access === 'FULL' && mode?.kind === 'cancel' && <ReservationCancelDialog reservationId={reservationId} version={mode.version} title={current.detail.title}
      returnFocus={mode.trigger} fallbackFocus={fallback.current}
      onClose={() => setMode(null)}
      onReload={() => { setMode(null); setRevision(value => value + 1); onChanged?.(); }}
      onSuccess={() => { setMode(null); setNotice('예약을 취소했습니다.'); setRevision(value => value + 1); onChanged?.(); }} />}
  </div>;
}

type DialogProps = {
  reservationId: string;
  returnFocus: HTMLElement | null;
  fallbackFocus: HTMLElement | null;
  onClose: () => void;
  onUnavailable: () => void;
  onChanged?: () => void;
};
export function ReservationDetailDialog({ reservationId, returnFocus, fallbackFocus, onClose, onUnavailable, onChanged }: DialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    const node = dialog.current!;
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      node.close();
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
      (returnFocus?.isConnected ? returnFocus : fallbackFocus)?.focus({ preventScroll: true });
    };
  }, [returnFocus, fallbackFocus]);

  return <dialog ref={dialog} className="space-detail-dialog reservation-detail-dialog" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button, [href], [tabindex]')]
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const index = nodes.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === nodes.length - 1) {
        event.preventDefault();
        (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
      }
    }}>
    <div className="space-detail-dialog__layout">
      <header className="space-detail-dialog__header">
        <h2 id={`${id}-title`}>예약 상세</h2>
        <button ref={closeButton} className="button button--secondary" type="button" onClick={onClose}>상세 닫기</button>
      </header>
      <div className="space-detail-dialog__body">
        <ReservationDetailReader reservationId={reservationId} onUnavailable={onUnavailable} onChanged={onChanged} />
        <Link to={`/reservations/${reservationId}`}>예약 상세 페이지 열기</Link>
      </div>
    </div>
  </dialog>;
}

export function ReservationDetailPage() {
  const { reservationId = '' } = useParams();
  return <section className="page reservation-detail-page">
    <h1>예약 상세</h1>
    <div className="panel"><ReservationDetailReader reservationId={reservationId} /></div>
    <div className="reservation-detail-links">
      <Link className="button button--secondary" to="/my-reservations">내 예약 목록</Link>
      <Link className="button button--secondary" to="/timetable">공간 예약으로 이동</Link>
    </div>
  </section>;
}
