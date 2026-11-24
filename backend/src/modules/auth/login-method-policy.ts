import { AuthError } from './auth-security.js';
import { reviewObject } from '../membership-review/review-policy.js';
import { newPassword } from './password-policy.js';

export const METHOD_OPERATIONS = ['GOOGLE_LINK', 'GOOGLE_UNLINK', 'PASSWORD_ADD', 'PASSWORD_REMOVE'] as const;
export type MethodOperation = typeof METHOD_OPERATIONS[number];
export type MethodPurpose = 'LINK' | 'REAUTH';

export function methodOperation(value: unknown): MethodOperation {
  if (!METHOD_OPERATIONS.some(item => item === value)) throw new AuthError('VALIDATION_FAILED', 400);
  return value as MethodOperation;
}

export function methodPassword(value: unknown) {
  const input = reviewObject(value, ['operation', 'currentPassword']);
  const operation = methodOperation(input.operation);
  if (operation === 'PASSWORD_ADD' || typeof input.currentPassword !== 'string' || !input.currentPassword
    || Buffer.byteLength(input.currentPassword, 'utf8') > 1024 || input.currentPassword.includes('\0')) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  return { operation, currentPassword: input.currentPassword };
}

export function methodGoogle(
  value: unknown
): { operation: MethodOperation; purpose: MethodPurpose } {
  const input = reviewObject(value, ['operation', 'purpose']);
  const operation = methodOperation(input.operation);
  if (operation === 'GOOGLE_LINK' && input.purpose === 'LINK') return { operation, purpose: 'LINK' };
  if (['PASSWORD_ADD', 'PASSWORD_REMOVE'].includes(operation) && input.purpose === 'REAUTH') return { operation, purpose: 'REAUTH' };
  throw new AuthError('VALIDATION_FAILED', 400);
}

export function methodNewPassword(value: unknown): string {
  const input = reviewObject(value, ['newPassword', 'newPasswordConfirmation']);
  const password = newPassword(input.newPassword);
  if (input.newPasswordConfirmation !== password) throw new AuthError('PASSWORD_CONFIRMATION_MISMATCH', 400);
  return password;
}
