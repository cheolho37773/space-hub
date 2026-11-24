import { f12Preview } from './f12-preview.mjs';

export function f15Preview() {
  const base = f12Preview();
  base.states.dual = { ...structuredClone(base.states.member), loginMethods: { password: true, google: true } };
  base.states.googleAdmin = { ...structuredClone(base.states.admin), authenticationMethod: 'GOOGLE',
    assurance: 'GOOGLE_TOTP', loginMethods: { password: true, google: true } };
  base.states.other = { ...structuredClone(base.states.member), user: { ...base.states.member.user,
    id: '99999999-9999-4999-8999-999999999991', name: '수단 전환 합성 회원', email: 'f15-other@space-hub.invalid' } };
  const summary = (password, google, admin = false) => ({ methods: { password, google },
    canAddPassword: !password && google, canRemovePassword: password && google && !admin,
    canLinkGoogle: password && !google, canUnlinkGoogle: password && google });
  return { ...base, summary };
}
