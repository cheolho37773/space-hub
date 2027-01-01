import { useEffect, useRef, useState } from 'react';
import { Button } from '../../shared/ui/Button.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { detailMessage, ReservationDetailRequest, type ReservationDetail } from './reservation-detail.ts';
import { ReservationCancelDialog } from './ReservationCancelDialog.tsx';
import { ReservationEditDialog } from './ReservationEditDialog.tsx';

type Full = Extract<ReservationDetail, { access: 'FULL' }>;

// Change and cancel buttons for a list. The latest version is read first, because both dialogs are bound to it.
export function ReservationActions({ id, title, onChanged }: { id: string; title: string | null; onChanged: (notice: string) => void }) {
  const session = useAuth();
  const request = useRef(new ReservationDetailRequest());
  const fallback = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<{ kind: 'edit' | 'cancel'; detail: Full; trigger: HTMLElement } | null>(null);
  const name = title || '제목 없음';

  useEffect(() => () => request.current.cancel(), []);

  async function start(kind: 'edit' | 'cancel', trigger: HTMLElement) {
    setBusy(true);
    setError('');
    try {
      const detail = await request.current.load(id);
      if (!detail) return;
      if (detail.access === 'FULL' && detail.editable) setOpen({ kind, detail, trigger });
      else onChanged('이미 시작했거나 바뀐 예약이라 목록을 새로 불러왔습니다.');
    } catch (failure) {
      setError(detailMessage(failure));
      if (failure instanceof AuthError && [401, 403].includes(failure.status)) await session.controller.refresh(true);
    } finally {
      setBusy(false);
    }
  }

  const close = () => setOpen(null);
  const reload = () => { close(); onChanged('최신 예약 정보를 불러왔습니다.'); };
  const common = { returnFocus: open?.trigger ?? null, fallbackFocus: fallback.current, onClose: close, onReload: reload };

  return <div className="reservation-actions" ref={fallback} tabIndex={-1}>
    <Button className="button--secondary" disabled={busy} aria-label={`${name} 변경`} onClick={event => void start('edit', event.currentTarget)}>변경</Button>
    <Button className="button--secondary button--danger" disabled={busy} aria-label={`${name} 취소`} onClick={event => void start('cancel', event.currentTarget)}>취소</Button>
    {error && <p role="alert">{error}</p>}
    {open?.kind === 'edit' && <ReservationEditDialog detail={open.detail} {...common}
      onSuccess={result => { close(); onChanged(`예약을 변경했습니다.${result.warnings.includes('ORGANIZER_TIME_OVERLAP') ? ' 다른 공간의 본인 예약과 시간이 겹칩니다.' : ''}`); }} />}
    {open?.kind === 'cancel' && <ReservationCancelDialog reservationId={id} version={open.detail.version} title={open.detail.title} {...common}
      onSuccess={() => { close(); onChanged('예약을 취소했습니다.'); }} />}
  </div>;
}
