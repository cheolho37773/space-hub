import { FutureReservationsNote } from '../admin-reservations/FutureReservationsNote.tsx';
import { DeletionDialog } from './DeletionDialog.tsx';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { AuthState } from '../auth/session.ts';
import { ActivationForm } from './ActivationForm.tsx';
import { buildingReasonError } from './buildings.ts';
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

export function FloorItem({ floor, admin, busy, expanded = false, onToggle, panelId, children }: {
  floor: Floor | ManagedFloor;
  admin: boolean;
  busy: boolean;
  writable?: boolean;
  onEdit?: () => void;
  onDelete?: () => void;
  expanded?: boolean;
  onToggle?: () => void;
  panelId?: string;
  children?: ReactNode;
}) {
  return <li className="floor-accordion-item">
    <button
      type="button"
      className="floor-accordion-trigger"
      disabled={busy}
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={onToggle}
    >
      <span><strong>{floor.name}</strong><small>표시 순서 {floor.sortOrder}</small></span>
      {admin && 'status' in floor && <span className="floor-accordion-status">{floor.status === 'ACTIVE' ? '운영 중' : '운영 중지'}</span>}
      <span aria-hidden="true">{expanded ? '−' : '+'}</span>
    </button>
    {expanded && <div
      id={panelId}
      className="floor-accordion-detail"
      role="region"
      aria-label={`${floor.name} 층 상세`}
    >{children}</div>}
  </li>;
}

function FloorStateForm({ floor, busy, blocked, controller, onCancel }: {
  floor: ManagedFloor;
  busy: boolean;
  blocked: boolean;
  controller: FloorsController;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const label = floor.status === 'ACTIVE' ? '층 운영 중지' : '층 활성화';
  const error = buildingReasonError(reason);
  return <form
    className="auth-form floor-form"
    aria-label="층 상태 변경"
    onSubmit={async (event) => {
    event.preventDefault();
    if (busy || blocked || error) {
      return;
    }
    if (!confirming) {
      setConfirming(true);
      return;
    }
    if (await controller.transition(reason)) onCancel();
  }}
  >
    <h4>{label}</h4>
    {floor.status === 'ACTIVE' && <FutureReservationsNote scope={{ buildingId: floor.buildingId, floorId: floor.id }} filters={{ buildingId: floor.buildingId }} />}
    <p className="auth-help">{floor.status === 'ACTIVE' ? '운영 중인 하위 공간도 함께 중지합니다. 이미 중지된 공간은 유지됩니다.' : '층만 활성화합니다. 하위 공간은 자동으로 복원되지 않습니다.'}</p>
    <label className="field"><span>층 상태 변경 사유</span><textarea
      name="floorReason"
      required
      value={reason}
      disabled={busy || blocked || confirming}
      onChange={(event) => setReason(event.target.value)}
    /></label>
    <p className="auth-help">{[...reason.trim()].length}/500자</p>
    {confirming && <p role="status">{floor.name}의 {label} 작업을 확정하시겠습니까?</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || blocked || !!error}
      >{`${label} ${confirming ? '확정' : '내용 확인'}`}</Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >층 상태 변경 취소</Button>
    </div>
  </form>;
}

export function PublicFloorDetails({ floor, building }: { floor: Floor; building: Building }) {
  return <dl className="building-fields">
    <div><dt>층 이름</dt><dd>{floor.name}</dd></div>
    <div><dt>소속 건물</dt><dd>{building.name}</dd></div>
    <div><dt>표시 순서</dt><dd>{floor.sortOrder}</dd></div>
  </dl>;
}

function FloorDetails({ floor, building, controller, busy, writable }: {
  floor: ManagedFloor;
  building: Building | ManagedBuilding;
  controller: FloorsController;
  busy: boolean;
  writable: boolean;
}) {
  const [action, setAction] = useState<'edit' | 'state' | 'bulk' | 'delete' | null>(null);
  return <>
    <dl className="building-fields">
      <div><dt>층 이름</dt><dd>{floor.name}</dd></div>
      <div><dt>표시 순서</dt><dd>{floor.sortOrder}</dd></div>
      <div><dt>운영 상태</dt><dd>{floor.status === 'ACTIVE' ? '운영 중' : '운영 중지'}</dd></div>
      <div><dt>등록 시각</dt><dd>{new Date(floor.createdAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</dd></div>
      <div><dt>최근 수정</dt><dd>{new Date(floor.updatedAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</dd></div>
    </dl>
    <p className="floor-readonly-note">층 중지는 운영 중인 하위 공간도 중지합니다. 층만 활성화하면 하위 공간 상태는 유지됩니다.</p>
    <div className="review-actions">
      <Button
        disabled={busy || !writable}
        onClick={() => setAction('edit')}
      >층 정보 수정</Button>
      <Button
        className="button--secondary"
        disabled={busy || !writable}
        onClick={() => setAction('state')}
      >{floor.status === 'ACTIVE' ? '층 운영 중지 준비' : '층 활성화 준비'}</Button>
      {floor.status === 'ACTIVE' && <Button
        className="button--secondary"
        disabled={busy || !writable}
        onClick={() => setAction('bulk')}
      >전체 공간 활성화</Button>}
      <Button
        className="button--danger"
        disabled={busy}
        onClick={() => setAction('delete')}
      >층 삭제</Button>
    </div>
    {action === 'edit' && <FloorForm
      floor={floor}
      busy={busy}
      blocked={!writable}
      onSave={async (name, order) => { if (await controller.save(name, order, floor)) setAction(null); }}
      onCancel={() => setAction(null)}
    />}
    {action === 'state' && <FloorStateForm
      floor={floor}
      busy={busy}
      blocked={!writable}
      controller={controller}
      onCancel={() => setAction(null)}
    />}
    {action === 'bulk' && <ActivationForm
      buildingId={building.id}
      target={{ kind: 'FLOOR', id: floor.id, name: floor.name, version: floor.version }}
      active={floor.status === 'ACTIVE' && 'status' in building && building.status === 'ACTIVE'}
      onCancel={() => setAction(null)}
      onDone={() => {
        setAction(null);
        void controller.load();
      }}
    />}
    {action === 'delete' && <DeletionDialog
      buildingId={building.id}
      target={{ kind: 'FLOOR', id: floor.id, name: floor.name, version: floor.version }}
      onClose={() => setAction(null)}
      onReload={() => {
        setAction(null);
        void controller.load();
      }}
    />}
  </>;
}

export function FloorsPanel({ building, admin = false, parentWritable = true }: {
  building: Building | ManagedBuilding;
  admin?: boolean;
  parentWritable?: boolean;
}) {
  const session = useAuth();
  const [controller] = useState(() => new FloorsController(session.controller, building, admin));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [createActor, setCreateActor] = useState<AuthState | null>(null);
  const creating = !!createActor && createActor === session.auth;
  const active = !admin || ('status' in building && building.status === 'ACTIVE');
  const writable = admin && active && parentWritable && isFresh(session.auth) && !view.needsReload && !view.parentChanged;
  const id = useId();
  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    if (session.ready && !session.busy && !session.logoutUncertain) void controller.load();
  }, [controller, session.auth, session.ready, session.busy, session.logoutUncertain]);
  return <div className="floor-section">
    <div className="floor-section-heading">
      <div><h3>층</h3><p className="auth-help">층을 선택하면 바로 아래에서 상세 정보를 확인할 수 있습니다.</p></div>
      <div className="floor-actions">
        <Button
          className="button--secondary"
          disabled={view.busy}
          onClick={() => {
          setCreateActor(null);
          void controller.load();
        }}
        >층 목록 새로고침</Button>
        {admin && <Button
          disabled={view.busy || !writable}
          onClick={() => {
          controller.deselect();
          setCreateActor(session.auth);
        }}
        >층 등록</Button>}
      </div>
    </div>
    {admin && !active && <p className="floor-readonly-note">운영 중지된 건물의 층은 조회·삭제만 가능합니다. 다른 변경은 건물 활성화 후 이용해 주세요.</p>}
    {admin && active && !isFresh(session.auth) && <p className="floor-readonly-note">조회는 계속 이용할 수 있습니다. 변경 전 계정 보안에서 추가 인증을 완료해 주세요.</p>}
    {view.message && <p
      role={view.needsReload ? 'alert' : 'status'}
      className="floor-message"
    >{view.message}</p>}
    {view.needsReload && <p className="auth-help">자동으로 다시 제출하지 않습니다. 층 목록을 새로 확인한 뒤 직접 결정해 주세요.</p>}
    {view.parentChanged && <p role="alert">건물 목록에서 현재 건물을 다시 선택한 뒤 변경해 주세요.</p>}
    {view.busy && <p role="status">층 정보를 불러오고 있습니다…</p>}
    {view.page?.items.length === 0 && !view.busy && <p className="auth-help">등록된 층이 없습니다.</p>}
    {creating && <FloorForm
      busy={view.busy}
      blocked={!writable}
      onSave={async (name, order) => { if (await controller.save(name, order)) setCreateActor(null); }}
      onCancel={() => setCreateActor(null)}
    />}
    {view.page && <ul
      className="floor-list"
      aria-label="층 목록"
    >
      {view.page.items.map((floor) => <FloorItem
        key={floor.id}
        floor={floor}
        admin={admin}
        busy={view.busy}
        expanded={view.selected?.id === floor.id}
        panelId={`${id}-${floor.id}`}
        onToggle={() => {
          setCreateActor(null);
          if (view.selected?.id === floor.id) controller.deselect();
          else void controller.select(floor.id);
        }}
      >
        {view.selected?.id === floor.id && (admin && 'version' in view.selected ? <FloorDetails
          key={`${view.selected.id}/${view.selected.version}`}
          floor={view.selected}
          building={building}
          controller={controller}
          busy={view.busy}
          writable={writable}
        /> : <PublicFloorDetails floor={view.selected} building={building} />)}
      </FloorItem>)}
    </ul>}
    {view.page?.nextCursor && <Button
      className="button--secondary"
      disabled={view.busy}
      onClick={() => {
      setCreateActor(null);
      void controller.load(true);
    }}
    >층 더 보기</Button>}
  </div>;
}
