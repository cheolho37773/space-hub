import { randomBytes } from 'node:crypto';
import { previewFixtures } from './ui01-preview.mjs';

// Contract-based synthetic DTOs; reconcile exact reset DTO fields with the final owner handoff.
export function f11Preview() {
  const privateValues = [];
  const remember = value => { privateValues.push(value); return value; };
  const originalPassword = remember('F11 original ' + randomBytes(24).toString('base64url'));
  const newPassword = remember('F11 replacement ' + randomBytes(24).toString('base64url'));
  const temporary = () => remember(randomBytes(24).toString('base64url'));
  const initialTemporary = temporary();
  const source = previewFixtures();
  const admin = structuredClone(source.admin);
  Object.assign(admin, { passwordChangeRequired: false, passwordChangeExpiresAt: null });
  Object.assign(admin.mfa, { freshnessPolicy: 'DEV_SESSION', freshUntil: admin.session.absoluteExpiresAt });
  const anonymous = { ...source.anonymous, passwordChangeRequired: false, passwordChangeExpiresAt: null };
  anonymous.mfa = { ...anonymous.mfa, freshnessPolicy: 'RECENT' };
  const targetUser = { id: '22222222-2222-4222-8222-222222222222', name: 'F11 합성 초기화 대상',
    email: 'f11-preview-target@space-hub.invalid', status: 'ACTIVE', role: 'SUPER_ADMIN' };
  const expiresAt = new Date(Date.now() + 1800000).toISOString();
  const limited = {
    ...structuredClone(admin), user: targetUser, access: 'PASSWORD_CHANGE_ONLY', assurance: 'PASSWORD_ONLY',
    passwordChangeRequired: true, passwordChangeExpiresAt: expiresAt,
    session: { absoluteExpiresAt: expiresAt, idleExpiresAt: expiresAt },
    mfa: { ...admin.mfa, verified: false, freshUntil: null }
  };
  const afterReset = { ...structuredClone(admin), user: targetUser, assurance: 'PASSWORD_ONLY',
    mfa: { ...admin.mfa, verified: false, freshUntil: null } };
  const member = { ...structuredClone(admin),
    user: { id: '33333333-3333-4333-8333-333333333333', name: 'F11 합성 변경 회원',
      email: 'f11-preview-member@space-hub.invalid', role: 'MEMBER', status: 'ACTIVE' },
    assurance: 'PASSWORD_ONLY', mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null, freshnessPolicy: 'RECENT' } };
  const request = {
    id: '55555555-5555-4555-8555-555555555551', status: 'PENDING', version: 1,
    createdAt: new Date().toISOString(), decidedAt: null, issuedAt: null, expiresAt: null,
    target: targetUser, reviewer: null, reason: null,
    allowedActions: ['APPROVE', 'REJECT'], restrictionCode: null
  };
  return { states: { anonymous, admin, limited, afterReset, member }, request,
    originalPassword, newPassword, initialTemporary, temporary, privateValues, remember };
}
