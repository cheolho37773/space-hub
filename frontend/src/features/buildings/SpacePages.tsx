import { FutureReservationsNote } from '../admin-reservations/FutureReservationsNote.tsx';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import type { AuthState } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { SpacePhotos } from './SpacePhotos.tsx';
import { OperatingHours } from './OperatingHours.tsx';
import { DeletionDialog } from './DeletionDialog.tsx';
import type { Floor } from './floors.ts';
import type { Building, ManagedBuilding } from './buildings.ts';
import { buildingReasonError } from './buildings.ts';
import { SpacesController, spaceFieldsError, spaceTypes } from './spaces.ts';
import type { Amenity, ManagedSpace, Space, SpaceFields, SpaceStatus, SpaceView } from './spaces.ts';

export function SpaceForm({ floor, space, amenities, busy, blocked, onSave, onCancel }: {
  floor: Floor;
  space?: ManagedSpace;
  amenities: Amenity[];
  busy: boolean;
  blocked: boolean;
  onSave: (fields: SpaceFields) => Promise<void>;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<SpaceFields>({
    name: space?.name ?? '', type: space?.type ?? 'MEETING_ROOM', capacity: String(space?.capacity ?? 1),
    guide: space?.guide ?? '', amenityIds: space?.amenities.map((item) => item.id) ?? [],
  });
  const [attempted, setAttempted] = useState(false);
  const error = spaceFieldsError(fields);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  useEffect(() => { form.current?.querySelector('input')?.focus(); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!busy && !blocked && !error) await onSave(fields);
  }
  return <form
    ref={form}
    className="auth-form space-form"
    aria-label={space ? '공간 수정' : '공간 등록'}
    onSubmit={(event) => { void submit(event); }}
  >
    <h4>{space ? '공간 정보 수정' : '새 공간 등록'}</h4>
    <p className="auth-help">소속 층: {floor.name} · 등록 후 다른 층으로 이동할 수 없습니다.</p>
    <Input
      label="공간 이름"
      name="spaceName"
      required
      value={fields.name}
      disabled={busy || blocked}
      autoComplete="off"
      aria-describedby={`${id}-name`}
      onChange={(event) => setFields({ ...fields, name: event.target.value })}
    />
    <p
      id={`${id}-name`}
      className="auth-help"
    >{[...fields.name.trim().replace(/\s+/gu, ' ')].length}/100자 · 같은 층의 회의실·상담실 이름은 겹칠 수 없습니다.</p>
    <label className="field"><span>공간 유형</span>
      <select
        name="type"
        value={fields.type}
        disabled={busy || blocked}
        onChange={(event) => setFields({ ...fields, type: event.target.value as SpaceFields['type'] })}
      >
        <option value="MEETING_ROOM">회의실</option><option value="CONSULTATION_ROOM">상담실</option>
      </select>
    </label>
    <Input
      label="정원"
      name="capacity"
      type="number"
      required
      min={1}
      max={1000}
      step={1}
      value={fields.capacity}
      disabled={busy || blocked}
      onChange={(event) => setFields({ ...fields, capacity: event.target.value })}
    />
    <fieldset
      className="space-amenities"
      disabled={busy || blocked}
    >
      <legend>설비 (선택)</legend>
      {amenities.map((item) => <label key={item.id}>
        <input
          type="checkbox"
          name="amenityIds"
          value={item.id}
          checked={fields.amenityIds.includes(item.id)}
          onChange={(event) => setFields({
            ...fields,
            amenityIds: event.target.checked
              ? [...fields.amenityIds, item.id]
              : fields.amenityIds.filter((id) => id !== item.id),
          })}
        />
        <span>{item.name}</span>
      </label>)}
    </fieldset>
    <label className="field"><span>이용 안내 (선택)</span>
      <textarea
        name="guide"
        value={fields.guide}
        disabled={busy || blocked}
        aria-describedby={`${id}-guide`}
        onChange={(event) => setFields({ ...fields, guide: event.target.value })}
      />
    </label>
    <p
      id={`${id}-guide`}
      className="auth-help"
    >{[...fields.guide.trim()].length}/1000자 · 불필요한 개인정보는 입력하지 마세요.</p>
    {attempted && error && <p
      role="alert"
      className="field-error"
    >{error}</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || blocked}
      >{busy ? '저장 중…' : space ? '공간 정보 저장' : '공간 등록 확정'}</Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >공간 입력 취소</Button>
    </div>
  </form>;
}

export function SpaceInformation({ space, admin }: { space: Space; admin: boolean }) {
  return <div className="space-information">
    <dl className="building-fields">
      <div><dt>유형</dt><dd>{spaceTypes[space.type]}</dd></div>
      <div><dt>정원</dt><dd>{space.capacity}명</dd></div>
      {admin && 'status' in space && <div>
        <dt>운영 상태</dt>
        <dd>{space.status === 'ACTIVE' ? '운영 중' : '운영 중지'}</dd>
      </div>}
      <div>
        <dt>설비</dt>
        <dd>{space.amenities.length ? space.amenities.map((item) => item.name).join(' · ') : '등록된 설비가 없습니다.'}</dd>
      </div>
      <div>
        <dt>이용 안내</dt>
        <dd className="building-plain-text">{space.guide || '등록된 이용 안내가 없습니다.'}</dd>
      </div>
    </dl>
  </div>;
}
function SpaceTransition({ space, busy, blocked, controller, onCancel }: {
  space: ManagedSpace;
  busy: boolean;
  blocked: boolean;
  controller: SpacesController;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const error = buildingReasonError(reason);
  const label = space.status === 'ACTIVE' ? '운영 중지' : '재활성화';
  return <form
    className="auth-form space-form"
    aria-label="공간 상태 변경"
    onSubmit={async (event) => {
    event.preventDefault();
    if (error || busy || blocked) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    if (await controller.transition(reason)) onCancel();
  }}
  >
    <h4>공간 {label}</h4>
    {space.status === 'ACTIVE' && <FutureReservationsNote scope={{ buildingId: space.buildingId, spaceId: space.id }} filters={{ buildingId: space.buildingId, spaceId: space.id }} />}
    <label className="field"><span>공간 상태 변경 사유</span><textarea
      name="spaceReason"
      required
      value={reason}
      disabled={busy || blocked || confirming}
      onChange={(event) => setReason(event.target.value)}
    /></label>
    <p className="auth-help">{[...reason.trim()].length}/500자</p>
    {confirming && <p role="status">{space.name} 공간을 {label}하시겠습니까?</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || blocked || !!error}
      >{`공간 ${label} ${confirming ? '확정' : '내용 확인'}`}</Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >공간 상태 변경 취소</Button>
    </div>
  </form>;
}
function SpaceScope({ building, floor, admin, parentWritable, controller, view, onOperating }: {
  building: Building | ManagedBuilding;
  floor: Floor;
  admin: boolean;
  parentWritable: boolean;
  controller: SpacesController;
  view: SpaceView;
  onOperating?: (space: Space) => void;
}) {
  const session = useAuth();
  const id = useId();
  const [editor, setEditor] = useState<{ auth: AuthState | null; space: ManagedSpace | null } | null>(null);
  const [changing, setChanging] = useState(false);
  const [deletion, setDeletion] = useState<ManagedSpace | null>(null);
  const form = editor?.auth === session.auth ? editor : null;
  const active = !admin || ('status' in building && building.status === 'ACTIVE'
    && 'status' in floor && floor.status === 'ACTIVE');
  const writable = admin && active && parentWritable && isFresh(session.auth) && !view.blocked && !view.parentChanged;
  function reset() {
    setEditor(null);
    setChanging(false);
    setDeletion(null);
  }
  const selectedVersion = view.selected && 'version' in view.selected ? view.selected.version : null;
  useEffect(() => {
    reset();
  }, [view.selected?.id, selectedVersion, session.auth]);

  return <div className="space-scope">
    <div className="space-toolbar">
      {admin && <Button
        disabled={view.busy || !writable || !view.amenities}
        onClick={() => {
          reset();
          setEditor({ auth: session.auth, space: null });
        }}
      >공간 등록</Button>}
    </div>
    {admin && !active && <p className="floor-readonly-note">건물 또는 층이 운영 중지되어 공간은 조회만 가능합니다.</p>}
    {admin && active && !isFresh(session.auth) && <p className="floor-readonly-note">공간 변경 전 계정 보안에서 현재 정책에 맞는 추가 인증을 완료해 주세요. 조회는 계속 이용할 수 있습니다.</p>}
    {view.message && <p
      role={view.blocked ? 'alert' : 'status'}
      className="floor-message"
    >{view.message}</p>}
    {view.blocked && <p className="auth-help">자동으로 다시 제출하지 않습니다. 목록을 새로 확인하고 직접 결정해 주세요.</p>}
    {view.parentChanged && <p role="alert">건물 목록에서 현재 건물을 다시 선택한 뒤 변경해 주세요.</p>}
    {view.busy && <p role="status">공간 정보를 불러오고 있습니다…</p>}
    {view.items?.length === 0 && !view.busy && <p className="auth-help">조건에 맞는 공간이 없습니다.</p>}
    {view.items && <ul
      className="space-list"
      aria-label="공간 목록"
    >
      {view.items.map((space) => <li
        key={space.id}
        className="space-accordion-item"
      >
        <Button
          id={`${id}-header-${space.id}`}
          className="button--secondary space-accordion-trigger"
          disabled={view.busy}
          aria-expanded={space.id === view.selected?.id}
          aria-controls={`${id}-detail-${space.id}`}
          onClick={() => {
            reset();
            if (space.id === view.selected?.id) {
              controller.deselect();
            } else {
              void controller.select(space.id);
            }
          }}
        >
          <span className="space-accordion-summary">
            <strong>{space.name}</strong>
            <small>{spaceTypes[space.type]} · 정원 {space.capacity}명</small>
          </span>
          {admin && 'status' in space && <span className="space-accordion-status">
            {space.status === 'ACTIVE' ? '운영 중' : '운영 중지'}
          </span>}
          <span className="space-accordion-indicator" aria-hidden="true">{space.id === view.selected?.id ? '−' : '+'}</span>
        </Button>
        {view.selected && space.id === view.selected.id && <section
          id={`${id}-detail-${space.id}`}
          role="region"
          className="space-detail-card"
          aria-labelledby={`${id}-header-${space.id}`}
        >
          <SpaceInformation
            space={view.selected}
            admin={admin}
          />
          {admin || onOperating ? <Button className="button--secondary" disabled={view.busy || !onOperating}
            onClick={() => { if (view.selected) onOperating?.(view.selected); }}
          >{admin ? '이 공간 운영 설정' : '운영 시간·휴무 보기'}</Button> : <OperatingHours
            key={view.selected.id}
            target={{ scope: 'SPACE', buildingId: view.selected.buildingId,
              floorId: view.selected.floorId, targetId: view.selected.id }}
            admin={admin}
            onChanged={() => { void controller.select(space.id); }}
          />}
          <SpacePhotos
            space={view.selected}
            admin={admin}
            active={active && parentWritable && !view.blocked && !view.parentChanged && (!admin || (view.selected as ManagedSpace).status === 'ACTIVE')}
            onSpace={(latest) => controller.acceptPhotoSpace(latest)}
          />
          {admin && <div className="review-actions">
            <Button
              disabled={view.busy || !writable}
              onClick={() => {
                reset();
                setEditor({ auth: session.auth, space: view.selected as ManagedSpace });
              }}
            >공간 정보 수정</Button>
            <Button
              className="button--secondary"
              disabled={view.busy || !writable}
              onClick={() => {
                reset();
                setChanging(true);
              }}
            >
              {(view.selected as ManagedSpace).status === 'ACTIVE' ? '공간 운영 중지 준비' : '공간 재활성화 준비'}
            </Button>
            <Button
              className="button--danger"
              disabled={view.busy}
              onClick={() => {
                reset();
                setDeletion(view.selected as ManagedSpace);
              }}
            >공간 삭제</Button>
          </div>}
          {deletion && <DeletionDialog
            buildingId={building.id}
            floorId={floor.id}
            target={{ kind: 'SPACE', id: deletion.id, name: deletion.name, version: deletion.version }}
            onClose={() => setDeletion(null)}
            onReload={() => {
              reset();
              void controller.refresh(floor.id);
            }}
          />}
          {changing && admin && <SpaceTransition
            key={`state/${view.selected.id}/${(view.selected as ManagedSpace).version}`}
            space={view.selected as ManagedSpace}
            busy={view.busy}
            blocked={!writable}
            controller={controller}
            onCancel={() => setChanging(false)}
          />}
          {form && form.space && form.space.id === space.id && view.amenities && <SpaceForm
            key={`edit/${form.space.id}/${form.space.version}`}
            floor={floor}
            space={form.space}
            amenities={view.amenities}
            busy={view.busy}
            blocked={!writable}
            onSave={async (fields) => {
              if (await controller.save(fields, form.space ?? undefined)) {
                reset();
              }
            }}
            onCancel={reset}
          />}
        </section>}
      </li>)}
    </ul>}
    {view.nextCursor && <Button
      className="button--secondary"
      disabled={view.busy}
      onClick={() => {
        reset();
        void controller.load(view.status, true);
      }}
    >공간 더 보기</Button>}
    {form && !form.space && view.amenities && <SpaceForm
      key="create"
      floor={floor}
      amenities={view.amenities}
      busy={view.busy}
      blocked={!writable}
      onSave={async (fields) => {
        if (await controller.save(fields)) {
          reset();
        }
      }}
      onCancel={reset}
    />}
  </div>;
}
export function SpacesPanel({ building, admin = false, parentWritable = true, onParentRefresh, onParentMissing, onOperating }: {
  building: Building | ManagedBuilding;
  admin?: boolean;
  parentWritable?: boolean;
  onParentRefresh?: (building: Building | ManagedBuilding) => void;
  onParentMissing?: () => void;
  onOperating?: (space: Space) => void;
}) {
  const session = useAuth();
  const [controller] = useState(() => new SpacesController(
    session.controller, building, null, admin, undefined, onParentRefresh, onParentMissing
  ));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    if (session.ready && !session.busy && !session.logoutUncertain) {
      void controller.refresh();
    }
  }, [controller, session.auth, session.ready, session.busy, session.logoutUncertain]);
  const selected = view.floor;
  const options = [...(view.floors?.items ?? [])];
  if (selected && !options.some((floor) => floor.id === selected.id)) {
    options.push(selected);
  }
  return <div className="space-section">
    <h3>공간</h3>
    <div className="space-floor-selector">
      <label className="field">
        <span>공간을 조회할 층</span>
        <select
          name="spaceFloorId"
          value={selected?.id ?? ''}
          disabled={view.busy}
          onChange={(event) => { void controller.refresh(event.target.value || null); }}
        >
          <option value="">층 선택</option>
          {options.map((floor) => <option
            key={floor.id}
            value={floor.id}
          >{floor.name}</option>)}
        </select>
      </label>
      {admin && <label className="field">
        <span>공간 운영 상태 필터</span>
        <select
          name="spaceStatus"
          value={view.status}
          disabled={view.busy}
          onChange={(event) => { void controller.refresh(selected?.id ?? null, event.target.value as SpaceStatus); }}
        >
          <option value="ALL">전체</option><option value="ACTIVE">운영 중</option><option value="INACTIVE">운영 중지</option>
        </select>
      </label>}
      <Button
        className="button--secondary"
        disabled={view.busy}
        onClick={() => { void controller.refresh(); }}
      >층·공간 새로고침</Button>
      {view.floors?.nextCursor && <Button
        className="button--secondary"
        disabled={view.busy}
        onClick={() => { void controller.moreFloors(); }}
      >층 더 보기</Button>}
    </div>
    {view.busy && <p role="status">부모·층·공간 정보를 확인하고 있습니다…</p>}
    {!selected && view.message && <p
      role="alert"
      className="floor-message"
    >{view.message}</p>}
    {view.floors?.items.length === 0 && !view.busy && <p className="auth-help">등록된 층이 없습니다.</p>}
    {!selected && !view.busy && <p className="auth-help">층을 선택하면 공간 목록을 확인할 수 있습니다.</p>}
    {selected && view.building && <SpaceScope
      key={`${selected.buildingId}/${selected.id}`}
      building={view.building}
      floor={selected}
      admin={admin}
      parentWritable={parentWritable}
      controller={controller}
      view={view}
      onOperating={onOperating}
    />}
  </div>;
}
