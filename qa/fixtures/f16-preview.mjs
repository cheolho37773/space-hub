import { f15Preview } from './f15-preview.mjs';

export function f16Preview() {
  const base = f15Preview();
  base.states.member.user.name = '내 계정 합성 회원';
  base.states.other.user.name = '전환한 합성 회원';
  base.states.recovery = structuredClone(base.states.admin);
  base.states.recovery.assurance = 'RECOVERY_ONLY';
  Object.assign(base.states.recovery.mfa, { verified: false, factorState: 'RECOVERY_REQUIRED', freshUntil: null });
  base.states.stale = structuredClone(base.states.admin);
  Object.assign(base.states.stale.mfa, { freshnessPolicy: 'RECENT', freshUntil: new Date(Date.now() - 1000).toISOString() });
  const profiles = Object.fromEntries(Object.entries(base.states).filter(([, state]) => state.user).map(([name, state]) =>
    [name, { email: state.user.email, name: state.user.name, department: null, profileVersion: 7 }]));
  const now = Date.now();
  const rows = [true, false].map((current, index) => ({
    id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${index + 1}`,
    current,
    issuedAt: new Date(now - (index + 1) * 60000).toISOString(),
    lastSeenAt: new Date(now - 30000).toISOString(),
    idleExpiresAt: base.states.member.session.idleExpiresAt,
    absoluteExpiresAt: base.states.member.session.absoluteExpiresAt,
    authenticationMethod: index ? 'GOOGLE' : 'PASSWORD'
  }));
  return { ...base, profiles, rows };
}
