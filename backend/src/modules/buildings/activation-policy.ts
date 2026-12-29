import { buildingTransition } from './building-policy.js';
import { confirmationInput } from './deletion-policy.js';
import { reviewObject } from '../membership-review/review-policy.js';

export function activationInput(value: unknown, confirm: boolean): { reason: string; token: string | null } {
  const data = reviewObject(value, confirm ? ['reason', 'confirmationToken'] : ['reason']);
  const { reason } = buildingTransition({ expectedVersion: 1, reason: data.reason });
  return { reason, token: confirm ? confirmationInput({ confirmationToken: data.confirmationToken }) : null };
}
