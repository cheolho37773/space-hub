import { pendingMemberInput } from '../members/member-policy.js';
import { AuthError } from './auth-security.js';
import { isCommonSignupPassword } from './signup-blocklist.js';

export const SIGNUP_NOTICE_VERSION = 'local-signup-v1';
export const SIGNUP_EVENT_REASON = 'DIRECT_SIGNUP_LOCAL_V1';
export type SignupInput = {
  email: string;
  password: string;
  name: string;
  department?: string
};
export function signupInput(input: unknown): SignupInput {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.getPrototypeOf(input) !== Object.prototype) throw new AuthError('VALIDATION_FAILED', 400);
  const data = input as Record<string, unknown>;
  if (Object.keys(data).some(key => !['email', 'password', 'name', 'department', 'noticeVersion'].includes(key))) throw new AuthError('VALIDATION_FAILED', 400);
  if (data.noticeVersion !== SIGNUP_NOTICE_VERSION) throw new AuthError('NOTICE_VERSION_MISMATCH', 400);
  if (typeof data.password !== 'string') throw new AuthError('VALIDATION_FAILED', 400);
  const password = data.password, points = [...password];
  if (points.length < 15 || points.length > 128 || Buffer.byteLength(password, 'utf8') > 1024
    || password.includes('\0')
    || points.some(point => {
      const code = point.codePointAt(0)!;
      return code >= 0xD800 && code <= 0xDFFF;
    })
    || isCommonSignupPassword(password)) throw new AuthError('PASSWORD_POLICY_FAILED', 400);
  let department = data.department;
  if (typeof department === 'string' && !department.trim() && !/[\u0000-\u001f\u007f]/.test(department)) department = undefined;
  try {
    const member = pendingMemberInput({
      email: data.email,
      name: data.name,
      ...(department === undefined ? {} : { department })
    });
    return { ...member, password };
  } catch {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
}
