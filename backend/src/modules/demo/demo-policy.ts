import { AuthError } from '../auth/auth-security.js';

export type GuestRole = 'MEMBER' | 'OPERATOR';

// All demo accounts use the reserved example.invalid domain; the reset Job refuses a database with any other address.
export const GUEST_DOMAIN = 'guest.example.invalid';
export const SAMPLE_ADMIN_EMAIL = 'operator@sample.example.invalid';

export const DEMO_ENTER_LIMITS = Object.freeze({ ip: 30, total: 300 });

export function guestRole(body: unknown): GuestRole {
  const role = body && typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 1
    ? (body as { role?: unknown }).role
    : undefined;
  if (role !== 'MEMBER' && role !== 'OPERATOR') throw new AuthError('VALIDATION_FAILED', 400);
  return role;
}

export function isProtectedDemoMember(email: string): boolean {
  return email === SAMPLE_ADMIN_EMAIL || email.endsWith(`@${GUEST_DOMAIN}`);
}

// Planned time only: the platform runs the reset Job on the hour, and a run can be late or skipped.
export function nextResetAt(now = Date.now()): string {
  const hour = 3_600_000;
  return new Date((Math.floor(now / hour) + 1) * hour).toISOString();
}
