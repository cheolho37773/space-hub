import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, type Actor } from './auth.service.js';
import { AuthError } from './auth-security.js';
import { validMfa } from './mfa-freshness.js';
export { requireFreshMfa, validMfa } from './mfa-freshness.js';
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
@Injectable()
export class FreshAdminMfaGuard extends AdminMfaGuard {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    await super.canActivate(context);
    this.auth.requireFreshMfa(context.switchToHttp().getRequest<AuthenticatedRequest>().actor!);
    return true;
  }
}
@Injectable()
export class ReadonlyAdminMfaGuard extends AdminMfaGuard {
  protected override touch: boolean = false;
}
