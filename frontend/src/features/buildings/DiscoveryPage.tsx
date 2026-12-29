import { Link } from 'react-router';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { canReadBuildings, parseBuilding, type Building } from './buildings.ts';
import { parseFloorPage, type Floor } from './floors.ts';
import { parseAmenities, responseObject, spaceTypes, type Amenity } from './spaces.ts';
import { SpaceDetailDialog } from './SpaceDetailDialog.tsx';
import { discoveryError, discoveryMessage, discoveryParams, discoveryRequest, filtersFrom, parseDiscovery, type DiscoveryPage as SearchPage, type DiscoverySpace } from './discovery.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';

// UI13: 시작·종료를 같은 30분 단위 선택 상자로 맞춘다. 종료는 24:00까지 고를 수 있다.
const halfHours = Array.from({ length: 49 }, (_, index) => `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`);
const startTimes = halfHours.slice(0, 48);
const endTimes = halfHours.slice(1);

function TimeSelect({ id, label, value, times, onChange }: {
  id: string;
  label: string;
  value: string;
  times: string[];
  onChange: (value: string) => void;
}) {
  return <div className="field"><label htmlFor={id}>{label}</label><select id={id} value={value} onChange={event => onChange(event.target.value)}>
    <option value="">시간 제한 없음</option>
    {value && !times.includes(value) && <option value={value}>{value}</option>}
    {times.map(time => <option key={time} value={time}>{time}</option>)}
  </select></div>;
}

// UI14: 검색 결과에서 그 건물·층·날짜의 공간 예약 화면을 바로 연다.
function reserveLink(row: DiscoverySpace, date: string) {
  const query = new URLSearchParams({ buildingId: row.buildingId, floorId: row.floorId, date, search: '1' });
  return `/timetable?${query.toString()}`;
}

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
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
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
  if (!allowed) return <section className="page discovery-page"><h1>공간 찾기</h1><p>승인된 회원만 공간을 탐색할 수 있습니다.</p></section>;
  return <section className="page discovery-page">
    <header className="page-heading">
      <div>
        <h1>공간 찾기</h1>
        <p>건물과 이용 조건에 맞는 회의실·상담실을 찾아보세요.</p>
      </div>
      <Link className="button button--secondary" to={`/timetable?${(() => { const query = discoveryParams({ ...filtersFrom(params), start: '', end: '' }); if (buildingId) query.set('buildingId', buildingId); query.set('search', '1'); return query.toString(); })()}`}>공간 예약으로 이동</Link>
    </header>
    <form className="panel auth-form discovery-form" onSubmit={submit} aria-label="공간 검색 조건">
      <div className="field">
        <label htmlFor="discovery-building">건물</label>
        <select id="discovery-building" required value={buildingId} onChange={event => { const next = new URLSearchParams(); if (event.target.value) next.set('buildingId', event.target.value); setParams(next); }}>
          <option value="">건물 선택</option>
          {buildingId && !buildings.some(row => row.id === buildingId) && <option value={buildingId}>선택한 건물 · 목록 확인 중</option>}
          {buildings.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select>
      </div>
      {buildingCursor && <Button type="button" disabled={metadataBusy} onClick={() => void moreMetadata('buildings')}>건물 더 불러오기</Button>}
      <div className="discovery-grid">
        <div className="field"><label htmlFor="discovery-floor">층</label><select id="discovery-floor" value={fields.floorId} onChange={event => setFields({ ...fields, floorId: event.target.value })} disabled={!buildingId}>
          <option value="">모든 층</option>
          {fields.floorId && !floors.some(row => row.id === fields.floorId) && <option value={fields.floorId}>선택한 층</option>}
          {floors.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        </select></div>
        <div className="field"><label htmlFor="discovery-type">유형</label><select id="discovery-type" value={fields.type} onChange={event => setFields({ ...fields, type: event.target.value })}><option value="">전체 유형</option>{Object.entries(spaceTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <Input label="필요 인원" type="number" min="1" max="1000" placeholder="인원 제한 없음" value={fields.capacity} onChange={event => setFields({ ...fields, capacity: event.target.value })} />
        <Input label="이용 날짜" required type="date" value={fields.date} onChange={event => setFields({ ...fields, date: event.target.value })} />
        <TimeSelect id="discovery-start" label="시작 시간" value={fields.start} times={startTimes} onChange={start => setFields({ ...fields, start })} />
        <TimeSelect id="discovery-end" label="종료 시간" value={fields.end} times={endTimes} onChange={end => setFields({ ...fields, end })} />
      </div>
      {floorCursor && <Button type="button" disabled={metadataBusy} onClick={() => void moreMetadata('floors')}>층 더 불러오기</Button>}
      <fieldset><legend>필요한 설비 · 선택한 항목 모두 포함</legend><div className="discovery-amenities">{amenities.map(row => <label key={row.id}><input type="checkbox" checked={fields.amenityIds.includes(row.id)} onChange={event => setFields({ ...fields, amenityIds: event.target.checked ? [...fields.amenityIds, row.id] : fields.amenityIds.filter(id => id !== row.id) })} />{row.name}</label>)}</div></fieldset>
      <div className="discovery-actions"><Button type="submit" disabled={!buildingId || busy}>검색</Button><Button type="button" className="button--secondary" onClick={reset}>필터 초기화</Button></div>
      <p className="auth-help">운영 시간·휴무만 적용한 검색입니다. 예약·점검 충돌은 확인하지 않습니다.</p>
    </form>
    {metadataError && <div role="alert" className="panel"><p>{metadataError}</p><Button type="button" onClick={() => setRevision(value => value + 1)}>목록 새로고침</Button></div>}
    {page && <p className="discovery-summary">적용 조건: {Object.entries(spaceTypes).find(([key]) => key === params.get('type'))?.[1] ?? '전체 유형'} · {params.get('capacity') ? `${params.get('capacity')}명 이상` : '인원 제한 없음'} · {params.getAll('amenityIds').length}개 설비 · {params.get('start') ? `${params.get('start')}~${params.get('end')}` : '하루 중 운영하는 공간'}</p>}
    <div className="discovery-status" role="status" aria-live="polite">{busy ? '공간 검색 중…' : page ? `현재 ${page.items.length}개 공간 · ${page.date}` : !error ? '조건을 선택하고 검색해 주세요.' : ''}</div>
    {error && <div role="alert" className="panel"><p>{error}</p><Button type="button" onClick={() => void search()}>다시 검색</Button></div>}
    {page && !page.items.length && <div className="panel"><p>{page.nextCursor ? '확인한 공간 중 조건에 맞는 결과가 없습니다. 남은 공간을 더 확인할 수 있습니다.' : '조건에 맞는 공간이 없습니다. 필터를 줄이거나 다른 날짜를 선택해 주세요.'}</p></div>}
    <div className="discovery-results" aria-busy={busy}>{page?.items.map(row => <article className="panel" key={row.id}>
      <h2>{row.name}</h2><p>{row.buildingName} · {row.floorName} · {spaceTypes[row.type]} · 최대 {row.capacity}명</p><p>{row.amenities.map(item => item.name).join(' · ') || '등록된 설비 없음'}</p>
      <div className="discovery-card-actions">
        <Link className="button" to={reserveLink(row, page?.date ?? fields.date)} aria-label={`${row.name} 예약하기`}>이 공간 예약하기</Link>
        <Button type="button" className="button--secondary" onClick={(event) => { detailTrigger.current = event.currentTarget; setSelected(row); }} aria-haspopup="dialog" aria-expanded={selected?.id === row.id}>{row.name} 상세 보기</Button>
      </div>
    </article>)}</div>
    {page?.nextCursor && <Button type="button" disabled={busy} onClick={() => void search(true)}>다음 공간 더 확인</Button>}
    {selected && <SpaceDetailDialog
      key={selected.id}
      space={selected}
      returnFocus={detailTrigger.current}
      onClose={() => setSelected(null)}
      onSpace={(latest) => setSelected((previous) => previous?.id === latest.id ? { ...previous, ...latest } : previous)}
    />}
  </section>;
}
