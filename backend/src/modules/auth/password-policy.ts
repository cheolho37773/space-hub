import { AuthError } from './auth-security.js';
import { isCommonSignupPassword } from './signup-blocklist.js';

export function newPassword(value: unknown): string {
  if (typeof value !== 'string') throw new AuthError('VALIDATION_FAILED', 400);
  const points = [...value];
  if (points.length < 15 || points.length > 128 || Buffer.byteLength(value, 'utf8') > 1024
    || value.includes('\0') || isCommonSignupPassword(value)
    || points.some(point => {
      const code = point.codePointAt(0)!;
      return code >= 0xD800 && code <= 0xDFFF;
    })) {
    throw new AuthError('PASSWORD_POLICY_FAILED', 400);
  }
  return value;
}
