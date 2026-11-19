import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, type Actor } from './auth.service.js';
import { AuthError } from './auth-security.js';
export type AuthenticatedRequest = Request & { actor?: Actor };
@Injectable()
export class SessionGuard implements CanActivate {
  protected touch: boolean = true;
  constructor(@Inject(AuthService) protected readonly auth: AuthService) { }
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    req.actor = await this.auth.authenticate(req, this.touch);
    return true;
  }
}
@Injectable()
export class ActiveMemberGuard extends SessionGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const actor = context.switchToHttp().getRequest<AuthenticatedRequest>().actor!;
    if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
    if (actor.status !== 'ACTIVE') throw new AuthError('FORBIDDEN', 403);
    return true;
  }
}
@Injectable()
export class AdminMfaGuard extends ActiveMemberGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    const actor = context.switchToHttp().getRequest<AuthenticatedRequest>().actor!;
    if (actor.role !== 'SUPER_ADMIN') throw new AuthError('FORBIDDEN', 403);
    if (!validMfa(actor)) throw new AuthError('MFA_REQUIRED', 403);
    return true;
  }
}
export function validMfa(actor: Actor, now = Date.now()): boolean {
  return actor.status === 'ACTIVE' && actor.role === 'SUPER_ADMIN' && !actor.mfaRecoveryUntil
    && actor.factorState === 'ACTIVE'
    && Boolean(actor.factorVersion)
    && actor.mfaFactorVersion === actor.factorVersion
    && Boolean(actor.mfaVerifiedAt)
    && actor.mfaVerifiedAt!.getTime() <= now;
}
export function requireFreshMfa(actor: Actor, now = Date.now()): void {
  if (actor.mfaRecoveryUntil) throw new AuthError('MFA_RECOVERY_RESTRICTED', 403);
  if (!validMfa(actor, now)) throw new AuthError('MFA_REQUIRED', 403);
  if (now - actor.mfaVerifiedAt!.getTime() >= 300000) throw new AuthError('MFA_FRESH_REQUIRED', 403);
}
@Injectable()
export class FreshAdminMfaGuard extends AdminMfaGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    requireFreshMfa(context.switchToHttp().getRequest<AuthenticatedRequest>().actor!);
    return true;
  }
}
@Injectable()
export class ReadonlyAdminMfaGuard extends AdminMfaGuard {
  protected override touch: boolean = false;
}
