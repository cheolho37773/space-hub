import { AuthError } from './auth-security.js';
import { memberText } from '../members/member-policy.js';
import { reviewObject } from '../membership-review/review-policy.js';

export function accountProfileInput(
  value: unknown
): {
  name: string;
  department: string | null;
  expectedVersion: number;
} {
  const input = reviewObject(value, ['name', 'department', 'expectedVersion']);
  const expectedVersion = input.expectedVersion;
  if (typeof expectedVersion !== 'number' || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
  try {
    const name = memberText(input.name);
    if (input.department !== null && typeof input.department !== 'string') {
      throw new Error('Invalid department');
    }
    let department: string | null = null;
    if (typeof input.department === 'string') {
      if (/[\u0000-\u001f\u007f]/.test(input.department)) throw new Error('Invalid department');
      if (input.department.trim()) department = memberText(input.department);
    }
    return { name, department, expectedVersion };
  } catch {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
}
