import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service.js';
import { hashPassword, verifyPassword } from './password.service.js';

@Injectable()
export class PasswordCredentialsService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) { }
  // Internal capability only. No HTTP endpoint, no upsert/reset capability.
  async create(userId: string, password: unknown): Promise<void> {
    const passwordHash = await hashPassword(password);
    try {
      await this.prisma.passwordCredential.create({ data: { userId, passwordHash }, select: { userId: true } });
    }
    catch {
      throw new Error('Credential creation failed');
    }
  }
  async verify(userId: string, password: unknown): Promise<boolean> {
    try {
      const credential = await this.prisma.passwordCredential.findUnique({ where: { userId }, select: { passwordHash: true } });
      return credential ? verifyPassword(password, credential.passwordHash) : false;
    } catch {
      return false;
    }
  }
}
