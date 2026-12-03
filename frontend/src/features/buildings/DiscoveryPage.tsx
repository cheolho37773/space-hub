import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { canReadBuildings, parseBuilding, type Building } from './buildings.ts';
import { parseFloorPage, type Floor } from './floors.ts';
import { parseAmenities, responseObject, spaceTypes, type Amenity } from './spaces.ts';
import { SpacePhotos } from './SpacePhotos.tsx';
import { OperatingHours } from './OperatingHours.tsx';
import { discoveryError, discoveryMessage, discoveryParams, discoveryRequest, filtersFrom, parseDiscovery, type DiscoveryPage as SearchPage, type DiscoverySpace } from './discovery.ts';
import { Button } from '../../shared/ui/Button.tsx';

export function DiscoveryPage() {
  const session = useAuth();
  const [params, setParams] = useSearchParams();
  const buildingId = params.get('buildingId') ?? '';
  const [fields, setFields] = useState(() => filtersFrom(params));
  const [buildings, setBuildings] = useState<Building[]>([]);
  const [buildingCursor, setBuildingCursor] = useState<string | null>(null);
  const [floors, setFloors] = useState<Floor[]>([]);
  const [floorCursor, setFloorCursor] = useState<string | null>(null);
  const [amenities, setAmenities] = useState<Amenity[]>([]);
  const [metadataError, setMetadataError] = useState('');
  const [metadataBusy, setMetadataBusy] = useState(false);
  const [page, setPage] = useState<SearchPage | null>(null);
  const [selected, setSelected] = useState<DiscoverySpace | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const metadataRequest = useRef<AbortController | null>(null);
  const allowed = canReadBuildings(session.auth) && !session.logoutUncertain;
  const identity = `${session.auth?.user?.id}:${session.auth?.access}:${session.auth?.user?.role}:${allowed}`;
  const queryKey = params.toString();
  const applied = params.get('search') === '1';

  async function metadata(kind: 'buildings' | 'floors', more = false, signal?: AbortSignal) {
    const cursor = more ? kind === 'buildings' ? buildingCursor : floorCursor : null;
    const query = new URLSearchParams({ limit: '50' });
    if (cursor) query.set('cursor', cursor);
    const path = kind === 'buildings' ? '/api/buildings' : `/api/buildings/${buildingId}/floors`;
    const body = responseObject(await discoveryRequest(`${path}?${query}`, signal!));
    if (kind === 'buildings') {
      if (!Array.isArray(body.items) || !(body.nextCursor === null || typeof body.nextCursor === 'string')) throw new Error('Invalid building list');
      const rows = body.items.map(value => parseBuilding(value));
      if (!signal?.aborted) { setBuildings(previous => more ? [...previous, ...rows] : rows); setBuildingCursor(body.nextCursor as string | null); }
    } else {
      const result = parseFloorPage(body, buildingId, false);
      if (!signal?.aborted) { setFloors(previous => more ? [...previous, ...result.items] : result.items); setFloorCursor(result.nextCursor); }
    }
  }
  async function handleFailure(failure: unknown, signal: AbortSignal, metadata = false) {
    if (signal.aborted) return;
    if (metadata) setMetadataError(discoveryMessage(failure));
    else { setPage(null); setSelected(null); setError(discoveryMessage(failure)); }
    if (failure instanceof AuthError && (failure.status === 401 || failure.status === 403)) {
      setPage(null); setSelected(null);
      await session.controller.refresh(true);
    }
  }
  useEffect(() => {
    if (!allowed) { setBuildings([]); setAmenities([]); return; }
    const run = new AbortController();
    setMetadataError('');
    void Promise.all([
      metadata('buildings', false, run.signal),
      discoveryRequest('/api/amenities', run.signal).then(value => { const rows = parseAmenities(value); if (!run.signal.aborted) setAmenities(rows); }),
    ]).catch(failure => handleFailure(failure, run.signal, true));
    return () => run.abort();
  }, [identity, revision]);
  useEffect(() => {
    metadataRequest.current?.abort(); setMetadataBusy(false); setMetadataError('');
    setFloors([]); setFloorCursor(null);
    if (!allowed || !buildingId) return;
    const run = new AbortController();
    void metadata('floors', false, run.signal).catch(failure => handleFailure(failure, run.signal, true));
    return () => run.abort();
  }, [buildingId, identity, revision]);
  useEffect(() => {
    setFields(filtersFrom(new URLSearchParams(queryKey)));
    setSelected(null); setPage(null); setError('');
    request.current?.abort();
    if (!allowed || !buildingId || !applied) { setBusy(false); return; }
    void search(false, new URLSearchParams(queryKey));
    return () => request.current?.abort();
  }, [queryKey, identity, revision]);
  useEffect(() => () => metadataRequest.current?.abort(), []);

  async function search(more = false, source = params) {
    request.current?.abort();
    const run = new AbortController(); request.current = run;
    setBusy(true); setError(''); setSelected(null);
    const query = discoveryParams(filtersFrom(source));
    if (more && page?.nextCursor) query.set('cursor', page.nextCursor);
    try {
      const result = parseDiscovery(await discoveryRequest(`/api/buildings/${buildingId}/spaces/search?${query}`, run.signal), buildingId);
      if (!run.signal.aborted) setPage(previous => ({ ...result, items: more ? [...(previous?.items ?? []), ...result.items] : result.items }));
    } catch (failure) { await handleFailure(failure, run.signal); }
    finally { if (!run.signal.aborted) setBusy(false); }
  }
  async function moreMetadata(kind: 'buildings' | 'floors') {
    metadataRequest.current?.abort(); const run = new AbortController(); metadataRequest.current = run;
    setMetadataBusy(true); setMetadataError('');
    try { await metadata(kind, true, run.signal); }
    catch (failure) { await handleFailure(failure, run.signal, true); }
    finally { if (!run.signal.aborted) setMetadataBusy(false); }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    const failure = discoveryError(fields);
    if (!buildingId || failure) { setError(failure ?? '건물을 선택해 주세요.'); return; }
    const next = discoveryParams(fields); next.set('buildingId', buildingId); next.set('search', '1');
    if (next.toString() === params.toString()) void search(); else setParams(next);
  }
  function reset() {
    const next = new URLSearchParams(); if (buildingId) next.set('buildingId', buildingId);
    setParams(next); setFields(filtersFrom(next)); setError(''); setSelected(null);
  }
  if (!allowed) return <section className="panel"><h1>공간 찾기</h1><p>승인된 회원만 공간을 탐색할 수 있습니다.</p></section>;
  return <section className="discovery-page">
    <header className="page-heading"><h1>공간 찾기</h1><p>원하는 조건으로 공간을 찾아보세요. 운영 시간·휴무만 확인하며 예약·점검 충돌은 아직 확인하지 않습니다.</p></header>
    <form className="panel auth-form discovery-form" onSubmit={submit} aria-label="공간 검색 조건">
      <label htmlFor="discovery-building">건물</label>
      <select id="discovery-building" required value={buildingId} onChange={event => { const next = new URLSearchParams(); if (event.target.value) next.set('buildingId', event.target.value); setParams(next); }}>
        <option value="">건물 선택</option>
        {buildingId && !buildings.some(row => row.id === buildingId) && <option value={buildingId}>선택한 건물 · 목록 확인 중</option>}
        {buildings.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
      </select>
      {buildingCursor && <Button type="button" disabled={metadataBusy} onClick={() => void moreMetadata('buildings')}>건물 더 불러오기</Button>}
      <div className="discovery-grid">
        <label>층<select value={fields.floorId} onChange={event => setFields({ ...fields, floorId: event.target.value })} disabled={!buildingId}>
          <option value="">모든 층</option>
          {fields.floorId && !floors.some(row => row.id === fields.floorId) && <option value={fields.floorId}>선택한 층</option>}
          {floors.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></label>
        <label>유형<select value={fields.type} onChange={event => setFields({ ...fields, type: event.target.value })}><option value="">전체 유형</option>{Object.entries(spaceTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <label>필요 인원<input type="number" min="1" max="1000" placeholder="인원 제한 없음" value={fields.capacity} onChange={event => setFields({ ...fields, capacity: event.target.value })} /></label>
        <label>이용 날짜<input required type="date" value={fields.date} onChange={event => setFields({ ...fields, date: event.target.value })} /></label>
        <label>시작 시간<input type="time" value={fields.start} onChange={event => setFields({ ...fields, start: event.target.value })} /></label>
        <label>종료 시간<input type="text" inputMode="numeric" placeholder="18:00 또는 24:00" maxLength={5} value={fields.end} onChange={event => setFields({ ...fields, end: event.target.value })} /></label>
      </div>
      {floorCursor && <Button type="button" disabled={metadataBusy} onClick={() => void moreMetadata('floors')}>층 더 불러오기</Button>}
      <fieldset><legend>필요한 설비 · 선택한 항목 모두 포함</legend><div className="discovery-amenities">{amenities.map(row => <label key={row.id}><input type="checkbox" checked={fields.amenityIds.includes(row.id)} onChange={event => setFields({ ...fields, amenityIds: event.target.checked ? [...fields.amenityIds, row.id] : fields.amenityIds.filter(id => id !== row.id) })} />{row.name}</label>)}</div></fieldset>
      <div className="discovery-actions"><Button type="submit" disabled={!buildingId || busy}>검색</Button><Button type="button" className="button-secondary" onClick={reset}>필터 초기화</Button></div>
    </form>
    {metadataError && <div role="alert" className="panel"><p>{metadataError}</p><Button type="button" onClick={() => setRevision(value => value + 1)}>목록 새로고침</Button></div>}
    {page && <p className="muted">적용 조건: {Object.entries(spaceTypes).find(([key]) => key === params.get('type'))?.[1] ?? '전체 유형'} · {params.get('capacity') ? `${params.get('capacity')}명 이상` : '인원 제한 없음'} · {params.getAll('amenityIds').length}개 설비 · {params.get('start') ? `${params.get('start')}~${params.get('end')}` : '하루 중 운영하는 공간'}</p>}
    <div role="status" aria-live="polite">{busy ? '공간 검색 중…' : page ? `현재 ${page.items.length}개 공간 · ${page.date} · 한국 시간` : !error ? '조건을 선택하고 검색해 주세요.' : ''}</div>
    {error && <div role="alert" className="panel"><p>{error}</p><Button type="button" onClick={() => void search()}>다시 검색</Button></div>}
    {page && !page.items.length && <div className="panel"><p>{page.nextCursor ? '확인한 공간 중 조건에 맞는 결과가 없습니다. 남은 공간을 더 확인할 수 있습니다.' : '조건에 맞는 공간이 없습니다. 필터를 줄이거나 다른 날짜를 선택해 주세요.'}</p></div>}
    <div className="discovery-results" aria-busy={busy}>{page?.items.map(row => <article className="panel" key={row.id}>
      <h2>{row.name}</h2><p>{row.buildingName} · {row.floorName} · {spaceTypes[row.type]} · 최대 {row.capacity}명</p><p>{row.amenities.map(item => item.name).join(' · ') || '등록된 설비 없음'}</p>
      <Button type="button" className="button-secondary" onClick={() => setSelected(row)} aria-expanded={selected?.id === row.id}>{row.name} 상세 보기</Button>
    </article>)}</div>
    {page?.nextCursor && <Button type="button" disabled={busy} onClick={() => void search(true)}>다음 공간 더 확인</Button>}
    {selected && <section className="panel" aria-label={`${selected.name} 상세`}><h2>{selected.name}</h2><p>{selected.guide || '등록된 이용 안내가 없습니다.'}</p><Button type="button" className="button-secondary" onClick={() => setSelected(null)}>상세 닫기</Button><SpacePhotos space={selected} admin={false} active onSpace={latest => setSelected(previous => previous?.id === latest.id ? { ...previous, ...latest } : previous)} /><OperatingHours target={{ buildingId: selected.buildingId, floorId: selected.floorId, scope: 'SPACE', targetId: selected.id }} /></section>}
  </section>;
}
