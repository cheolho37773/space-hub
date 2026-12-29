import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { cancelNotice, cancelReasonLimit, cancelReservation, editOutcome, normalizeReason, type CancelResult, type Outcome } from './reservation-edit.ts';

type Props = {
  reservationId: string;
  version: number;
  title: string | null;
  returnFocus: HTMLElement | null;
  fallbackFocus: HTMLElement | null;
  onClose: () => void;
  onReload: () => void;
  onSuccess: (result: CancelResult) => void;
};

export function ReservationCancelDialog({ reservationId, version, title, returnFocus, fallbackFocus, onClose, onReload, onSuccess }: Props) {
  const session = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  const busyRef = useRef(false);
  const id = useId();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Outcome | null>(null);
  const stale = failure && ['version', 'notEditable', 'gone'].includes(failure.kind);

  useEffect(() => {
    alive.current = true;
    const node = dialog.current!;
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    reasonInput.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
      node.close();
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
      (returnFocus?.isConnected ? returnFocus : fallbackFocus)?.focus({ preventScroll: true });
    };
  }, [returnFocus, fallbackFocus]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !session.auth) return;
    const normalized = normalizeReason(reason);
    if ('error' in normalized) {
      setFailure({ kind: 'field', field: 'reason', message: normalized.error });
      reasonInput.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      const result = await cancelReservation(reservationId, version, normalized.reason, session.auth.csrfToken);
      if (alive.current) onSuccess(result);
    } catch (error) {
      if (!alive.current) return;
      setFailure(editOutcome(error, true));
      if (error instanceof AuthError && [401, 403].includes(error.status)) await session.controller.refresh(true);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <dialog ref={dialog} className="space-detail-dialog reservation-dialog reservation-dialog--compact" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); if (!busyRef.current) onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      event.stopPropagation();
      const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button, textarea, [tabindex]')]
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const index = nodes.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === nodes.length - 1) {
        event.preventDefault();
        (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
      }
    }}>
    <div className="space-detail-dialog__layout">
      <header className="space-detail-dialog__header">
        <h2 id={`${id}-title`}>{title || '예약'} 취소</h2>
        <Button className="button--secondary" disabled={busy} onClick={onClose}>취소 닫기</Button>
      </header>
      <div className="space-detail-dialog__body">
        <p className="panel" role="note">{cancelNotice}</p>
        <form className="auth-form" onSubmit={submit} aria-label="예약 취소">
          <fieldset disabled={busy || Boolean(stale)} className="reservation-fields">
            <div className="field">
              <label htmlFor={`${id}-reason`}>취소 사유 · 선택</label>
              <textarea ref={reasonInput} id={`${id}-reason`} maxLength={cancelReasonLimit} value={reason} onChange={event => setReason(event.target.value)}
                aria-invalid={failure?.field === 'reason'} aria-describedby={`${id}-help${failure?.field === 'reason' ? ` ${id}-error` : ''}`} />
              <p id={`${id}-help`} className="auth-help">{[...reason].length}/{cancelReasonLimit}자 · 사유는 예약자 본인만 볼 수 있습니다.</p>
            </div>
          </fieldset>
          {failure && <p id={`${id}-error`} role="alert" className="field-error">{failure.message}</p>}
          {stale && <Button type="button" onClick={onReload}>새로 불러오기</Button>}
          <Button type="submit" disabled={busy || Boolean(stale)}>{busy ? '취소 중…' : '예약 취소 확정'}</Button>
          <span className="sr-only" role="status">{busy ? '취소 요청을 처리하고 있습니다.' : ''}</span>
        </form>
      </div>
    </div>
  </dialog>;
}
