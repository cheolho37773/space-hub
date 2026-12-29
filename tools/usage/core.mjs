export class UsageError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

export const fail = code => {
  throw new UsageError(code);
};
export const FIELDS = Object.freeze([
  'input_tokens',
  'cached_input_tokens',
  'cache_write_input_tokens',
  'output_tokens',
  'reasoning_output_tokens',
  'total_tokens'
]);
export const ROLES = Object.freeze(['orchestrator', 'backend', 'frontend', 'qa']);
export const REASONS = Object.freeze([
  'missing_baseline',
  'missing_end_counter',
  'invalid_boundary',
  'counter_reset_or_invalid',
  'counter_decreased',
  'invalid_counter',
  'source_identity_mismatch',
  'missing_metric',
  'completion_unverified',
  'partial_line',
  'invalid_event_time',
  'end_source_unavailable',
  'not_billing_or_quota',
  'context_normalization_not_excluded'
]);
export function canonicalTime(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value)))
    fail('INVALID_TIMESTAMP');
  return new Date(value).toISOString();
}

export function featureId(value) {
  if (typeof value !== 'string' || !/^(?:F|OPS)\d{2,6}$/.test(value))
    fail('INVALID_FEATURE');
  return value;
}

export function threadId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    fail('INVALID_THREAD');
  return value;
}

export function counters(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    return null;
  const result = Object.fromEntries(FIELDS.map(key => [key, value[key] ?? null]));
  if (Object.values(result).every(value => value === null))
    return null;
  if (Object.values(result).some(value => value !== null && (!Number.isSafeInteger(value) || value < 0)))
    fail('INVALID_COUNTER');
  return result;
}

export function difference(start, end) {
  const reasons = new Set([...(start?.warnings ?? []), ...(end?.warnings ?? [])]);
  if (!start?.counters)
    reasons.add('missing_baseline');
  if (!end?.counters)
    reasons.add('missing_end_counter');
  if (start?.at && end?.at && Date.parse(start.at) > Date.parse(end.at))
    reasons.add('invalid_boundary');
  const delta = Object.fromEntries(FIELDS.map(key => {
    const a = start?.counters?.[key], b = end?.counters?.[key];
    if (a == null || b == null)
      return [key, null];
    if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < a) {
      reasons.add('counter_reset_or_invalid');
      return [key, null];
    }
    return [key, b - a];
  }));
  const invalid = [
    'counter_reset_or_invalid',
    'counter_decreased',
    'invalid_boundary',
    'invalid_counter',
    'source_identity_mismatch',
    'invalid_event_time'
  ].some(reason => reasons.has(reason));
  if (invalid)
    for (const key of FIELDS) delta[key] = null;
  const available = Object.values(delta).some(value => value !== null);
  if (available && Object.values(delta).some(value => value === null))
    reasons.add('missing_metric');
  if (available && !end?.complete)
    reasons.add('completion_unverified');
  reasons.add('not_billing_or_quota');
  reasons.add('context_normalization_not_excluded');
  return {
    status: !available
      ? 'unavailable'
      : !end?.complete || reasons.has('partial_line') || reasons.has('missing_metric') ? 'provisional' : 'measured',
    counters: delta,
    reasons: [...reasons],
  };
}

export function parseArgs(args) {
  const [command, ...rest] = args;
  const keys = {
    start: ['feature', 'root-thread-id'],
    register: ['feature', 'thread-id', 'role'],
    finish: ['feature'],
    report: ['feature']
  }[command];
  if (!keys || rest.length !== keys.length * 2)
    fail('INVALID_ARGUMENTS');
  const values = {};
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i].replace(/^--/, '');
    if (rest[i] !== `--${key}` || !keys.includes(key) || Object.hasOwn(values, key) || !rest[i + 1])
      fail('INVALID_ARGUMENTS');
    values[key] = rest[i + 1];
  }
  featureId(values.feature);
  if (values['root-thread-id'])
    threadId(values['root-thread-id']);
  if (values['thread-id'])
    threadId(values['thread-id']);
  if (values.role && (!ROLES.includes(values.role) || values.role === 'orchestrator'))
    fail('INVALID_ROLE');
  return {
    command,
    ...values
  };
}
