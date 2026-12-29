import { AuthError, authResponse, type AuthTransport } from '../auth/session.ts';

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && uuidPattern.test(value);
export const isText = (value: unknown): value is string => typeof value === 'string' && Boolean(value.trim());
export const isTime = (value: unknown): value is string => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
export const isVersion = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 1;
export function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}
export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new Error('Invalid admin response');
  return value;
}
// Unknown keys are rejected on purpose: the operator view must never carry extra personal fields.
export const exact = (row: Record<string, unknown>, keys: string[]) => Object.keys(row).length === keys.length
  && Object.keys(row).every(key => keys.includes(key));

export const reasonLimit = 200;
const control = /[\u0000-\u001f\u007f-\u009f]/;
export function normalizeRequiredReason(value: string): { reason: string } | { error: string } {
  const trimmed = value.trim();
  if (!trimmed) return { error: '사유를 입력해 주세요.' };
  if ([...trimmed].length > reasonLimit) return { error: `사유는 ${reasonLimit}자 이하로 입력해 주세요.` };
  if (control.test(trimmed)) return { error: '사유에 줄바꿈·제어 문자는 쓸 수 없습니다.' };
  return { reason: trimmed };
}

export type AdminSend = { method?: string; body?: unknown; csrfToken?: string; signal?: AbortSignal; statuses?: number[] };
export async function adminRequest(path: string, options: AdminSend = {}, transport: AuthTransport = fetch): Promise<unknown> {
  const { method = 'GET', body, csrfToken, signal, statuses = [200] } = options;
  const response = await authResponse((_ignored, init) => transport(path, init), '', {
    method,
    ...(signal ? { signal } : {}),
    ...(body === undefined ? {} : {
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken ?? '' },
      body: JSON.stringify(body),
    }),
  });
  if (!statuses.includes(response.status)) throw new Error('Invalid status');
  return response.json();
}

const messages: Record<string, string> = {
  MFA_FRESH_REQUIRED: '추가 인증이 필요합니다. 계정 보안에서 다시 인증한 뒤 직접 다시 시도해 주세요. 입력은 유지됩니다.',
  MFA_REQUIRED: '운영자 추가 인증을 먼저 완료해 주세요.',
  MFA_RECOVERY_RESTRICTED: '복구 전용 세션에서는 사용할 수 없습니다.',
  CSRF_INVALID: '로그인 상태를 확인한 뒤 직접 다시 시도해 주세요.',
  FORBIDDEN: '전체 운영자만 사용할 수 있는 기능입니다.',
  AUTH_RATE_LIMITED: '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  VALIDATION_FAILED: '입력 조건을 확인해 주세요.',
};
export const isSessionProblem = (error: unknown) => error instanceof AuthError
  && (error.status === 401 || error.status === 403
    || ['MFA_FRESH_REQUIRED', 'MFA_REQUIRED', 'CSRF_INVALID', 'FORBIDDEN'].includes(error.code));
export const isMfaProblem = (error: unknown) => error instanceof AuthError
  && ['MFA_FRESH_REQUIRED', 'MFA_REQUIRED', 'MFA_RECOVERY_RESTRICTED'].includes(error.code);
export function commonMessage(error: unknown): string | null {
  if (!(error instanceof AuthError)) return null;
  if (messages[error.code]) return messages[error.code];
  if (error.status === 401) return '로그인 상태가 만료되었습니다. 다시 로그인해 주세요.';
  if (error.status === 403) return '전체 운영자 권한이 필요합니다.';
  if (error.status === 429) return messages.AUTH_RATE_LIMITED;
  return null;
}

const seoulDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' });
export const dateInSeoul = (value: Date | number) => seoulDate.format(value);
export function addDays(date: string, days: number): string {
  const base = new Date(`${date}T00:00:00Z`);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}
export const dayDiff = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
export const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;

const clock = (value: string) => new Date(value).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false });
const day = (value: string) => new Date(value).toLocaleDateString('ko-KR', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
});
export function rangeLabel(item: { startAt: string; endAt: string }): string {
  return day(item.startAt) === day(item.endAt) ? `${day(item.startAt)} ${clock(item.startAt)}~${clock(item.endAt)}`
    : `${day(item.startAt)} ${clock(item.startAt)} ~ ${day(item.endAt)} ${clock(item.endAt)}`;
}
export const stamp = (value: string) => `${day(value)} ${clock(value)}`;
