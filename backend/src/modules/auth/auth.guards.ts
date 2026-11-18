import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService, type Actor } from './auth.service.js';
import { AuthError } from './auth-security.js';
export type AuthenticatedRequest = Request & { actor?:Actor };
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(AuthService) protected readonly auth:AuthService) {}
  async canActivate(context:ExecutionContext):Promise<boolean> { const req=context.switchToHttp().getRequest<AuthenticatedRequest>(); req.actor=await this.auth.authenticate(req); return true; }
}
@Injectable()
export class ActiveMemberGuard extends SessionGuard {
  override async canActivate(context:ExecutionContext):Promise<boolean> { await super.canActivate(context); if(context.switchToHttp().getRequest<AuthenticatedRequest>().actor?.status!=='ACTIVE') throw new AuthError('FORBIDDEN',403); return true; }
}
@Injectable()
export class AdminMfaGuard extends ActiveMemberGuard {
  override async canActivate(context:ExecutionContext):Promise<boolean> { await super.canActivate(context); const actor=context.switchToHttp().getRequest<AuthenticatedRequest>().actor!; if(actor.role!=='SUPER_ADMIN') throw new AuthError('FORBIDDEN',403); /* F17 must explicitly replace this gate. */ throw new AuthError('MFA_REQUIRED',403); }
}
