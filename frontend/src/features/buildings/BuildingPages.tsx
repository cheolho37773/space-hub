import { FutureReservationsNote } from '../admin-reservations/FutureReservationsNote.tsx';
import { ActivationForm } from './ActivationForm.tsx';
import { OperatingPolicyPanel } from './OperatingPolicyPanel.tsx';
import type { Space } from './spaces.ts';
import { SpacesPanel } from './SpacePages.tsx';
import { DeletionDialog } from './DeletionDialog.tsx';
import { FloorsPanel } from './FloorPages.tsx';
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isFresh } from '../membership/review.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';
import { BuildingsController, buildingFieldsError, buildingQueryError, buildingReasonError, canReadBuildings } from './buildings.ts';
import type { Building, BuildingEvent, BuildingFields, BuildingFilters, BuildingView, ManagedBuilding } from './buildings.ts';

const statusLabels = { ALL: '전체', ACTIVE: '운영 중', INACTIVE: '운영 중지' };
const eventLabels = { CREATED: '건물 등록', UPDATED: '기본 정보 수정', DEACTIVATED: '운영 중지', REACTIVATED: '재활성화' };
const fieldLabels: Record<string, string> = { name: '건물명', address: '주소', locationGuide: '위치 안내', status: '운영 상태' };
const tabs = [
  { id: 'basic', label: '기본 정보' },
  { id: 'floors', label: '층' },
  { id: 'spaces', label: '공간' },
  { id: 'operating', label: '운영 시간·휴무' },
  { id: 'history', label: '변경 이력' },
] as const;
type BuildingTab = typeof tabs[number]['id'];
function time(value: string) {
  return new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' });
}
export function buildingTabIndex(index: number, key: string, count: number = tabs.length): number | null {
  if (key === 'ArrowRight') {
    return (index + 1) % count;
  }
  if (key === 'ArrowLeft') {
    return (index + count - 1) % count;
  }
  if (key === 'Home') {
    return 0;
  }
  if (key === 'End') {
    return count - 1;
  }
  return null;
}

export function BuildingForm({ building, busy, onSubmit, onCancel }: {
  building?: ManagedBuilding;
  busy: boolean;
  onSubmit: (fields: BuildingFields) => Promise<void>;
  onCancel: () => void;
}) {
  const [fields, setFields] = useState<BuildingFields>({
    name: building?.name || '', address: building?.address || '', locationGuide: building?.locationGuide || '',
  });
  const [attempted, setAttempted] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const id = useId();
  const error = buildingFieldsError(fields);
  useEffect(() => { form.current?.querySelector('input')?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (!error) await onSubmit(fields);
  }

  return <form
    ref={form}
    className="auth-form building-form"
    aria-label={building ? '건물 정보 수정' : '건물 등록'}
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <h3>{building ? '건물 정보 수정' : '운영 건물 등록'}</h3>
    <Input
      label="건물명"
      name="name"
      required
      autoComplete="off"
      value={fields.name}
      disabled={busy}
      aria-describedby={`${id}-name-count`}
      onChange={(event) => setFields({ ...fields, name: event.target.value })}
    />
    <p
      id={`${id}-name-count`}
      className="auth-help"
    >{[...fields.name.trim().replace(/\s+/gu, ' ')].length}/100자</p>
    <Input
      label="주소 (선택)"
      name="address"
      autoComplete="off"
      value={fields.address}
      disabled={busy}
      aria-describedby={`${id}-address-count`}
      onChange={(event) => setFields({ ...fields, address: event.target.value })}
    />
    <p
      id={`${id}-address-count`}
      className="auth-help"
    >{[...fields.address.trim()].length}/300자</p>
    <label className="field">
      <span>위치 안내 (선택)</span>
      <textarea
        name="locationGuide"
        value={fields.locationGuide}
        disabled={busy}
        aria-describedby={`${id}-guide-count`}
        onChange={(event) => setFields({ ...fields, locationGuide: event.target.value })}
      />
    </label>
    <p
      id={`${id}-guide-count`}
      className="auth-help"
    >{[...fields.locationGuide.trim()].length}/1000자 · 줄바꿈과 탭을 사용할 수 있습니다.</p>
    <p className="auth-help">시간대는 한국 표준시로 고정됩니다. 새 건물은 운영 중으로 등록됩니다. 불필요한 개인정보는 입력하지 마세요.</p>
    {attempted && error && <p
      role="alert"
      className="field-error"
    >{error}</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy}
      >{busy ? '저장 중…' : building ? '건물 정보 저장' : '건물 등록 확정'}</Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >입력 취소</Button>
    </div>
  </form>;
}

function BuildingTransition({ building, busy, controller, onCancel }: {
  building: ManagedBuilding;
  busy: boolean;
  controller: BuildingsController;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const id = useId();
  const error = buildingReasonError(reason);
  const label = building.status === 'ACTIVE' ? '운영 중지' : '재활성화';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (error) {
      return;
    }
    if (!confirming) {
      setConfirming(true);
      return;
    }
    if (await controller.transition(reason)) onCancel();
  }

  return <form
    className="auth-form building-transition"
    aria-label="건물 상태 변경 확인"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <h3>{label} 사유</h3>
    <p className="auth-help">{building.status === 'ACTIVE' ? '운영 중인 모든 하위 층·공간도 함께 중지됩니다.' : '건물만 활성화하며 하위 층·공간은 자동으로 복원하지 않습니다.'}</p>
    <label className="field">
      <span>상태 변경 사유</span>
      <textarea
        name="reason"
        required
        value={reason}
        disabled={busy || confirming}
        aria-describedby={`${id}-count`}
        onChange={(event) => setReason(event.target.value)}
      />
    </label>
    <p
      id={`${id}-count`}
      className="auth-help"
    >{[...reason.trim()].length}/500자 · 불필요한 개인정보는 입력하지 마세요.</p>
    {error && <p className="auth-help">{error}</p>}
    {building.status === 'ACTIVE' && <FutureReservationsNote count={building.futureReservationCount} filters={{ buildingId: building.id }} />}
    {confirming && <p role="status">{building.name} 건물을 {label}하시겠습니까? 사유가 변경 이력에 남습니다.</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={busy || !!error}
      >
        {busy ? '변경 중…' : `${label} ${confirming ? '확정' : '내용 확인'}`}
      </Button>
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={onCancel}
      >상태 변경 취소</Button>
    </div>
  </form>;
}

export function BuildingInformation({ building, children }: {
  building: Building;
  children?: ReactNode;
}) {
  return <dl className="building-fields">
    <div><dt>건물명</dt><dd>{building.name}</dd></div>
    <div><dt>주소</dt><dd>{building.address || '등록된 주소가 없습니다.'}</dd></div>
    <div><dt>시간대</dt><dd>한국 표준시</dd></div>
    {children}
  </dl>;
}
export function BuildingEventRecord({ event }: { event: BuildingEvent }) {
  const fields = [...new Set(event.changedFields.filter((field) => Object.hasOwn(fieldLabels, field)))];
  return <article className="building-event">
    <h4>{eventLabels[event.action]}</h4>
    <p className="auth-help">{event.actor.name} · {time(event.createdAt)}</p>
    {fields.length > 0 && <p>변경 항목: {fields.map((field) => fieldLabels[field]).join(' · ')}</p>}
    {event.reason && <p className="building-plain-text">{event.reason}</p>}
  </article>;
}

export function ManagedBuildingDetail({ building, view, controller, writable }: {
  building: ManagedBuilding;
  view: BuildingView;
  controller: BuildingsController;
  writable: boolean;
}) {
  const [tab, setTab] = useState<BuildingTab>('basic');
  const [operatingSpace, setOperatingSpace] = useState<Space | null>(null);
  const [editing, setEditing] = useState(false);
  const [changingStatus, setChangingStatus] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [activating, setActivating] = useState(false);
  const historyAttempted = useRef(false);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();

  useEffect(() => {
    setEditing(false);
    setChangingStatus(false);
    setDeleting(false);
    setActivating(false);
    historyAttempted.current = false;
  }, [building.id, building.version]);

  function selectTab(next: BuildingTab) {
    if (view.busy || next === tab) {
      return;
    }
    setTab(next);
    setEditing(false);
    setChangingStatus(false);
    setDeleting(false);
    setActivating(false);
    if (next === 'history' && !historyAttempted.current) {
      historyAttempted.current = true;
      if (!view.history) void controller.history();
    }
  }

  return <>
    <header className="building-detail-heading">
      <div>
        <p className="auth-help">선택한 건물</p>
        <h2>{building.name}</h2>
      </div>
      <StatusBadge tone={building.status === 'ACTIVE' ? 'success' : 'warning'}>{statusLabels[building.status]}</StatusBadge>
    </header>
    <div
      className="building-detail-tabs"
      role="tablist"
      aria-label="건물 상세 영역"
    >
      {tabs.map((item, index) => <button
        key={item.id}
        ref={(element) => { buttons.current[index] = element; }}
        type="button"
        id={`${id}-tab-${item.id}`}
        role="tab"
        aria-selected={tab === item.id}
        aria-controls={`${id}-panel-${item.id}`}
        tabIndex={tab === item.id ? 0 : -1}
        disabled={view.busy}
        onClick={() => selectTab(item.id)}
        onKeyDown={(event) => {
          const next = buildingTabIndex(index, event.key);
          if (next === null) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          selectTab(tabs[next].id);
          buttons.current[next]?.focus();
        }}
      >{item.label}</button>)}
    </div>
    {tabs.map((item) => <section
      key={item.id}
      role="tabpanel"
      id={`${id}-panel-${item.id}`}
      aria-labelledby={`${id}-tab-${item.id}`}
      hidden={tab !== item.id}
      tabIndex={0}
      className="building-tab-panel"
    >
      {tab === item.id && item.id === 'basic' && <div className="resource-basic-sections">
        <section className="resource-basic-card">
          <h3>건물 정보</h3>
          {editing
            ? <BuildingForm
              building={building}
              busy={view.busy || !writable}
              onSubmit={async (fields) => { await controller.save(fields); }}
              onCancel={() => setEditing(false)}
            />
            : <>
              <BuildingInformation building={building}>
                <div>
                  <dt>위치 안내</dt>
                  <dd className="building-plain-text">{building.locationGuide || '등록된 위치 안내가 없습니다.'}</dd>
                </div>
                <div><dt>등록 시각</dt><dd>{time(building.createdAt)}</dd></div>
                <div><dt>최근 수정</dt><dd>{time(building.updatedAt)}</dd></div>
              </BuildingInformation>
              <Button
                disabled={view.busy || !writable}
                onClick={() => {
                  setChangingStatus(false);
                  setActivating(false);
                  setEditing(true);
                }}
              >기본 정보 수정</Button>
            </>}
        </section>

        <section className="resource-basic-card">
          <h3>운영 관리</h3>
          <p>현재 {statusLabels[building.status]} 상태입니다.</p>
          <p className="floor-readonly-note">건물 중지는 운영 중인 하위 층·공간도 함께 중지합니다. 건물만 활성화하면 하위 상태는 유지됩니다. 중지는 데이터 보존이며 예약 자동 취소가 아닙니다.</p>
          <p>층·공간과 연결된 데이터의 실제 영향을 확인한 뒤 삭제할 수 있습니다.</p>
          <div className="resource-operation-actions">
            {!changingStatus && <Button
              disabled={view.busy || !writable}
              onClick={() => {
                setEditing(false);
                setActivating(false);
                setChangingStatus(true);
              }}
            >{building.status === 'ACTIVE' ? '운영 중지 준비' : '재활성화 준비'}</Button>}
            {building.status === 'ACTIVE' && <Button
              className="button--secondary"
              disabled={view.busy || !writable}
              onClick={() => {
                setEditing(false);
                setChangingStatus(false);
                setActivating(true);
              }}
            >전체 층 활성화</Button>}
            <Button
              className="button--danger"
              disabled={view.busy}
              onClick={() => {
                setEditing(false);
                setChangingStatus(false);
                setActivating(false);
                setDeleting(true);
              }}
            >건물 삭제</Button>
          </div>
          {changingStatus && <BuildingTransition
            building={building}
            busy={view.busy || !writable}
            controller={controller}
            onCancel={() => setChangingStatus(false)}
          />}
          {activating && <ActivationForm
            key={`bulk/${building.id}/${building.version}`}
            buildingId={building.id}
            target={{ kind: 'BUILDING', id: building.id, name: building.name, version: building.version }}
            active={building.status === 'ACTIVE'}
            onCancel={() => setActivating(false)}
            onDone={() => {
              setActivating(false);
              void controller.select(building.id);
            }}
          />}
          {deleting && <DeletionDialog
            buildingId={building.id}
            target={{ kind: 'BUILDING', id: building.id, name: building.name, version: building.version }}
            onClose={() => setDeleting(false)}
            onReload={() => { void controller.search(view.filters); }}
          />}
        </section>
      </div>}
      {tab === item.id && item.id === 'floors' && <FloorsPanel
        key={`floors/${building.id}/${building.version}`}
        building={building}
        admin
        parentWritable={writable}
      />}
      {tab === item.id && item.id === 'spaces' && <SpacesPanel
        building={building}
        admin
        parentWritable={writable}
        onParentRefresh={(value) => controller.acceptRefreshed(value)}
        onParentMissing={() => controller.clearSelection()}
        onOperating={(space) => {
          setOperatingSpace(space);
          selectTab('operating');
        }}
      />}
      {tab === item.id && item.id === 'operating' && <OperatingPolicyPanel
        key={building.id}
        building={building}
        initialSpace={operatingSpace}
        admin
        onParentRefresh={(value) => controller.acceptRefreshed(value)}
        onParentMissing={() => controller.clearSelection()}
      />}
      {tab === item.id && item.id === 'history' && <>
        <h3>변경 이력</h3>
        <Button
          className="button--secondary"
          disabled={view.busy}
          onClick={() => { void controller.history(); }}
        >변경 이력 새로고침</Button>
        {view.busy && <p role="status">{view.history ? '기존 이력을 표시하며 최신 내용을 확인하고 있습니다…' : '변경 이력을 불러오고 있습니다…'}</p>}
        {view.historyMessage && <p
          role="alert"
          className="field-error"
        >{view.historyMessage}</p>}
        {!view.history && !view.busy && !view.historyMessage && <p>변경 이력을 확인해 주세요.</p>}
        {view.history?.items.length === 0 && <p className="auth-help">기록된 변경 이력이 없습니다.</p>}
        {view.history?.items.map((event) => <BuildingEventRecord
          key={event.id}
          event={event}
        />)}
        {view.history?.nextCursor && <Button
          disabled={view.busy}
          onClick={() => { void controller.history(true); }}
        >변경 이력 더 보기</Button>}
      </>}
    </section>)}
  </>;
}

export function PublicBuildingDetail({ building, onParentRefresh, onParentMissing }: {
  building: Building;
  onParentRefresh?: (building: Building) => void;
  onParentMissing?: () => void;
}) {
  const [tab, setTab] = useState(0);
  const [operatingSpace, setOperatingSpace] = useState<Space | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const labels = ['건물 안내', '층', '공간', '운영 시간·휴무'];
  return <>
    <header className="building-detail-heading"><h2>{building.name}</h2></header>
    <div
      className="building-detail-tabs building-public-tabs"
      role="tablist"
      aria-label="건물 안내 영역"
    >
      {labels.map((label, index) => <button
        key={label}
        type="button"
        role="tab"
        ref={(element) => { buttons.current[index] = element; }}
        id={`${id}-tab-${index}`}
        aria-controls={`${id}-panel-${index}`}
        aria-selected={tab === index}
        tabIndex={tab === index ? 0 : -1}
        onClick={() => setTab(index)}
        onKeyDown={(event) => {
          const next = buildingTabIndex(index, event.key, labels.length);
          if (next !== null) {
            event.preventDefault();
            event.stopPropagation();
            setTab(next);
            buttons.current[next]?.focus();
          }
        }}
      >{label}</button>)}
    </div>
    {labels.map((label, index) => <section
      key={label}
      role="tabpanel"
      id={`${id}-panel-${index}`}
      aria-labelledby={`${id}-tab-${index}`}
      hidden={tab !== index}
      tabIndex={0}
      className="building-tab-panel"
    >
      {tab === index && (index === 0
        ? <><BuildingInformation building={building}>
          <div>
            <dt>위치 안내</dt>
            <dd className="building-plain-text">{building.locationGuide || '등록된 위치 안내가 없습니다.'}</dd>
          </div>
        </BuildingInformation>
        </>
        : index === 1 ? <FloorsPanel building={building} /> : index === 2 ? <SpacesPanel
          building={building}
          onParentRefresh={onParentRefresh}
          onParentMissing={onParentMissing}
          onOperating={(space) => { setOperatingSpace(space); setTab(3); }}
        /> : <OperatingPolicyPanel
          key={building.id}
          building={building}
          initialSpace={operatingSpace}
          admin={false}
          onParentRefresh={onParentRefresh}
          onParentMissing={onParentMissing}
        />)}
    </section>)}
  </>;
}

export function BuildingsPage({ admin = false }: { admin?: boolean }) {
  const session = useAuth();
  const [controller] = useState(() => new BuildingsController(session.controller, admin));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<BuildingFilters['status']>(admin ? 'ALL' : 'ACTIVE');
  const [creating, setCreating] = useState(false);
  const [, setClock] = useState(Date.now());
  const allowed = canReadBuildings(session.auth, admin);
  const writable = admin && isFresh(session.auth) && !view.uncertain;
  const queryError = buildingQueryError(q);

  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    setQ('');
    setStatus(admin ? 'ALL' : 'ACTIVE');
    setCreating(false);
    if (allowed && session.ready && !session.busy) void controller.search({ q: '', status: admin ? 'ALL' : 'ACTIVE' });
  }, [admin, allowed, controller, session.auth, session.ready, session.busy]);
  useEffect(() => {
    const until = session.auth?.mfa.freshUntil;
    if (!until) {
      return;
    }
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(until) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [session.auth?.mfa.freshUntil]);

  async function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (queryError) {
      return;
    }
    setCreating(false);
    await controller.search({ q, status });
  }

  return <div className="page building-page">
    <div className="page-heading">
      <div>
        <h1>{admin ? '건물 관리' : '건물 안내'}</h1>
        <p>{admin ? '건물 정보와 운영 상태를 관리합니다.' : '운영 중인 건물의 주소와 위치 안내를 확인하세요.'}</p>
      </div>
      {allowed && admin && <Button
        disabled={view.busy || !writable}
        onClick={() => {
          controller.clearSelection();
          setCreating(true);
        }}
      >새 건물 등록</Button>}
    </div>
    {!allowed
      ? <Feedback
        title={admin ? '운영자 추가 인증이 필요합니다' : '승인된 계정으로 로그인해 주세요'}
        description="현재 계정 상태에서 허용된 절차를 이용한 뒤 다시 확인하세요. 복구 전용·임시 비밀번호 세션에서는 건물 정보를 이용할 수 없습니다."
      >
        <LinkButton to={session.auth?.user ? admin ? '/security/mfa' : '/account-status' : '/login'}>계정 확인</LinkButton>
      </Feedback>
      : <>
        {admin && !isFresh(session.auth) && <Feedback
          tone="warning"
          title="건물 변경 전 추가 인증이 필요합니다"
          description="목록·상세·이력은 계속 확인할 수 있습니다. 계정 보안에서 현재 정책에 맞는 인증 후 직접 변경해 주세요."
        >
          <LinkButton to="/security/mfa">계정 보안으로 이동</LinkButton>
        </Feedback>}
        <form
          className="review-actions building-toolbar"
          onSubmit={(event) => { void search(event); }}
        >
          <Input
            label="건물 검색"
            name="q"
            autoComplete="off"
            value={q}
            disabled={view.busy}
            onChange={(event) => setQ(event.target.value)}
          />
          {admin && <label className="field">
            <span>운영 상태 필터</span>
            <select
              name="status"
              value={status}
              disabled={view.busy}
              onChange={(event) => setStatus(event.target.value as BuildingFilters['status'])}
            >
              <option value="ALL">전체</option>
              <option value="ACTIVE">운영 중</option>
              <option value="INACTIVE">운영 중지</option>
            </select>
          </label>}
          <Button
            type="submit"
            disabled={view.busy || !!queryError}
          >건물 검색</Button>
          <Button
            className="button--secondary"
            disabled={view.busy}
            onClick={() => {
              setCreating(false);
              void controller.search(view.filters);
            }}
          >목록 새로 확인</Button>
        </form>
        {queryError && <p
          role="alert"
          className="field-error"
        >{queryError}</p>}
        <p
          role="status"
          aria-live="polite"
          className="building-message"
        >
          {view.message || (view.busy ? '건물 정보를 확인하고 있습니다…' : admin ? '변경할 건물을 선택하거나 새 건물을 등록하세요.' : '목록에서 건물을 선택해 상세 안내를 확인하세요.')}
        </p>
        {view.uncertain && <Feedback
          tone="warning"
          title="처리 결과를 먼저 확인하세요"
          description="자동으로 다시 제출하지 않습니다. 목록 또는 선택한 건물을 새로 조회한 뒤 직접 다시 결정하세요."
        />}
        {creating && <section className="auth-card building-create-card">
          <BuildingForm
            busy={view.busy || !writable}
            onSubmit={async (fields) => { if (await controller.save(fields, true)) setCreating(false); }}
            onCancel={() => setCreating(false)}
          />
        </section>}
        <div
          className="building-workspace"
          aria-busy={view.busy}
        >
          <section
            className="auth-card building-list"
            aria-label="건물 목록"
          >
            <div className="building-list-heading">
              <h2>{admin ? '관리 건물' : '운영 건물'}</h2>
              {view.list && <span>{view.list.items.length}건 표시 중</span>}
            </div>
            {!view.list && <p className="auth-help">목록을 확인해 주세요.</p>}
            {view.list?.items.length === 0 && <p className="auth-help">검색 조건에 맞는 건물이 없습니다.</p>}
            {view.list?.items.map((building) => <Button
              key={building.id}
              className="building-list-row button--secondary"
              disabled={view.busy}
              aria-pressed={view.selected?.id === building.id}
              onClick={() => {
                setCreating(false);
                void controller.select(building.id);
              }}
            >
              <span>
                <strong>{building.name}</strong>
                <small>{building.address || '주소 안내 없음'}</small>
              </span>
              {admin && 'status' in building && <StatusBadge tone={building.status === 'ACTIVE' ? 'success' : 'warning'}>
                {statusLabels[building.status]}
              </StatusBadge>}
            </Button>)}
            {view.list?.nextCursor && <Button
              className="button--secondary"
              disabled={view.busy}
              onClick={() => { void controller.search(view.filters, true); }}
            >건물 더 보기</Button>}
          </section>
          <section
            className="auth-card building-detail"
            aria-label="선택한 건물 상세"
          >
            {!view.selected && <div className="building-detail-empty">
              <h2>건물 상세</h2>
              <p>목록에서 건물을 선택하면 안내를 확인할 수 있습니다.</p>
            </div>}
            {view.selected && (admin
              ? <ManagedBuildingDetail
                key={`detail/${view.selected.id}`}
                building={view.selected as ManagedBuilding}
                view={view}
                controller={controller}
                writable={writable}
              />
              : <PublicBuildingDetail
                key={`public/${view.selected.id}`}
                building={view.selected}
                onParentRefresh={(value) => controller.acceptRefreshed(value)}
                onParentMissing={() => controller.clearSelection()}
              />)}
          </section>
        </div>
      </>}
  </div>;
}
