import type { MemberRole, MemberStatus } from '../../generated/prisma/enums.js';

export class MemberInputError extends Error {
  constructor() {
    super('Invalid member input');
    this.name = 'MemberInputError';
  }
}
export function normalizeEmail(input: unknown): string {
  if (typeof input !== 'string') throw new MemberInputError();
  const email = input.trim().toLowerCase();
  const [local = '', domain = ''] = email.split('@');
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')
    || domain.split('.').some(label => label.length > 63)) throw new MemberInputError();
  if (email.length > 254
    || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(email)
    || email.split('@')[0]!.length > 64) throw new MemberInputError();
  return email;
}
export function pendingMemberInput(input: unknown): {
  email: string;
  name: string;
  department?: string
} {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.getPrototypeOf(input) !== Object.prototype) throw new MemberInputError();
  const data = input as Record<string, unknown>;
  if (Object.keys(data).some(key => !['email', 'name', 'department'].includes(key))) throw new MemberInputError();
  const cleanText = (value: unknown): string => {
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 100
      || /[\u0000-\u001f\u007f]/.test(value)) throw new MemberInputError();
    return value.trim();
  };
  return {
    email: normalizeEmail(data.email),
    name: cleanText(data.name),
    ...(data.department === undefined ? {} : { department: cleanText(data.department) })
  };
}
// Only use a trusted, server-loaded member. Request body claims are not identity.
export function canUseService(member: { status: MemberStatus; role: MemberRole } | null | undefined): boolean {
  return member?.status === 'ACTIVE' && ['MEMBER', 'SUPER_ADMIN'].includes(member.role);
}
export function canManageMembers(member: { status: MemberStatus; role: MemberRole } | null | undefined): boolean {
  return canUseService(member) && member?.role === 'SUPER_ADMIN';
}
