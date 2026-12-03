import { useEffect, useId, useRef } from 'react';
import { OperatingHours } from './OperatingHours.tsx';
import { SpacePhotos } from './SpacePhotos.tsx';
import { spaceTypes, type Space } from './spaces.ts';
import type { DiscoverySpace } from './discovery.ts';

type Props = {
  space: DiscoverySpace;
  returnFocus: HTMLElement | null;
  onClose: () => void;
  onSpace: (space: Space) => void;
};

export function SpaceDetailDialog({ space, returnFocus, onClose, onSpace }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const root = document.documentElement;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = document.body.style.overflow;
    node.showModal();
    root.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus({ preventScroll: true });

    return () => {
      node.close();
      root.style.overflow = previousRootOverflow;
      document.body.style.overflow = previousBodyOverflow;
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    };
  }, [returnFocus]);

  return <dialog
    ref={dialog}
    className="space-detail-dialog"
    aria-labelledby={`${id}-title`}
    onCancel={(event) => {
      event.preventDefault();
      onClose();
    }}
    onClick={(event) => {
      if (event.target !== event.currentTarget) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right
        || event.clientY < rect.top || event.clientY > rect.bottom) onClose();
    }}
    onKeyDown={(event) => {
      if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey) return;
      const candidates = [...event.currentTarget.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]'
      )].filter((node) => node.tabIndex >= 0 && !node.matches(':disabled')
        && node.getAttribute('aria-disabled') !== 'true' && !node.closest('[hidden], [inert]')
        && node.getClientRects().length > 0 && getComputedStyle(node).visibility === 'visible');
      const index = candidates.indexOf(document.activeElement as HTMLElement);
      if (index === -1 || event.shiftKey && index === 0 || !event.shiftKey && index === candidates.length - 1) {
        event.preventDefault();
        (event.shiftKey ? candidates.at(-1) : candidates[0])?.focus();
      }
    }}
  >
    <div className="space-detail-dialog__layout">
      <header className="space-detail-dialog__header">
        <div>
          <p>공간 상세</p>
          <h2 id={`${id}-title`}>{space.name}</h2>
        </div>
        <button ref={closeButton} className="button button--secondary" type="button" onClick={onClose}>
          상세 닫기
        </button>
      </header>
      <div className="space-detail-dialog__body">
        <p>{space.buildingName} · {space.floorName}</p>
        <p>{spaceTypes[space.type]} · 최대 {space.capacity}명</p>
        <p>{space.amenities.map((item) => item.name).join(' · ') || '등록된 설비 없음'}</p>
        <section aria-labelledby={`${id}-guide`}>
          <h3 id={`${id}-guide`}>이용 안내</h3>
          <p className="space-detail-dialog__guide">{space.guide || '등록된 이용 안내가 없습니다.'}</p>
        </section>
        <SpacePhotos space={space} admin={false} active onSpace={onSpace} />
        <OperatingHours target={{ scope: 'SPACE', buildingId: space.buildingId, floorId: space.floorId, targetId: space.id }} />
        <p className="auth-help">운영 시간·휴무 안내이며, 예약·점검 충돌은 확인하지 않습니다.</p>
      </div>
    </div>
  </dialog>;
}
