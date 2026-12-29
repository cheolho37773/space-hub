import { AuthError, authResponse } from '../auth/session.ts';
import type { AuthTransport, SessionController } from '../auth/session.ts';
import { isFresh } from '../membership/review.ts';
import { buildingReasonError, canReadBuildings } from './buildings.ts';
import { responseObject } from './spaces.ts';

export type ActivationTarget = { kind: 'BUILDING' | 'FLOOR'; id: string; name: string; version: number };
export const activationCounts = {
  floorsToActivate: '활성화할 층', spacesToActivate: '활성화할 공간',
  floorsAlreadyActive: '이미 운영 중인 층', spacesAlreadyActive: '이미 운영 중인 공간',
} as const;
export type ActivationImpact = Record<keyof typeof activationCounts, number>;
export type ActivationPreview = {
  target: ActivationTarget;
  impact: ActivationImpact;
  reason: string;
  confirmationToken: string;
  expiresAt: string;
};
function exact(row: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(row).length === keys.length && Object.keys(row).every((key) => keys.includes(key));
}
export function parseActivationPreview(value: unknown, target: ActivationTarget, reason: string): ActivationPreview {
  const row = responseObject(value);
  const actual = responseObject(row.target);
  const impact = responseObject(row.impact);
  const keys = Object.keys(activationCounts) as (keyof ActivationImpact)[];
  if (!exact(row, ['target', 'impact', 'reason', 'confirmationToken', 'expiresAt'])
    || !exact(actual, ['kind', 'id', 'name', 'version']) || actual.kind !== target.kind || actual.id !== target.id
    || typeof actual.name !== 'string' || !actual.name.trim() || !Number.isSafeInteger(actual.version) || Number(actual.version) < 1
    || !exact(impact, keys) || keys.some((key) => !Number.isSafeInteger(impact[key]) || Number(impact[key]) < 0)
    || (target.kind === 'FLOOR' && (impact.floorsToActivate !== 0 || impact.floorsAlreadyActive !== 0))
    || row.reason !== reason.trim() || typeof row.reason !== 'string' || buildingReasonError(row.reason)
    || typeof row.confirmationToken !== 'string' || !row.confirmationToken || row.confirmationToken.length > 16384
    || typeof row.expiresAt !== 'string' || !Number.isFinite(Date.parse(row.expiresAt))) {
    throw new Error('Invalid activation preview');
  }
  return { target: actual as ActivationTarget, impact: impact as ActivationImpact, reason: row.reason,
    confirmationToken: row.confirmationToken, expiresAt: row.expiresAt };
}
export class ActivationController {
  private view: { preview: ActivationPreview | null; busy: boolean; uncertain: boolean; message: string } = {
    preview: null, busy: false, uncertain: false, message: '',
  };
  private session: SessionController;
  private target: ActivationTarget;
  private active: boolean;
  private path: string;
  private transport: AuthTransport;
  private request: AbortController | null = null;
  private generation = 0;
  private listeners = new Set<() => void>();
  private unsubscribe: () => void;

  constructor(session: SessionController, buildingId: string, target: ActivationTarget, active: boolean, transport: AuthTransport = fetch) {
    this.session = session;
    this.target = target;
    this.active = active;
    this.transport = transport;
    this.path = `/api/admin/buildings/${buildingId}${target.kind === 'FLOOR' ? `/floors/${target.id}` : ''}/descendants`;
    this.unsubscribe = session.subscribe(() => this.clear());
  }

  getSnapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private update(value: typeof this.view) {
    this.view = value;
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

  private allowed() {
    const view = this.session.getSnapshot();
    return this.active && view.ready && !view.busy && !view.logoutUncertain
      && canReadBuildings(view.auth, true) && isFresh(view.auth);
  }

  private async post(action: string, body: unknown, signal: AbortSignal): Promise<unknown> {
    const transport = this.transport;
    const response = await authResponse((_path, init) => transport(`${this.path}/${action}`, init), '', {
      method: 'POST', signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': this.session.getSnapshot().auth!.csrfToken },
      body: JSON.stringify(body),
    });
    if (response.status !== 200) {
      throw new Error('Invalid activation response');
    }
    return response.json();
  }

  private begin() {
    this.request?.abort();
    this.request = new AbortController();
    return { signal: this.request.signal, generation: ++this.generation };
  }

  private async fail(error: unknown, generation: number, confirm: boolean) {
    if (generation !== this.generation) {
      return;
    }
    const stale = error instanceof AuthError && error.code === 'ACTIVATION_PREVIEW_STALE';
    this.update({ preview: null, busy: false,
      uncertain: confirm && (!(error instanceof AuthError) || error.status >= 500),
      message: stale ? '영향·사유가 바뀌었거나 기한이 지났습니다. 영향을 다시 조회하고 확인해 주세요.'
        : '결과를 확인하지 못했습니다. 자동으로 다시 제출하지 않습니다. 인증 상태와 대상 목록을 다시 확인해 주세요.' });
    if (error instanceof AuthError && (error.status === 401 || ['CSRF_INVALID', 'FORBIDDEN', 'MFA_REQUIRED'].includes(error.code))) {
      await this.session.refresh(true);
    }
  }

  async preview(reason: string): Promise<void> {
    if (!this.allowed() || this.view.busy || this.view.uncertain || buildingReasonError(reason)) {
      return;
    }
    const run = this.begin();
    this.update({ preview: null, busy: true, uncertain: false, message: '' });
    try {
      const result = parseActivationPreview(await this.post('activation-preview', { reason: reason.trim() }, run.signal), this.target, reason);
      if (run.generation === this.generation) this.update({ preview: result, busy: false, uncertain: false, message: '' });
    } catch (error) {
      await this.fail(error, run.generation, false);
    }
  }

  async confirm(): Promise<boolean> {
    const preview = this.view.preview;
    if (!this.allowed() || this.view.busy || this.view.uncertain || !preview || Date.parse(preview.expiresAt) <= Date.now()) {
      return false;
    }
    const run = this.begin();
    this.update({ preview: null, busy: true, uncertain: false, message: '' });
    try {
      const body = responseObject(await this.post('activate', { confirmationToken: preview.confirmationToken, reason: preview.reason }, run.signal));
      const affected = responseObject(body.affected);
      if (!exact(body, ['affected']) || !exact(affected, ['floors', 'spaces'])
        || affected.floors !== preview.impact.floorsToActivate || affected.spaces !== preview.impact.spacesToActivate) {
        throw new Error('Invalid activation result');
      }
      if (run.generation !== this.generation) {
        return false;
      }
      this.update({ preview: null, busy: false, uncertain: false, message: `층 ${affected.floors}개·공간 ${affected.spaces}개를 활성화했습니다.` });
      return true;
    } catch (error) {
      await this.fail(error, run.generation, true);
      return false;
    }
  }
}
