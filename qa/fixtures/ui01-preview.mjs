// Design-only synthetic responses. No backend imports, database, real account, or secret.
export function previewFixtures(now = Date.now()) {
  const adminId = '11111111-1111-4111-8111-111111111111';
  const anonymous = {
    user: null, session: null, access: 'ANONYMOUS', assurance: 'NONE',
    mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null },
    csrfToken: 'ui01-design-only-anonymous-csrf'
  };
  const admin = {
    user: {
      id: adminId, name: '디자인 검토 운영자', email: 'preview-admin@space-hub.invalid',
      status: 'ACTIVE', role: 'SUPER_ADMIN'
    },
    session: {
      absoluteExpiresAt: new Date(now + 8 * 60 * 60 * 1000).toISOString(),
      idleExpiresAt: new Date(now + 30 * 60 * 1000).toISOString()
    },
    access: 'MEMBER', assurance: 'PASSWORD_TOTP',
    mfa: { required: true, verified: true, factorState: 'ACTIVE', freshUntil: new Date(now + 5 * 60 * 1000).toISOString() },
    csrfToken: 'ui01-design-only-admin-csrf'
  };
  const statuses = ['ACTIVE', 'ACTIVE', 'PENDING', 'REJECTED', 'SUSPENDED'];
  const departments = ['공간 운영팀', '서비스 기획팀', '고객 지원팀', '공간 운영팀', null];
  const members = statuses.map((status, index) => ({
    id: `${index + 2}${'2'.repeat(7)}-2222-4222-8222-222222222222`,
    name: `합성 사용자 ${String(index + 1).padStart(2, '0')}`,
    email: `preview-member-${index + 1}@space-hub.invalid`,
    department: departments[index], status, role: index === 1 ? 'SUPER_ADMIN' : 'MEMBER',
    createdAt: `2026-11-${20 - index}T00:00:00.000Z`, statusVersion: 1
  }));
  const detail = member => ({
    ...member,
    allowedActions: member.status === 'ACTIVE' ? ['SUSPEND'] : [],
    restrictionCode: member.status === 'SUSPENDED' ? 'STATUS_ORIGIN_UNKNOWN' : member.status === 'ACTIVE' ? null : 'MEMBER_STATE_INVALID',
    suspensionOrigin: member.status === 'SUSPENDED' ? 'UNKNOWN' : 'NOT_SUSPENDED',
    allowedRoleChanges: member.status === 'ACTIVE' ? [member.role === 'MEMBER' ? 'SUPER_ADMIN' : 'MEMBER'] : [],
    roleRestrictionCode: member.status === 'ACTIVE' ? null : 'MEMBER_STATE_INVALID'
  });
  return { anonymous, admin, members, detail };
}
