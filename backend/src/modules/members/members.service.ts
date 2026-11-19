import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { pendingMemberInput } from './member-policy.js';

// Explicit allowlist: never include credentials or internal event relations.
export const PUBLIC_MEMBER_SELECT = Object.freeze({
  id: true,
  email: true,
  name: true,
  department: true,
  status: true,
  role: true,
  createdAt: true,
  updatedAt: true
} as const);
export class MemberOperationError extends Error {
  constructor(readonly code: 'EMAIL_UNAVAILABLE' | 'MEMBER_OPERATION_FAILED') {
    super(code);
    this.name = 'MemberOperationError';
  }
}
@Injectable()
export class MembersService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) { }
  async createPendingMember(input: unknown) {
    const data = pendingMemberInput(input);
    try {
      return await this.prisma.$transaction(async tx => {
        const user = await tx.user.create({
          data: {
            ...data,
            status: 'PENDING',
            role: 'MEMBER'
          }, select: PUBLIC_MEMBER_SELECT
        });
        await tx.memberSecurityEvent.create({
          data: {
            userId: user.id,
            kind: 'MEMBER_CREATED',
            nextStatus: 'PENDING',
            reasonCode: 'SIGNUP_PENDING_APPROVAL'
          }, select: { id: true }
        });
        return user;
      });
    } catch (error) {
      throw new MemberOperationError((error as { code?: string }).code === 'P2002' ? 'EMAIL_UNAVAILABLE' : 'MEMBER_OPERATION_FAILED');
    }
  }
  async findPublicMember(id: string) {
    try {
      return await this.prisma.user.findUnique({ where: { id }, select: PUBLIC_MEMBER_SELECT });
    }
    catch {
      throw new MemberOperationError('MEMBER_OPERATION_FAILED');
    }
  }
}
