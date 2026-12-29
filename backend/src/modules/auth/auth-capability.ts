import { AuthError } from './auth-security.js';
import type { Actor } from './auth.service.js';

export type AuthCapability = 'APPLICATION' | 'SESSION_READ' | 'PASSWORD_CHANGE' | 'LOGOUT';

export function requireAuthCapability(actor: Actor, capability: AuthCapability = 'APPLICATION', now = Date.now()): void {
  if (actor.mustChangePassword) {
    if ((!actor.resetRequestId && !actor.bootstrapTemporary) || !actor.temporaryExpiresAt
      || !Number.isFinite(actor.temporaryExpiresAt.getTime()) || actor.temporaryExpiresAt.getTime() <= now) {
      throw new AuthError('SESSION_INVALID', 401);
    }
    if (capability === 'APPLICATION') throw new AuthError('PASSWORD_CHANGE_REQUIRED', 403);
  }
  if (capability === 'PASSWORD_CHANGE' && actor.mfaRecoveryUntil) {
    throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
  }
}
