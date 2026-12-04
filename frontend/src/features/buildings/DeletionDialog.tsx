import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isFresh } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { DeletionController, deletionCounts } from './deletion.ts';
import type { DeletionPreview, DeletionTarget } from './deletion.ts';

export function DeletionSummary({ preview }: { preview: DeletionPreview }) {
  return <>
    <div className="deletion-target">
      <strong>{preview.target.name}</strong>
      <p>{preview.impact.hasRelatedData ? '함께 삭제되는 관련 데이터가 있습니다.' : '대상 외 함께 삭제되는 관련 데이터는 없습니다.'}</p>
    </div>
    <dl className="deletion-impact">
      {(Object.keys(deletionCounts) as (keyof typeof deletionCounts)[]).map((key) => <div key={key}>
        <dt>{deletionCounts[key]}</dt><dd>{preview.impact[key]}건</dd>
      </div>)}
    </dl>
    <p className="auth-help">대상 자신을 포함한 현재 건수입니다. 운영 정책·시간 구간·휴무일·정책 변경 이력도 함께 삭제됩니다. 회원과 공통 설비 정의는 유지됩니다. 사진은 삭제 즉시 접근이 차단되며 물리 파일 정리는 지연될 수 있습니다. 예약·이용 제한도 함께 삭제되며, 외부 알림은 기능 도입 시 별도 범위 확인이 필요합니다.</p>
    <p className="auth-help">영향 확인 기한: {new Date(preview.expiresAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</p>
  </>;
}

export function DeletionDialog({ buildingId, floorId, target, onClose, onReload }: {
  buildingId: string;
  floorId?: string;
  target: DeletionTarget;
  onClose: () => void;
  onReload: () => void;
}) {
  const session = useAuth();
  const actor = useRef(session.auth);
  const [controller] = useState(() => new DeletionController(session.controller, buildingId, target, undefined, floorId));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [clock, setClock] = useState(Date.now());
  const [deleting, setDeleting] = useState(false);
  const expired = !!view.preview && Date.parse(view.preview.expiresAt) <= clock;
  const fresh = isFresh(session.auth);

  useEffect(() => {
    const previous = document.activeElement;
    const node = dialog.current;
    node?.showModal();
    cancel.current?.focus();
    void controller.preview();
    return () => {
      controller.dispose();
      node?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [controller]);
  useEffect(() => {
    setClock(Date.now());
    const timers = [view.preview?.expiresAt, session.auth?.mfa.freshUntil]
      .filter((value): value is string => !!value)
      .map((value) => window.setTimeout(
        () => setClock(Date.now()),
        Math.max(0, Math.min(Date.parse(value) - Date.now() + 10, 2_147_483_647))
      ));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [view.preview?.expiresAt, session.auth?.mfa.freshUntil]);
  useEffect(() => {
    if (session.auth !== actor.current || !session.ready || session.busy || session.logoutUncertain) onClose();
  }, [session.auth, session.ready, session.busy, session.logoutUncertain, onClose]);

  return <dialog
    ref={dialog}
    className="deletion-dialog"
    aria-labelledby={`${id}-title`}
    aria-describedby={`${id}-description`}
    onKeyDown={(event) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }
      const node = event.currentTarget;
      const candidates = [...node.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]'
      )].filter((element) => {
        const visibility = window.getComputedStyle(element).visibility;
        return element instanceof HTMLElement && element.tabIndex >= 0
          && !element.matches(':disabled') && element.getAttribute('aria-disabled') !== 'true'
          && !element.closest('[hidden], [inert]') && element.getClientRects().length > 0
          && visibility !== 'hidden' && visibility !== 'collapse';
      });
      if (candidates.length === 0) {
        event.preventDefault();
        node.focus();
        return;
      }
      const index = candidates.findIndex((element) => element === document.activeElement);
      const boundary = event.shiftKey ? 0 : candidates.length - 1;
      if (candidates.length === 1 || index === -1 || index === boundary) {
        event.preventDefault();
        candidates[event.shiftKey ? candidates.length - 1 : 0].focus();
      }
    }}
    onCancel={(event) => {
      event.preventDefault();
      if (!deleting) onClose();
    }}
    onClick={(event) => {
      const bounds = event.currentTarget.getBoundingClientRect();
      if (!deleting && event.target === event.currentTarget
        && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom)) onClose();
    }}
  >
    <h2 id={`${id}-title`}>{target.kind === 'BUILDING' ? '건물' : target.kind === 'FLOOR' ? '층' : '공간'} 삭제 확인</h2>
    <p id={`${id}-description`}>대상과 현재 연결된 정보를 함께 삭제합니다. 아래 영향을 확인한 뒤 최종 결정해 주세요. 삭제는 되돌릴 수 없습니다.</p>
    {view.busy && <p role="status">{deleting ? '삭제 결과를 확인하고 있습니다…' : '현재 삭제 영향을 조회하고 있습니다…'}</p>}
    {view.message && <p role="alert">{view.message}</p>}
    {view.preview && <DeletionSummary preview={view.preview} />}
    {expired && <p role="alert">확인 기한이 지났습니다. 영향을 다시 조회하고 재확인해 주세요.</p>}
    {!fresh && <p className="auth-help">최종 삭제 전 계정 보안에서 현재 정책에 맞는 추가 인증을 완료해야 합니다.</p>}
    <div className="review-actions">
      <button
        ref={cancel}
        type="button"
        className="button button--secondary"
        disabled={deleting}
        onClick={onClose}
      >취소</button>
      {view.uncertain
        ? <Button onClick={() => {
          onClose();
          onReload();
        }}>목록 다시 확인</Button>
        : <>
          {(!view.preview || expired) && <Button
            className="button--secondary"
            disabled={view.busy}
            onClick={() => { void controller.preview(); }}
          >영향 다시 조회</Button>}
          <Button
            className="button--danger"
            disabled={!view.preview || expired || view.busy || !fresh}
            onClick={async () => {
              setDeleting(true);
              const success = await controller.confirm();
              setDeleting(false);
              if (success) {
                onClose();
                onReload();
              } else {
                cancel.current?.focus();
              }
            }}
          >최종 삭제</Button>
        </>}
    </div>
  </dialog>;
}
