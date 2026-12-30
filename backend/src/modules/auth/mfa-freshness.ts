import type { Actor } from './auth.service.js';
import { AuthError } from './auth-security.js';

export type MfaFreshnessPolicy = 'RECENT' | 'DEV_SESSION' | 'DEMO_SESSION';

function liveSession(actor: Actor, now: number): boolean {
  return !actor.revokedAt
    && actor.authVersion === actor.issuedVersion
    && Number.isFinite(actor.absoluteExpiresAt.getTime())
    && Number.isFinite(actor.idleExpiresAt.getTime())
    && actor.absoluteExpiresAt.getTime() > now
    && actor.idleExpiresAt.getTime() > now;
}

export function validMfa(actor: Actor, now = Date.now()): boolean {
  return liveSession(actor, now)
    && actor.status === 'ACTIVE'
    && actor.role === 'SUPER_ADMIN'
    && !actor.mfaRecoveryUntil
    && !actor.mustChangePassword
    && actor.factorState === 'ACTIVE'
    && Boolean(actor.factorVersion)
    && actor.mfaFactorVersion === actor.factorVersion
    && Boolean(actor.mfaVerifiedAt)
    && actor.mfaVerifiedAt!.getTime() <= now;
}

export function mfaFreshUntil(
  actor: Actor | null,
  policy: MfaFreshnessPolicy = 'RECENT',
  now = Date.now()
): Date | null {
  if (!actor || !validMfa(actor, now)) return null;
  return new Date(policy === 'DEV_SESSION' || policy === 'DEMO_SESSION'
    ? actor.absoluteExpiresAt.getTime()
    : Math.min(actor.mfaVerifiedAt!.getTime() + 300000, actor.absoluteExpiresAt.getTime()));
}

export function requireFreshMfa(
  actor: Actor,
  now = Date.now(),
  policy: MfaFreshnessPolicy = 'RECENT'
): void {
  if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
  if (!liveSession(actor, now)) throw new AuthError('SESSION_INVALID', 401);
  if (!validMfa(actor, now)) throw new AuthError('MFA_REQUIRED', 403);
  const until = mfaFreshUntil(actor, policy, now)!;
  if (now >= until.getTime()) throw new AuthError('MFA_FRESH_REQUIRED', 403);
}
