import { randomBytes } from 'node:crypto';
import { f11Preview } from './f11-preview.mjs';

export function f12Preview() {
  const base = f11Preview();
  const states = base.states;
  for (const state of Object.values(states)) {
    state.authenticationMethod = state.user ? 'PASSWORD' : null;
    state.loginMethods = { password: !!state.user, google: false };
  }
  const google = structuredClone(states.member);
  google.user = { ...google.user, id: '77777777-7777-4777-8777-777777777777',
    name: 'Google 합성 확인 회원', email: 'f12-google@space-hub.invalid' };
  google.authenticationMethod = 'GOOGLE';
  google.assurance = 'GOOGLE_ONLY';
  google.loginMethods = { password: false, google: true };
  states.google = google;
  states.pending = { ...structuredClone(google), access: 'SELF_ONLY', user: { ...google.user, status: 'PENDING' } };
  states.mfa = { ...structuredClone(states.admin), assurance: 'PASSWORD_ONLY',
    mfa: { ...states.admin.mfa, verified: false, freshUntil: null } };
  const now = new Date().toISOString();
  const application = { id: '88888888-8888-4888-8888-888888888888', round: 1, version: 1,
    status: 'PENDING', source: 'GOOGLE_SIGNUP', snapshot: { name: google.user.name, department: null },
    submittedAt: now, importedAt: null, sortAt: now, reviewedAt: null, rejectionReason: null, legacyDecisionUnknown: false };
  const state = base.remember(randomBytes(32).toString('base64url'));
  const authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: 'synthetic.apps.googleusercontent.com', state
  });
  return { ...base, states, application, authorizationUrl,
    profile: (email = null, readonly = false, life = 300000) => ({ nextAction: 'COMPLETE_PROFILE',
      profile: { email, emailReadOnly: readonly }, expiresAt: new Date(Date.now() + life).toISOString() }) };
}
