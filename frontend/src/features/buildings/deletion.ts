import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { canReadBuildings } from './buildings.ts';
import { responseObject } from './spaces.ts';

export type DeletionTarget = { kind: 'BUILDING' | 'FLOOR' | 'SPACE'; id: string; name: string; version: number };
export type DeletionImpact = {
  reservations: number;
  spaceBlocks: number;
  reservationParticipants: number;
  spaceOccupancies: number;
  reservationChanges: number;
  outboxEvents: number;
  buildings: number;
  floors: number;
  spaces: number;
  spaceAmenityLinks: number;
  spacePhotos: number;
  operatingPolicies: number;
  operatingWindows: number;
  operatingClosures: number;
  operatingPolicyEvents: number;
  buildingEvents: number;
  floorEvents: number;
  spaceEvents: number;
  hasRelatedData: boolean;
};
export type DeletionPreview = {
  target: DeletionTarget;
  impact: DeletionImpact;
  confirmationToken: string;
  expiresAt: string;
};
export type DeletionView = {
  preview: DeletionPreview | null;
  busy: boolean;
  uncertain: boolean;
  message: string;
};
export const deletionCounts = {
  reservations: '예약', spaceBlocks: '이용 제한',
  reservationParticipants: '예약 참석자', spaceOccupancies: '공간 점유',
  reservationChanges: '예약 생성 이력', outboxEvents: '예약 이벤트',
  buildings: '건물', floors: '층', spaces: '공간', spaceAmenityLinks: '공간·설비 연결', spacePhotos: '공간 사진',
  operatingPolicies: '운영 정책', operatingWindows: '운영 시간 구간',
  operatingClosures: '휴무일', operatingPolicyEvents: '운영 정책 변경 이력',
  buildingEvents: '건물 변경 이력', floorEvents: '층 변경 이력', spaceEvents: '공간 변경 이력',
} as const;
function exact(row: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(row).length === keys.length && Object.keys(row).every((key) => keys.includes(key));
}

export function parseDeletionPreview(value: unknown, kind: DeletionTarget['kind'], id: string): DeletionPreview {
  const row = responseObject(value);
  const target = responseObject(row.target);
  const impact = responseObject(row.impact);
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const counts = Object.keys(deletionCounts) as (keyof typeof deletionCounts)[];
  if (!exact(row, ['target', 'impact', 'confirmationToken', 'expiresAt'])
    || !exact(target, ['kind', 'id', 'name', 'version']) || target.kind !== kind || target.id !== id
    || typeof target.id !== 'string' || !uuid.test(target.id)
    || typeof target.name !== 'string' || !target.name.trim() || !Number.isSafeInteger(target.version) || Number(target.version) < 1
    || !exact(impact, [...counts, 'hasRelatedData'])
    || counts.some((key) => !Number.isSafeInteger(impact[key]) || Number(impact[key]) < 0)
    || typeof impact.hasRelatedData !== 'boolean'
    || typeof row.confirmationToken !== 'string' || !row.confirmationToken || row.confirmationToken.length > 16384
    || typeof row.expiresAt !== 'string' || !Number.isFinite(Date.parse(row.expiresAt))) {
    throw new Error('Invalid deletion preview');
  }
  const total = counts.reduce((sum, key) => sum + Number(impact[key]), 0);
  if (!Number.isSafeInteger(total) || total < 1 || impact.hasRelatedData !== (total > 1)
    || (kind === 'BUILDING' && impact.buildings !== 1)
    || (kind === 'FLOOR' && (impact.buildings !== 0 || impact.floors !== 1 || impact.buildingEvents !== 0))
    || (kind === 'SPACE' && (impact.buildings !== 0 || impact.floors !== 0 || impact.spaces !== 1
      || impact.buildingEvents !== 0 || impact.floorEvents !== 0))) {
    throw new Error('Invalid deletion impact');
  }
  return { target: target as DeletionTarget, impact: impact as DeletionImpact,
    confirmationToken: row.confirmationToken, expiresAt: row.expiresAt };
}

function deletionMessage(error: unknown): string {
  if (error instanceof AuthError) {
    if (error.code === 'DELETE_PREVIEW_STALE') {
      return '영향이 바뀌었거나 확인 기한이 지났습니다. 영향을 다시 조회하고 내용을 확인해 주세요.';
    }
    if (error.status === 404) {
      return '대상을 찾을 수 없습니다. 목록을 다시 확인해 주세요.';
    }
    if (error.code === 'MFA_FRESH_REQUIRED') {
      return '계정 보안에서 현재 정책에 맞는 추가 인증 후 다시 확인해 주세요.';
    }
    if (error.status < 500) {
      return '삭제 요청을 처리할 수 없습니다. 인증 상태와 최신 영향을 다시 확인해 주세요.';
    }
  }
  return '삭제 결과를 확인하지 못했습니다. 자동으로 다시 요청하지 않습니다. 목록을 직접 다시 확인해 주세요.';
}
export class DeletionController {
  private view: DeletionView = { preview: null, busy: false, uncertain: false, message: '' };
  private session: SessionController;
  private path: string;
  private target: DeletionTarget;
  private transport: AuthTransport;
  private listeners = new Set<() => void>();
  private request: AbortController | null = null;
  private generation = 0;
  private unsubscribe: () => void;

  constructor(session: SessionController, buildingId: string, target: DeletionTarget, transport: AuthTransport = fetch, floorId?: string) {
    if (target.kind === 'BUILDING' && target.id !== buildingId) {
      throw new Error('Invalid deletion target');
    }
    this.session = session;
    this.target = target;
    if (target.kind === 'SPACE' && !floorId) {
      throw new Error('Space floor required');
    }
    this.path = `/api/admin/buildings/${buildingId}${target.kind === 'SPACE'
      ? `/floors/${floorId}/spaces/${target.id}` : target.kind === 'FLOOR' ? `/floors/${target.id}` : ''}`;
    this.transport = transport;
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(view: DeletionView) {
    this.view = view;
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    ++this.generation;
    this.request?.abort();
    this.update({ preview: null, busy: false, uncertain: false, message: '' });
  }

  dispose() {
    this.clear();
    this.unsubscribe();
  }

  private allowed(write = false): boolean {
    const view = this.session.getSnapshot();
    return view.ready && !view.busy && !view.logoutUncertain && canReadBuildings(view.auth, true)
      && (!write || isFresh(view.auth));
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { signal: this.request.signal, generation: ++this.generation };
  }

  private async send(path: string, signal: AbortSignal, token?: string) {
    const transport = this.transport;
    return authResponse((_path, init) => transport(path, init), '', {
      signal, method: token === undefined ? 'GET' : 'DELETE',
      ...(token === undefined ? {} : {
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
        body: JSON.stringify({ confirmationToken: token }),
      }),
    });
  }

  private async fail(error: unknown, generation: number, write: boolean) {
    if (generation !== this.generation) {
      return;
    }
    this.update({ preview: null, busy: false,
      uncertain: write && (!(error instanceof AuthError) || error.status >= 500), message: deletionMessage(error) });
    if (error instanceof AuthError && (error.status === 401
      || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED', 'PASSWORD_CHANGE_REQUIRED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async preview(): Promise<void> {
    if (!this.allowed() || this.view.busy || this.view.uncertain) {
      return;
    }
    const run = this.begin();
    this.update({ preview: null, busy: true, uncertain: false, message: '' });
    try {
      const response = await this.send(`${this.path}/deletion-preview`, run.signal);
      if (response.status !== 200) {
        throw new Error('Invalid preview status');
      }
      const result = parseDeletionPreview(await response.json(), this.target.kind, this.target.id);
      if (run.generation === this.generation) this.update({ preview: result, busy: false, uncertain: false, message: '' });
    } catch (error) {
      await this.fail(error, run.generation, false);
    }
  }

  async confirm(): Promise<boolean> {
    const preview = this.view.preview;
    if (!this.allowed(true) || this.view.busy || this.view.uncertain || !preview || Date.parse(preview.expiresAt) <= Date.now()) {
      return false;
    }
    const run = this.begin();
    this.update({ preview: null, busy: true, uncertain: false, message: '' });
    try {
      const response = await this.send(this.path, run.signal, preview.confirmationToken);
      if (response.status !== 204) {
        throw new Error('Invalid deletion status');
      }
      if (run.generation !== this.generation) {
        return false;
      }
      this.update({ preview: null, busy: false, uncertain: false, message: '삭제했습니다.' });
      return true;
    } catch (error) {
      await this.fail(error, run.generation, true);
      return false;
    }
  }
}
