import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { isSessionProblem, rangeLabel, reasonLimit } from './common.ts';
import {
  cancelAdminReservation, cancelNotice, cancelOutcome, itemTitle, normalizeCancelReason, type AdminReservation, type CancelOutcome,
} from './reservations.ts';

type Props = {
  item: AdminReservation;
  returnFocus: HTMLElement | null;
  onClose: () => void;
  initialReason?: string;
  onReload: (reason: string, keepReason: boolean) => void;
  onDone: () => void;
};

export function AdminCancelDialog({ item, returnFocus, initialReason = '', onClose, onReload, onDone }: Props) {
  const session = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const alive = useRef(true);
  const busyRef = useRef(false);
  const id = useId();
  const [reason, setReason] = useState(initialReason);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<CancelOutcome | null>(null);
  const stale = failure && ['stale', 'gone'].includes(failure.kind);

  useEffect(() => {
    alive.current = true;
    const node = dialog.current!;
    const rootOverflow = document.documentElement.style.overflow;
    const bodyOverflow = document.body.style.overflow;
    node.showModal();
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    input.current?.focus({ preventScroll: true });
    return () => {
      alive.current = false;
      node.close();
      document.documentElement.style.overflow = rootOverflow;
      document.body.style.overflow = bodyOverflow;
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, [returnFocus]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busyRef.current || !session.auth) return;
    const normalized = normalizeCancelReason(reason);
    if ('error' in normalized) {
      setFailure({ kind: 'reason', message: normalized.error });
      input.current?.focus();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setFailure(null);
    try {
      await cancelAdminReservation(item.id, item.version, normalized.reason, session.auth.csrfToken);
      if (alive.current) onDone();
    } catch (error) {
      if (!alive.current) return;
      setFailure(cancelOutcome(error));
      if (isSessionProblem(error)) await session.controller.refresh(true);
    } finally {
      busyRef.current = false;
      if (alive.current) setBusy(false);
    }
  }

  return <dialog ref={dialog} className="space-detail-dialog reservation-dialog reservation-dialog--compact admin-dialog" aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); if (!busyRef.current) onClose(); }}
    onKeyDown={event => {
      if (event.key !== 'Tab') return;
      event.stopPropagation();
      const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button, textarea, a[href], [tabindex]')]
        .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
      const index = nodes.indexOf(document.activeElement as HTMLElement);
      if (index < 0 || event.shiftKey && index === 0 || !event.shiftKey && index === nodes.length - 1) {
        event.preventDefault();
        (event.shiftKey ? nodes.at(-1) : nodes[0])?.focus();
      }
    }}>
    <div className="space-detail-dialog__layout">
      <header className="space-detail-dialog__header">
        <h2 id={`${id}-title`}>{itemTitle(item)} · 운영자 취소</h2>
        <Button className="button--secondary" disabled={busy} onClick={onClose}>닫기</Button>
      </header>
      <div className="space-detail-dialog__body">
        <p className="panel" role="note">{item.space.name} · {rangeLabel(item)} · 예약자 {item.organizer.name}</p>
        <p className="panel" role="note">{cancelNotice}</p>
        <form className="auth-form" onSubmit={submit} aria-label="운영자 예약 취소">
          <fieldset disabled={busy || Boolean(stale)} className="reservation-fields">
            <div className="field">
              <label htmlFor={`${id}-reason`}>취소 사유 · 필수</label>
              <textarea ref={input} id={`${id}-reason`} required maxLength={reasonLimit} value={reason} onChange={event => setReason(event.target.value)}
                aria-invalid={failure?.kind === 'reason'} aria-describedby={`${id}-help${failure ? ` ${id}-error` : ''}`} />
              <p id={`${id}-help`} className="auth-help">{[...reason].length}/{reasonLimit}자 · 예약자와 참석 회원에게 표시됩니다.</p>
            </div>
          </fieldset>
          {failure && <p id={`${id}-error`} role="alert" className="field-error">{failure.message}</p>}
          {failure?.kind === 'mfa' && <Link className="button button--secondary" to="/security/mfa">추가 인증하러 가기</Link>}
          {stale && <Button type="button" onClick={() => onReload(reason, Boolean(failure?.keepReason))}>목록 새로 불러오기</Button>}
          <Button type="submit" className="button--danger" disabled={busy || Boolean(stale)}>{busy ? '취소 중…' : '운영자 취소 확정'}</Button>
          <span className="sr-only" role="status">{busy ? '취소 요청을 처리하고 있습니다.' : ''}</span>
        </form>
      </div>
    </div>
  </dialog>;
}
