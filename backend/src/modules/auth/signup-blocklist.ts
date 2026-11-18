// Project-maintained predictable examples; never queried against an external service.
// Small local baseline, not a comprehensive breached-password corpus.
export const SIGNUP_BLOCKLIST_VERSION = 'local-common-v1';
const COMMON_PASSWORDS = new Set([
  'passwordpassword', 'password123456789', '123456789012345',
  'qwertyuiopasdfgh', '1234567890abcdef', 'iloveyouiloveyou',
  'letmeinletmeinletmein', 'adminadminadmin', 'welcome123456789',
  'correct horse battery staple',
]);
export function isCommonSignupPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}
