import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { AuthState } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { FloorsController, floorFieldsError } from './floors.ts';
import type { Floor, ManagedFloor } from './floors.ts';
import type { Building, ManagedBuilding } from './buildings.ts';

export function FloorForm({ floor, busy, blocked, onSave, onCancel }: {
  floor?: ManagedFloor;
  busy: boolean;
  blocked: boolean;
  onSave: (name: string, order: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(floor?.name ?? '');
  const [order, setOrder] = useState(String(floor?.sortOrder ?? 0));
  const [attempted, setAttempted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const error = floorFieldsError(name, order);
  useEffect(() => {
    form.current?.querySelector('input')?.focus();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!error && !busy && !blocked) {
      await onSave(name, order);
    }
  }

  return <form
    ref={form}
    className="auth-form floor-form"
    aria-label={floor ? '층 수정' : '층 등록'}
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <h4>{floor ? '층 정보 수정' : '새 층 등록'}</h4>
    <Input
      label="층 이름"
      name="floorName"
      value={name}
      required
      autoComplete="off"
      disabled={busy || blocked}
      aria-describedby={`${id}-name-help`}
      onChange={(event) => setName(event.target.value)}
    />
    <p
      className="auth-help"
      id={`${id}-name-help`}
    >
      {[...name.trim().replace(/\s+/gu, ' ')].length}/100자 · B1·별관처럼 자유롭게 표시할 수 있습니다.
    </p>
    <Input
      label="표시 순서"
      name="sortOrder"
      type="number"
      min={0}
      max={9999}
      step={1}
      required
      value={order}
      disabled={busy || blocked}
      aria-describedby={`${id}-order-help`}
      onChange={(event) => setOrder(event.target.value)}
    />
    <p
      className="auth-help"
      id={`${id}-order-help`}
    >작은 숫자부터 표시합니다. 같은 순서도 사용할 수 있습니다.</p>
    {attempted && error && <p
      role="alert"
      className="field-error"
    >{error}</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || blocked}
      >{busy ? '저장 중…' : floor ? '층 정보 저장' : '층 등록 확정'}</Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >층 입력 취소</Button>
    </div>
  </form>;
}

export function FloorItem({ floor, admin, writable, busy, onEdit }: {
  floor: Floor | ManagedFloor;
  admin: boolean;
  writable: boolean;
  busy: boolean;
  onEdit: () => void;
}) {
  return <li className="floor-list-item">
    <div>
      <strong>{floor.name}</strong>
      {admin && <small>표시 순서 {floor.sortOrder}</small>}
    </div>
    {admin && <Button
      className="button--secondary"
      disabled={busy || !writable}
      onClick={onEdit}
      aria-label={`${floor.name} 층 수정`}
    >수정</Button>}
  </li>;
}

export function FloorsPanel({ building, admin = false, parentWritable = true }: {
  building: Building | ManagedBuilding;
  admin?: boolean;
  parentWritable?: boolean;
}) {
  const session = useAuth();
  const [controller] = useState(() => new FloorsController(session.controller, building, admin));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [editing, setEditing] = useState<{
    auth: AuthState | null;
    floor: ManagedFloor | null;
  } | null>(null);
  const editor = editing?.auth === session.auth ? editing : null;
  const active = !admin || ('status' in building && building.status === 'ACTIVE');
  const writable = admin && active && parentWritable && isFresh(session.auth) && !view.needsReload && !view.parentChanged;

  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    if (session.ready && !session.busy && !session.logoutUncertain) {
      void controller.load();
    }
  }, [controller, session.auth, session.ready, session.busy, session.logoutUncertain]);

  return <div className="floor-section">
    <div className="floor-section-heading">
      <div>
        <h3>층</h3>
        <p className="auth-help">등록된 표시 순서대로 안내합니다.</p>
      </div>
      <div className="floor-actions">
        <Button
          className="button--secondary"
          disabled={view.busy}
          onClick={() => {
            setEditing(null);
            void controller.load();
          }}
        >층 목록 새로고침</Button>
        {admin && <Button
          disabled={view.busy || !writable}
          onClick={() => setEditing({ auth: session.auth, floor: null })}
        >층 등록</Button>}
      </div>
    </div>
    {admin && !active && <p className="floor-readonly-note">운영 중지된 건물의 층은 조회만 가능합니다. 건물 재활성화 후 변경할 수 있습니다.</p>}
    {admin && active && !isFresh(session.auth) && <p className="floor-readonly-note">조회는 계속 이용할 수 있습니다. 층 변경 전 계정 보안에서 현재 정책에 맞는 추가 인증을 완료해 주세요.</p>}
    {view.parentChanged && <p
      className="floor-readonly-note"
      role="alert"
    >건물 상태가 변경되었습니다. 층 목록만 새로고쳐서는 변경할 수 없습니다. 건물 목록을 새로 확인한 뒤 건물을 다시 선택해 주세요.</p>}
    {view.message && <p
      role={view.needsReload ? 'alert' : 'status'}
      className="floor-message"
    >{view.message}</p>}
    {view.needsReload && <p className="floor-readonly-note">자동으로 다시 제출하지 않습니다. 층 목록 새로고침 후 현재 정보를 확인하고 직접 다시 결정해 주세요.</p>}
    {view.busy && <p role="status">{view.page ? '기존 층 목록을 표시하며 확인하고 있습니다…' : '층 목록을 불러오고 있습니다…'}</p>}
    {view.page?.items.length === 0 && !view.busy && <p className="auth-help">등록된 층이 없습니다.</p>}
    {view.page && <ul
      className="floor-list"
      aria-label="층 목록"
    >
      {view.page.items.map((floor) => <FloorItem
        key={floor.id}
        floor={floor}
        admin={admin}
        busy={view.busy}
        writable={writable}
        onEdit={() => setEditing({ auth: session.auth, floor: floor as ManagedFloor })}
      />)}
    </ul>}
    {view.page?.nextCursor && <Button
      className="button--secondary"
      disabled={view.busy}
      onClick={() => { void controller.load(true); }}
    >층 더 보기</Button>}
    {editor && <FloorForm
      key={editor.floor ? `edit/${editor.floor.id}/${editor.floor.version}` : 'create'}
      floor={editor.floor ?? undefined}
      busy={view.busy}
      blocked={!writable}
      onSave={async (name, order) => {
        if (await controller.save(name, order, editor.floor ?? undefined)) {
          setEditing(null);
        }
      }}
      onCancel={() => setEditing(null)}
    />}
  </div>;
}
