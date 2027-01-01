import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { parseBuilding, type Building } from '../buildings/buildings.ts';
import { discoveryMessage, discoveryRequest } from '../buildings/discovery.ts';
import { responseObject } from '../buildings/spaces.ts';
import { parseTimetable, type TimetableRow } from '../buildings/timetable.ts';
import { sortRows } from './booking.ts';

const AT_ONCE = 4;

// Follows nextCursor to the end and refuses a cursor that repeats.
async function allPages<T>(load: (cursor: string | null) => Promise<{ items: T[]; nextCursor: string | null }>): Promise<T[]> {
  const items: T[] = [], seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page = await load(cursor);
    items.push(...page.items);
    cursor = page.nextCursor;
    if (cursor && seen.has(cursor)) throw new Error('Repeated cursor');
    if (cursor) seen.add(cursor);
  } while (cursor);
  return items;
}

export async function loadDay(buildingId: string, date: string, signal: AbortSignal, floorId = ''): Promise<{ rows: TimetableRow[]; asOf: string }> {
  let asOf = '';
  const rows = await allPages(async cursor => {
    const query = new URLSearchParams({ date, limit: '50', detailLinks: '1' });
    if (floorId) query.set('floorId', floorId);
    if (cursor) query.set('cursor', cursor);
    const page = parseTimetable(await discoveryRequest(`/api/buildings/${buildingId}/timetable?${query}`, signal), buildingId, true);
    asOf ||= page.asOf;
    return page;
  });
  return { rows, asOf };
}

function loadBuildings(signal: AbortSignal): Promise<Building[]> {
  return allPages(async cursor => {
    const query = new URLSearchParams({ limit: '50' });
    if (cursor) query.set('cursor', cursor);
    const body = responseObject(await discoveryRequest(`/api/buildings?${query}`, signal));
    if (!Array.isArray(body.items) || !(body.nextCursor === null || typeof body.nextCursor === 'string')) throw new Error('Invalid building list');
    return { items: body.items.map(value => parseBuilding(value)), nextCursor: body.nextCursor };
  });
}

// A lost permission must clear the screen and re-check the session.
function useFailure() {
  const { controller } = useAuth();
  return async (error: unknown) => {
    if (error instanceof AuthError && [401, 403].includes(error.status)) await controller.refresh(true);
  };
}

export function useBuildings(identity: string, allowed: boolean) {
  const [state, setState] = useState<{ identity: string; buildings: Building[] | null; error: string }>({ identity: '', buildings: null, error: '' });
  const [revision, setRevision] = useState(0);
  const failed = useFailure();

  useEffect(() => {
    if (!allowed) return;
    const run = new AbortController();
    setState({ identity, buildings: null, error: '' });
    loadBuildings(run.signal).then(
      buildings => {
        if (!run.signal.aborted) setState({ identity, buildings: buildings.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })), error: '' });
      },
      error => {
        if (run.signal.aborted) return;
        setState({ identity, buildings: null, error: discoveryMessage(error) });
        void failed(error);
      }
    );
    return () => run.abort();
  }, [identity, allowed, revision]);

  const current = state.identity === identity && allowed;
  return { buildings: current ? state.buildings : null, error: current ? state.error : '', retry: () => setRevision(value => value + 1) };
}

type DayState = { key: string; rows: TimetableRow[] | null; asOf: string; error: string };

// One day of the given buildings. Reloading keeps the old rows on screen until the new ones arrive.
export function useDay(identity: string, allowed: boolean, date: string, buildingIds: string[]) {
  const key = JSON.stringify([identity, date, buildingIds]);
  const [state, setState] = useState<DayState>({ key: '', rows: null, asOf: '', error: '' });
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const loadedAt = useRef(0);
  const failed = useFailure();

  useEffect(() => {
    if (!allowed || !buildingIds.length) return;
    const run = new AbortController();
    setBusy(true);
    setState(previous => previous.key === key ? { ...previous, error: '' } : { key, rows: null, asOf: '', error: '' });
    void (async () => {
      try {
        const days: { rows: TimetableRow[]; asOf: string }[] = [];
        for (let index = 0; index < buildingIds.length; index += AT_ONCE) {
          days.push(...await Promise.all(buildingIds.slice(index, index + AT_ONCE).map(id => loadDay(id, date, run.signal))));
        }
        if (run.signal.aborted) return;
        loadedAt.current = Date.now();
        // The oldest answer is the honest "as of" time for the whole list.
        setState({ key, rows: sortRows(days.flatMap(day => day.rows)), asOf: days.map(day => day.asOf).sort()[0] ?? '', error: '' });
      } catch (error) {
        if (run.signal.aborted) return;
        setState({ key, rows: null, asOf: '', error: discoveryMessage(error) });
        void failed(error);
      } finally {
        if (!run.signal.aborted) setBusy(false);
      }
    })();
    return () => run.abort();
  }, [key, allowed, revision]);

  // Coming back to the tab after a while shows what others booked meanwhile.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible' && loadedAt.current && Date.now() - loadedAt.current > 60_000) setRevision(value => value + 1);
    };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, []);

  const current = state.key === key && allowed;
  return {
    rows: current ? state.rows : null, asOf: current ? state.asOf : '', error: current ? state.error : '', busy,
    reload: () => setRevision(value => value + 1)
  };
}

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}

const BUILDING_KEY = 'space-hub.building';
export const lastBuilding = () => { try { return window.localStorage.getItem(BUILDING_KEY); } catch { return null; } };
export const rememberBuilding = (id: string) => { try { window.localStorage.setItem(BUILDING_KEY, id); } catch { /* The first building opens next time. */ } };

// Operator lists come newest first, so a new, still empty building must not become the opening one.
export function startBuilding<T extends { id: string; name: string; status: string }>(buildings: T[]): T | undefined {
  const last = lastBuilding();
  const byName = [...buildings].sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true }));
  return buildings.find(item => item.id === last) ?? byName.find(item => item.status === 'ACTIVE') ?? byName[0];
}

// The screen's own clock, so passed times and the "now" line move without a reload.
export function useClock(): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}
