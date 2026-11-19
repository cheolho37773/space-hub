import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { pendingMemberInput } from './member-policy.js';
import { createPendingMemberWithinTransaction, PUBLIC_MEMBER_SELECT } from './pending-member.js';

export { PUBLIC_MEMBER_SELECT };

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
      return await this.prisma.$transaction(tx =>
        createPendingMemberWithinTransaction(tx, data, 'SIGNUP_PENDING_APPROVAL')
      );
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
