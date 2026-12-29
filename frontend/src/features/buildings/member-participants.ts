import { authResponse, AuthError, type AuthTransport } from '../auth/session.ts';

export type MemberParticipant = { id: string; name: string; department: string | null };
export type ParticipantPage = { items: MemberParticipant[]; nextOffset: number | null };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseParticipants(value: unknown, offset: number): ParticipantPage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid participants');
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== 2 || !Object.hasOwn(row, 'items') || !Object.hasOwn(row, 'nextOffset')
    || !Array.isArray(row.items) || row.items.length > 20
    || !(row.nextOffset === null || Number.isInteger(row.nextOffset) && row.nextOffset === offset + 20 && Number(row.nextOffset) <= 1000 && row.items.length === 20)) throw new Error('Invalid participants');
  const items = row.items.map((item: unknown) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid participant');
    const member = item as Record<string, unknown>;
    if (Object.keys(member).length !== 3 || typeof member.id !== 'string' || !uuid.test(member.id)
      || typeof member.name !== 'string' || !member.name.trim()
      || !(member.department === null || typeof member.department === 'string')) throw new Error('Invalid participant');
    return { id: member.id.toLowerCase(), name: member.name, department: member.department } as MemberParticipant;
  });
  if (new Set(items.map(item => item.id)).size !== items.length) throw new Error('Duplicate participants');
  return { items, nextOffset: row.nextOffset as number | null };
}

export async function searchParticipants(query: string, offset: number, csrfToken: string, signal: AbortSignal, transport: AuthTransport = fetch): Promise<ParticipantPage> {
  const trimmed = query.trim();
  if (!trimmed || trimmed.length > 100 || !Number.isInteger(offset) || offset < 0 || offset > 1000) throw new Error('Invalid search');
  const response = await authResponse((_path, init) => transport('/api/reservation-participants/search', init), '', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken },
    body: JSON.stringify({ query: trimmed, offset }), signal,
  });
  if (response.status !== 200) throw new Error('Invalid search status');
  return parseParticipants(await response.json(), offset);
}

export function participantMessage(error: unknown): string {
  if (error instanceof AuthError && error.status === 429) return '회원 검색 요청이 많습니다. 잠시 후 다시 시도해 주세요.';
  if (error instanceof AuthError && [401, 403].includes(error.status)) return '로그인 상태나 회원 검색 권한을 다시 확인해 주세요.';
  return '회원 검색에 실패했습니다. 연결을 확인하고 다시 시도해 주세요.';
}
