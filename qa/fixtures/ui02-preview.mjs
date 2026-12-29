import { f18Preview } from './f18-preview.mjs';
import { previewFixtures } from './ui01-preview.mjs';
import { bPreview } from './ui01-b-preview.mjs';

export function ui02Preview() {
  const base = f18Preview();
  const legacy = previewFixtures();
  const workflows = bPreview(legacy);
  for (const key of ['pending', 'rejected']) {
    base.states[key] = structuredClone(base.states.member);
    base.states[key].access = 'SELF_ONLY';
    base.states[key].user.status = key.toUpperCase();
  }
  base.states.unenrolled = structuredClone(base.states.mfa);
  base.states.unenrolled.mfa.factorState = 'NONE';
  base.states.long = structuredClone(base.states.member);
  base.states.long.user.name = '매우 긴 합성 계정 이름과 상단 배치 확인 '.repeat(4).trim();
  base.states.long.user.email = 'long-synthetic-account-only-for-layout-check@space-hub.invalid';
  for (const value of [workflows.password, workflows.otp, workflows.enrollment.secret,
    workflows.enrollment.otpauthUri, ...workflows.recoveryCodes]) base.remember(value);
  return { ...base, members: legacy.members, detail: legacy.detail, applications: workflows.applications,
    self: workflows.self, enrollment: workflows.enrollment };
}
