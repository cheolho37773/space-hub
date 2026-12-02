import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { OperatingHours } from './OperatingHours.tsx';
import type { Building, ManagedBuilding } from './buildings.ts';
import { SpacesController } from './spaces.ts';
import type { Space } from './spaces.ts';

export function OperatingPolicyPanel({ building, initialSpace, admin = false, onParentRefresh, onParentMissing }: {
  building: Building | ManagedBuilding;
  admin?: boolean;
  initialSpace: Space | null;
  onParentRefresh?: (value: Building | ManagedBuilding) => void;
  onParentMissing?: () => void;
}) {
  const session = useAuth();
  const [scope, setScope] = useState<'BUILDING' | 'FLOOR' | 'SPACE'>(initialSpace ? 'SPACE' : 'BUILDING');
  const [controller] = useState(() => new SpacesController(
    session.controller, building, null, admin, undefined,
    onParentRefresh, onParentMissing
  ));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    let active = true;
    if (session.ready && !session.busy && !session.logoutUncertain) {
      void (async () => {
        await controller.refresh(initialSpace?.floorId ?? null);
        if (active && initialSpace) await controller.select(initialSpace.id);
      })();
    }
    return () => { active = false; };
  }, [controller, session.auth, session.ready, session.busy, session.logoutUncertain, initialSpace]);

  const floors = [...(view.floors?.items ?? [])];
  if (view.floor && !floors.some(item => item.id === view.floor?.id)) floors.push(view.floor);
  const spaces = [...(view.items ?? [])];
  if (view.selected && !spaces.some(item => item.id === view.selected?.id)) spaces.push(view.selected);
  const space = scope === 'SPACE' ? view.selected : null;
  async function refreshTarget() {
    const selected = view.selected;
    await controller.refresh(view.floor?.id ?? null);
    if (selected) await controller.select(selected.id);
  }

  return <div className="operating-policy-panel">
    <h3>{admin ? '운영 시간·휴무 관리' : '운영 시간·휴무 조회'}</h3>
    <p className="auth-help">{admin ? '건물 기본 설정을 모든 공간에 적용합니다. 다른 설정이 필요한 층이나 공간만 예외를 지정하세요.' : '건물·층·공간을 선택해 실제 적용 운영 시간과 휴무를 확인하세요.'}</p>
    <div className="space-floor-selector">
      <label className="field">
        <span>{admin ? '관리 대상' : '조회 대상'}</span>
        <select name="operatingScope" value={scope} disabled={view.busy}
          onChange={event => {
            controller.deselect();
            setScope(event.target.value as 'BUILDING' | 'FLOOR' | 'SPACE');
          }}>
          <option value="BUILDING">{admin ? '건물 기본 설정' : '건물'}</option>
          <option value="FLOOR">{admin ? '층별 예외' : '층'}</option>
          <option value="SPACE">{admin ? '공간별 예외' : '공간'}</option>
        </select>
      </label>
      {scope !== 'BUILDING' && <>
        <label className="field">
          <span>층</span>
          <select name="operatingFloor" value={view.floor?.id ?? ''} disabled={view.busy}
            onChange={event => { void controller.refresh(event.target.value || null); }}>
            <option value="">층 선택</option>
            {floors.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        {view.floors?.nextCursor && <Button className="button--secondary" disabled={view.busy}
          onClick={() => { void controller.moreFloors(); }}>층 더 보기</Button>}
        {scope === 'SPACE' && view.floor && <label className="field">
          <span>공간</span>
          <select name="operatingSpace" value={space?.id ?? ''} disabled={view.busy}
            onChange={event => {
              if (event.target.value) void controller.select(event.target.value);
              else controller.deselect();
            }}>
            <option value="">공간 선택</option>
            {spaces.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>}
        {scope === 'SPACE' && view.nextCursor && <Button className="button--secondary" disabled={view.busy}
          onClick={() => { void controller.load(view.status, true); }}>공간 더 보기</Button>}
      </>}
      <Button className="button--secondary" disabled={view.busy}
        onClick={() => { void refreshTarget(); }}>{admin ? '관리 대상 다시 확인' : '조회 대상 다시 확인'}</Button>
    </div>
    {view.busy && <p role="status">{admin ? '관리 대상을 확인하고 있습니다…' : '조회 대상을 확인하고 있습니다…'}</p>}
    {view.message && <p role="alert">{view.message}</p>}
    {scope !== 'BUILDING' && !view.busy && !view.message && !(scope === 'FLOOR' ? view.floor : space) && <p className="auth-help">
      {view.floors?.items.length === 0 ? '등록된 층이 없습니다.'
        : view.floor && view.items?.length === 0 ? '이 층에 등록된 공간이 없습니다.' : '층과 공간을 선택해 주세요.'}
    </p>}
    {!view.busy && view.building && (scope === 'BUILDING' || scope === 'FLOOR' && view.floor || space) && <>
      <h4 className="operating-target-name">{space ? `${view.floor?.name} · ${space.name}` : scope === 'FLOOR' ? `${view.floor?.name}${admin ? ' · 층별 설정' : ''}` : `${view.building.name}${admin ? ' · 건물 기본 설정' : ''}`}</h4>
      <OperatingHours
        key={space?.id ?? (scope === 'FLOOR' ? view.floor!.id : building.id)}
        target={space ? { scope: 'SPACE', buildingId: building.id, floorId: space.floorId, targetId: space.id }
          : scope === 'FLOOR' ? { scope: 'FLOOR', buildingId: building.id, targetId: view.floor!.id }
          : { scope: 'BUILDING', buildingId: building.id, targetId: building.id }}
        admin={admin}
        onChanged={() => { void refreshTarget(); }}
      />
    </>}
  </div>;
}
