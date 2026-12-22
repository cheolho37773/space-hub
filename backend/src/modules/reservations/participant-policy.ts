import { AuthError } from '../auth/auth-security.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function memberParticipantIds(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 999 || value.some(id => typeof id !== 'string' || !UUID.test(id))) {
    throw new AuthError('RESERVATION_PARTICIPANTS_INVALID', 400);
  }
  const ids = (value as string[]).map(id => id.toLowerCase()).sort();
  if (new Set(ids).size !== ids.length) throw new AuthError('RESERVATION_PARTICIPANTS_INVALID', 400);
  return ids;
}

export function participantSearchInput(value: unknown, query: unknown): { query: string; offset: number } {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || !query || typeof query !== 'object' || Object.keys(query).length) {
    throw new AuthError('PARTICIPANT_SEARCH_INPUT_INVALID', 400);
  }
  const data = value as Record<string, unknown>;
  if (Object.keys(data).some(key => !['query', 'offset'].includes(key))
    || typeof data.query !== 'string' || !data.query.trim() || data.query.trim().length > 100
    || data.offset !== undefined && (!Number.isInteger(data.offset) || Number(data.offset) < 0 || Number(data.offset) > 1000)) {
    throw new AuthError('PARTICIPANT_SEARCH_INPUT_INVALID', 400);
  }
  return { query: data.query.trim(), offset: data.offset === undefined ? 0 : Number(data.offset) };
}

export function participantSearchPattern(query: string): string {
  return '%' + query.replace(/[\\%_]/g, character => '\\' + character) + '%';
}
