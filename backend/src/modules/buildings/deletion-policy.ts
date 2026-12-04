import { timingSafeEqual } from 'node:crypto';
import { AuthError, type AuthSecurity } from '../auth/auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';

export type DeleteKind = 'BUILDING' | 'FLOOR' | 'SPACE';
type OperatingImpact = { operatingPolicies: number; operatingWindows: number; operatingClosures: number; operatingPolicyEvents: number };
type TimetableImpact = { reservations: number; spaceBlocks: number; reservationParticipants: number; spaceOccupancies: number; reservationChanges: number; outboxEvents: number };
export type DeleteImpact = OperatingImpact & TimetableImpact & { buildings: number; floors: number; spaces: number; spaceAmenityLinks: number; spacePhotos: number; buildingEvents: number; floorEvents: number; spaceEvents: number; hasRelatedData: boolean };

export function deletionImpact(counts: Omit<DeleteImpact, 'hasRelatedData' | keyof OperatingImpact | keyof TimetableImpact> & Partial<OperatingImpact & TimetableImpact>): DeleteImpact {
  const all = { reservationParticipants: 0, spaceOccupancies: 0, reservationChanges: 0, outboxEvents: 0, reservations: 0, spaceBlocks: 0, operatingPolicies: 0, operatingWindows: 0, operatingClosures: 0, operatingPolicyEvents: 0, ...counts };
  if (Object.values(all).some(value => !Number.isSafeInteger(value) || value < 0)) throw new AuthError('SERVICE_NOT_READY', 503);
  return { ...all, hasRelatedData: Object.values(all).reduce((sum, value) => sum + value, 0) > 1 };
}

export function confirmationInput(value: unknown): string {
  const data = reviewObject(value, ['confirmationToken']);
  if (typeof data.confirmationToken !== 'string' || data.confirmationToken.length > 2048) throw new AuthError('VALIDATION_FAILED', 400);
  return data.confirmationToken;
}

export function issueConfirmation(
  scope: string,
  digest: string,
  security: Pick<AuthSecurity, 'hmac'>,
  now = Date.now(),
  purpose: 'deletion' | 'activation' = 'deletion'
) {
  const payload = Buffer.from(JSON.stringify({ scope, digest, issuedAt: now })).toString('base64url');
  return {
    confirmationToken: payload + '.' + security.hmac(purpose + '-confirmation', payload),
    expiresAt: new Date(now + 300000).toISOString()
  };
}

export function verifyConfirmation(
  token: string,
  scope: string,
  digest: string,
  security: Pick<AuthSecurity, 'hmac'>,
  now = Date.now(),
  purpose: 'deletion' | 'activation' = 'deletion'
): void {
  const parts = token.split('.');
  const payload = parts[0] ?? '';
  const signature = parts[1] ?? '';
  const expected = security.hmac(purpose + '-confirmation', payload);
  if (token.length > 2048 || parts.length !== 2 || !payload || !/^[A-Za-z0-9_-]+$/.test(payload)
    || Buffer.from(payload, 'base64url').toString('base64url') !== payload
    || !/^[A-Za-z0-9_-]{43}$/.test(signature) || signature.length !== expected.length
    || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw new AuthError('VALIDATION_FAILED', 400);
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  }
  catch {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  const parsed = reviewObject(value, ['scope', 'digest', 'issuedAt']);
  if (parsed.scope !== scope || typeof parsed.digest !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(parsed.digest)
    || typeof parsed.issuedAt !== 'number' || !Number.isSafeInteger(parsed.issuedAt) || parsed.issuedAt > now || parsed.issuedAt < 0) throw new AuthError('VALIDATION_FAILED', 400);
  if (now - parsed.issuedAt >= 300000 || parsed.digest !== digest) throw new AuthError(purpose === 'activation' ? 'ACTIVATION_PREVIEW_STALE' : 'DELETE_PREVIEW_STALE', 409);
}
