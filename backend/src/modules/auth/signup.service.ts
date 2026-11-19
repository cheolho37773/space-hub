import { Inject, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { AuthError } from './auth-security.js';
import { AuthService } from './auth.service.js';
import { hashPassword } from './password.service.js';
import { signupInput, SIGNUP_EVENT_REASON } from './signup-policy.js';

@Injectable()
export class SignupService {
  constructor(@Inject(PrismaService) private readonly db: PrismaService, @Inject(AuthService) private readonly auth: AuthService) { }
  async signup(request: Request, body: unknown): Promise<{ status: 'PENDING'; nextAction: 'LOGIN' }> {
    await this.auth.requireAnonymousSignup(request);
    const { password, ...member } = signupInput(body);
    await this.auth.reserveSignup(member.email, request.ip ?? request.socket.remoteAddress ?? 'unknown');
    let passwordHash: string;
    try {
      passwordHash = await hashPassword(password);
    }
    catch {
      throw new AuthError('SERVICE_NOT_READY', 503);
    }
    try {
      await this.db.$transaction(async tx => {
        const user = await tx.user.create({
          data: {
            ...member,
            status: 'PENDING',
            role: 'MEMBER'
          }, select: { id: true }
        });
        await tx.passwordCredential.create({ data: { userId: user.id, passwordHash }, select: { userId: true } });
        await tx.memberSecurityEvent.create({
          data: {
            userId: user.id,
            kind: 'MEMBER_CREATED',
            nextStatus: 'PENDING',
            reasonCode: SIGNUP_EVENT_REASON
          }, select: { id: true }
        });
      });
    } catch (error) {
      throw new AuthError((error as { code?: string })?.code === 'P2002' ? 'SIGNUP_UNAVAILABLE' : 'SERVICE_NOT_READY', (error as { code?: string })?.code === 'P2002' ? 409 : 503);
    }
    return { status: 'PENDING', nextAction: 'LOGIN' };
  }
}
