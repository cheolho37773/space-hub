import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isFresh } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { PhotosController } from './photos.ts';
import type { Space } from './spaces.ts';

export function SpacePhotos({ space, admin, active, onSpace }: {
  space: Space;
  admin: boolean;
  active: boolean;
  onSpace: (space: Space) => void;
}) {
  const session = useAuth();
  const id = useId();
  const callback = useRef(onSpace);
  callback.current = onSpace;
  const controller = useMemo(() => new PhotosController(
    session.controller, space, admin, active, (latest) => callback.current(latest)
  ), [session.controller, session.auth, space.id, space.buildingId, space.floorId, admin, active]);
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [expanded, setExpanded] = useState(false);
  const [decodeErrors, setDecodeErrors] = useState<string[]>([]);
  const [clock, setClock] = useState(Date.now());
  const input = useRef<HTMLInputElement>(null);
  const fresh = isFresh(session.auth) && (!session.auth?.mfa.freshUntil || Date.parse(session.auth.mfa.freshUntil) > clock);
  const blocked = view.busy || view.blocked || !fresh || !session.ready || session.busy || session.logoutUncertain;
  const selected = view.photos?.find((photo) => photo.id === view.selected);
  const dirty = view.photos?.some((photo, index) => view.order[index] !== photo.id) ?? false;
  useEffect(() => {
    if (session.ready && !session.busy && !session.logoutUncertain) void controller.load();
    return () => controller.dispose();
  }, [controller, session.ready, session.busy, session.logoutUncertain]);
  useEffect(() => {
    setExpanded(false);
    setDecodeErrors([]);
    if (input.current) input.current.value = '';
  }, [controller]);
  useEffect(() => {
    if (!view.file && input.current) input.current.value = '';
  }, [view.file]);
  useEffect(() => {
    const expires = session.auth?.mfa.freshUntil;
    if (!expires) return;
    const timer = window.setTimeout(() => {
      setClock(Date.now());
      controller.cancelFile();
      controller.confirmDelete(null);
    }, Math.max(0, Math.min(Date.parse(expires) - Date.now() + 10, 2_147_483_647)));
    return () => window.clearTimeout(timer);
  }, [controller, session.auth?.mfa.freshUntil]);

  return <section className="space-photos" aria-labelledby={`${id}-title`}>
    <div className="space-photo-heading">
      <h4 id={`${id}-title`}>공간 사진</h4>
      <Button className="button--secondary" disabled={view.busy} onClick={() => {
        setDecodeErrors([]);
        void controller.load();
      }}>사진·공간 다시 확인</Button>
    </div>
    {view.busy && <p role="status">사진을 확인하고 있습니다…</p>}
    {view.message && <p role="alert">{view.message}</p>}
    {view.blocked && <p className="auth-help">자동으로 다시 제출하지 않습니다. 사진·공간을 다시 확인한 뒤 직접 결정해 주세요.</p>}
    {!view.busy && view.photos === null && <p role="alert">사진을 조회하지 못했습니다.</p>}
    {view.photos?.length === 0 && <p className="auth-help">등록된 사진이 없습니다.</p>}
    {selected && <figure className="space-photo-preview">
      {view.urls[selected.id] && !decodeErrors.includes(selected.id)
        ? <img
          key={selected.id}
          src={view.urls[selected.id]}
          alt={`${space.name} 공간 사진 ${(selected.position + 1)}`}
          onError={() => setDecodeErrors((errors) => [...errors, selected.id])}
        />
        : <p role={view.imageErrors.includes(selected.id) || decodeErrors.includes(selected.id) ? 'alert' : 'status'}>
          {view.imageErrors.includes(selected.id) || decodeErrors.includes(selected.id)
            ? '이 사진을 불러오지 못했습니다. 사진·공간을 다시 확인해 주세요.'
            : '사진을 불러오고 있습니다…'}
        </p>}
      <figcaption>{selected.position === 0 ? '대표 사진 · ' : ''}{selected.position + 1} / {view.photos?.length}</figcaption>
    </figure>}
    {!!view.photos?.length && <ol className="space-photo-thumbnails" aria-label="사진 선택">
      {view.photos.map((photo) => <li key={photo.id}>
        <button type="button" className="button button--secondary space-photo-thumbnail"
          aria-label={`${photo.position + 1}번 사진${photo.position === 0 ? ' (대표)' : ''}`}
          aria-pressed={view.selected === photo.id} onClick={() => controller.select(photo.id)}>
          {view.urls[photo.id] && <img src={view.urls[photo.id]} alt="" />}
          <span>{photo.position + 1}{photo.position === 0 ? ' · 대표' : ''}</span>
        </button>
      </li>)}
    </ol>}
    {admin && session.auth?.demo && <p className="auth-help">체험판에서는 샘플 사진만 볼 수 있습니다.</p>}
    {admin && !session.auth?.demo && <>
      <Button className="button--secondary" aria-expanded={expanded} aria-controls={`${id}-manage`}
        onClick={() => {
          setExpanded(!expanded);
          controller.cancelFile();
          controller.confirmDelete(null);
        }}>사진 관리 {expanded ? '접기' : '펼치기'}</Button>
      {expanded && <div id={`${id}-manage`} className="space-photo-management">
        <p className="auth-help">최대 5장 · JPEG·PNG·WebP · 파일당 5,000,000바이트 이하. 첫 사진이 대표 사진입니다.</p>
        {!fresh && <p className="floor-readonly-note">사진 변경 전 계정 보안에서 추가 인증을 완료해 주세요.</p>}
        {!active && <p className="floor-readonly-note">운영 중지된 공간·건물·층에서는 사진을 추가하거나 순서를 바꿀 수 없습니다. 사진 삭제는 가능합니다.</p>}
        {view.photos?.length === 5 && <p role="status">사진이 5장입니다. 기존 사진을 삭제한 뒤 추가해 주세요.</p>}
        <label className="field" htmlFor={`${id}-file`}><span>새 사진 파일</span>
          <input ref={input} id={`${id}-file`} type="file" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
            disabled={blocked || !active || !view.photos || view.photos.length >= 5}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) controller.choose(file);
              else controller.cancelFile();
              event.currentTarget.value = '';
            }} />
        </label>
        {view.file && <div className="space-photo-local">
          <p className="space-photo-filename">선택한 파일: {view.file.name}</p>
          {view.preview && <img src={view.preview} alt="업로드 전 선택한 사진 미리보기" />}
          <div className="review-actions">
            <Button disabled={blocked || !active} onClick={() => { void controller.upload(); }}>선택한 사진 업로드</Button>
            <Button className="button--secondary" disabled={view.busy} onClick={() => controller.cancelFile()}>파일 선택 취소</Button>
          </div>
        </div>}
        {!!view.photos?.length && <>
          <ol className="space-photo-order" aria-label="사진 순서 관리">
            {view.order.map((photoId, index) => <li key={photoId}>
              <span>{index + 1}번{index === 0 ? ' · 대표 사진' : ''} (기존 {(view.photos?.find((photo) => photo.id === photoId)?.position ?? 0) + 1}번)</span>
              <div className="review-actions">
                <Button className="button--secondary" aria-label={`${index + 1}번 사진 위로`} disabled={blocked || !active || index === 0}
                  onClick={() => controller.move(photoId, -1)}>위로</Button>
                <Button className="button--secondary" aria-label={`${index + 1}번 사진 아래로`} disabled={blocked || !active || index === view.order.length - 1}
                  onClick={() => controller.move(photoId, 1)}>아래로</Button>
                <Button className="button--danger" aria-label={`${index + 1}번 사진 삭제 준비`} disabled={blocked}
                  onClick={() => controller.confirmDelete(photoId)}>사진 삭제</Button>
              </div>
            </li>)}
          </ol>
          <div className="review-actions">
            <Button disabled={blocked || !active || !dirty} onClick={() => { void controller.saveOrder(); }}>사진 순서 저장</Button>
            <Button className="button--secondary" disabled={view.busy || !dirty} onClick={() => controller.cancelOrder()}>사진 순서 변경 취소</Button>
          </div>
        </>}
        {view.deleting && <div className="space-photo-confirm" role="group" aria-label="사진 삭제 확인">
          <p>기존 {(view.photos?.find((photo) => photo.id === view.deleting)?.position ?? 0) + 1}번 사진을 삭제하시겠습니까? 삭제 후 접근이 차단되며 파일 정리는 지연될 수 있습니다.</p>
          <div className="review-actions">
            <Button className="button--danger" disabled={blocked} onClick={() => { void controller.remove(); }}>사진 삭제 확정</Button>
            <Button className="button--secondary" disabled={view.busy} onClick={() => controller.confirmDelete(null)}>사진 삭제 취소</Button>
          </div>
        </div>}
      </div>}
    </>}
  </section>;
}
