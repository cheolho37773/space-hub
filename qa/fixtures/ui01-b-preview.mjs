import { randomBytes } from 'node:crypto';

// UI-only responses. Secrets are generated in process memory, never persisted or reported.
export function bPreview(base) {
  const copy = value => structuredClone(value);
  const states = { anonymous: copy(base.anonymous), verified: copy(base.admin) };
  const member = base.members[0];
  for (const [key, status] of [['pending', 'PENDING'], ['rejected', 'REJECTED']]) {
    states[key] = {
      ...copy(base.admin),
      user: { id: member.id, name: member.name, email: member.email, role: 'MEMBER', status },
      access: 'SELF_ONLY',
      assurance: 'PASSWORD_ONLY',
      mfa: { required: false, verified: false, factorState: 'NONE', freshUntil: null }
    };
  }
  for (const [key, factorState, assurance] of [
    ['unenrolled', 'NONE', 'PASSWORD_ONLY'],
    ['unverified', 'ACTIVE', 'PASSWORD_ONLY'],
    ['recovery', 'RECOVERY_REQUIRED', 'RECOVERY_ONLY']
  ]) {
    states[key] = {
      ...copy(base.admin),
      assurance,
      mfa: { required: true, verified: false, factorState, freshUntil: null }
    };
  }
  const application = (id, name, applicantId, email) => ({
    id,
    round: 1,
    version: 1,
    status: 'PENDING',
    source: 'DIRECT_SIGNUP',
    snapshot: { name, department: '합성 검토 부서' },
    submittedAt: '2026-11-20T00:00:00.000Z',
    importedAt: null,
    sortAt: '2026-11-20T00:00:00.000Z',
    reviewedAt: null,
    rejectionReason: null,
    legacyDecisionUnknown: false,
    applicant: { id: applicantId, email, memberStatus: 'PENDING' },
    reviewer: null,
    canReview: true
  });
  const applications = [
    application('66666666-6666-4666-8666-666666666661', '합성 심사 신청자',
      '44444444-4444-4444-8444-444444444441', 'preview-review-first@space-hub.invalid'),
    application('66666666-6666-4666-8666-666666666662', '합성 지연 신청자',
      '44444444-4444-4444-8444-444444444442', 'preview-review-late@space-hub.invalid')
  ];
  const selfApplication = application('55555555-5555-4555-8555-555555555551', member.name, member.id, member.email);
  const self = key => {
    const { applicant, reviewer, canReview, ...current } = copy(selfApplication);
    if (key === 'rejected') Object.assign(current, {
      status: 'REJECTED',
      version: 2,
      reviewedAt: '2026-11-20T00:05:00.000Z',
      rejectionReason: '합성 반려 사유: 신청 정보를 확인해 주세요.'
    });
    return { memberStatus: key === 'rejected' ? 'REJECTED' : 'PENDING', current, canResubmit: key === 'rejected' };
  };
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const seed = [...randomBytes(20)].map(value => alphabet[value % alphabet.length]).join('');
  const password = randomBytes(20).toString('hex');
  const otp = '0' + String(randomBytes(4).readUInt32BE() % 100000).padStart(5, '0');
  const recoveryCodes = Array.from({ length: 10 }, () => randomBytes(16).toString('hex'));
  const enrollment = {
    enrollmentId: 'ui01-memory-only-enrollment',
    expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
    secret: seed,
    otpauthUri: `otpauth://totp/UI01-preview?secret=${seed}`,
    // Valid PNG placeholder for the UI decoder; not a real TOTP QR integration.
    qrDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII='
  };
  return { states, applications, self, password, otp, recoveryCodes, enrollment };
}
