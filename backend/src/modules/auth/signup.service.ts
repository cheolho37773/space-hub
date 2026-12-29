import { Inject, Injectable } from '@nestjs/common';
import { clientIp } from '../../common/http/client-ip.js';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from './auth-security.js';
import { AuthService } from './auth.service.js';
import { hashPassword } from './password.service.js';
import { signupInput, SIGNUP_EVENT_REASON } from './signup-policy.js';
import { createPendingMemberWithinTransaction } from '../members/pending-member.js';

@Injectable()
export class SignupService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService, @Inject(AuthService) private readonly auth: AuthService) { }
  async signup(request: Request, body: unknown): Promise<{ status: 'PENDING'; nextAction: 'LOGIN' }> {
    await this.auth.requireAnonymousSignup(request);
    const { password, ...member } = signupInput(body);
    await this.auth.reserveSignup(member.email, clientIp(request));
    let passwordHash: string;
    try {
      passwordHash = await hashPassword(password);
    }
    catch {
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    try {
      const correlation = request.res?.locals.requestId;
      const requestId = typeof correlation === 'string' && /^[0-9a-f-]{36}$/.test(correlation)
        ? correlation
        : randomUUID();
      await this.db.$transaction(tx =>
        createPendingMemberWithinTransaction(tx, member, SIGNUP_EVENT_REASON, passwordHash, requestId)
      );
    } catch (error) {
      throw new AuthError((error as { code?: string })?.code === 'P2002' ? 'SIGNUP_UNAVAILABLE' : 'SERVICE_NOT_READY', (error as { code?: string })?.code === 'P2002' ? 409 : 503);
    }
    return { status: 'PENDING', nextAction: 'LOGIN' };
  }
}
