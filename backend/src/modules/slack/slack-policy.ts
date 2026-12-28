import { AuthError } from '../auth/auth-security.js';
import { SlackApiError } from './slack-client.js';
import { reviewObject } from '../membership-review/review-policy.js';

export const NOTIFICATION_EVENTS = [
  'MEMBERSHIP_SUBMITTED', 'MEMBERSHIP_DECIDED', 'RESERVATION_CREATED', 'RESERVATION_CHANGED', 'PARTICIPANT_ADDED',
  'PARTICIPANT_REMOVED', 'RESERVATION_CANCELLED', 'ADMIN_CANCELLED', 'BLOCK_IMPACT', 'DELIVERY_FAILED'
] as const;
export type NotificationEvent = typeof NOTIFICATION_EVENTS[number];
export type RuleField = 'dm' | 'publicChannel' | 'adminChannel';
export type Rule = { event: NotificationEvent; dm: boolean; publicChannel: boolean; adminChannel: boolean };
export type RuleLock = { event: NotificationEvent; field: RuleField; value: boolean; reason: 'PRIVATE_EVENT' | 'MANDATORY_DM' | 'NO_DM_TARGET' };
export const MANDATORY_EVENTS: NotificationEvent[] = ['ADMIN_CANCELLED', 'BLOCK_IMPACT'];
export const RULE_LOCKS: readonly RuleLock[] = [
  { event: 'MEMBERSHIP_SUBMITTED', field: 'publicChannel', value: false, reason: 'PRIVATE_EVENT' },
  { event: 'MEMBERSHIP_DECIDED', field: 'publicChannel', value: false, reason: 'PRIVATE_EVENT' },
  { event: 'DELIVERY_FAILED', field: 'publicChannel', value: false, reason: 'PRIVATE_EVENT' },
  { event: 'ADMIN_CANCELLED', field: 'dm', value: true, reason: 'MANDATORY_DM' },
  { event: 'BLOCK_IMPACT', field: 'dm', value: true, reason: 'MANDATORY_DM' },
  { event: 'MEMBERSHIP_SUBMITTED', field: 'dm', value: false, reason: 'NO_DM_TARGET' },
  { event: 'DELIVERY_FAILED', field: 'dm', value: false, reason: 'NO_DM_TARGET' }
];
export const CHANNEL_ID = /^[CG][A-Z0-9]{6,}$/;
export const SLACK_USER_ID = /^[UW][A-Z0-9]{6,}$/;
export const LINK_CODE = /^\d{6}$/;
export const LINK_TTL_MS = 10 * 60 * 1000;
export const LINK_START_COOLDOWN_MS = 60 * 1000;
export const LINK_MAX_FAILURES = 5;
export const TEST_MESSAGE_COOLDOWN_MS = 60 * 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const invalid = (code: string): never => { throw new AuthError(code, 400); };
const isBool = (value: unknown): value is boolean => typeof value === 'boolean';
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

export function channelIdInput(value: unknown): string {
  const data = reviewObject(value, ['channelId']);
  if (typeof data.channelId !== 'string' || !CHANNEL_ID.test(data.channelId)) invalid('SLACK_CHANNEL_ID_INVALID');
  return data.channelId as string;
}

export type SettingsInput = {
  version: number;
  defaultPublicChannelId: string | null;
  adminChannelId: string | null;
  rules: Rule[];
  buildingChannels: { buildingId: string; channelId: string | null }[];
  allowExternalChannelIds: string[];
};
function channelOrNull(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !CHANNEL_ID.test(value)) invalid('SLACK_CHANNEL_ID_INVALID');
  return value as string;
}
export function settingsInput(value: unknown): SettingsInput {
  const data = reviewObject(value, ['version', 'defaultPublicChannelId', 'adminChannelId', 'rules', 'buildingChannels', 'allowExternalChannelIds']);
  if (typeof data.version !== 'number' || !Number.isSafeInteger(data.version) || data.version < 1 || data.version > 2147483647) invalid('NOTIFICATION_SETTINGS_INVALID');
  if (!Array.isArray(data.rules) || data.rules.length !== NOTIFICATION_EVENTS.length) invalid('NOTIFICATION_SETTINGS_INVALID');
  const seen = new Set<string>();
  const rules = (data.rules as unknown[]).map(item => {
    const rule = reviewObject(item, ['event', 'dm', 'publicChannel', 'adminChannel']);
    if (typeof rule.event !== 'string' || !(NOTIFICATION_EVENTS as readonly string[]).includes(rule.event) || seen.has(rule.event)
      || !isBool(rule.dm) || !isBool(rule.publicChannel) || !isBool(rule.adminChannel)) invalid('NOTIFICATION_SETTINGS_INVALID');
    seen.add(rule.event as string);
    return { event: rule.event as NotificationEvent, dm: rule.dm as boolean, publicChannel: rule.publicChannel as boolean, adminChannel: rule.adminChannel as boolean };
  });
  if (!Array.isArray(data.buildingChannels) || data.buildingChannels.length > 200) invalid('NOTIFICATION_SETTINGS_INVALID');
  const buildings = new Set<string>();
  const buildingChannels = (data.buildingChannels as unknown[]).map(item => {
    const row = reviewObject(item, ['buildingId', 'channelId']);
    if (!isUuid(row.buildingId) || buildings.has(row.buildingId)) invalid('NOTIFICATION_SETTINGS_INVALID');
    buildings.add(row.buildingId as string);
    return { buildingId: row.buildingId as string, channelId: channelOrNull(row.channelId) };
  });
  if (!Array.isArray(data.allowExternalChannelIds) || data.allowExternalChannelIds.length > 300
    || (data.allowExternalChannelIds as unknown[]).some(id => typeof id !== 'string' || !CHANNEL_ID.test(id))) invalid('NOTIFICATION_SETTINGS_INVALID');
  const defaultPublicChannelId = channelOrNull(data.defaultPublicChannelId);
  const adminChannelId = channelOrNull(data.adminChannelId);
  for (const lock of RULE_LOCKS) {
    const rule = rules.find(row => row.event === lock.event)!;
    if (rule[lock.field] !== lock.value) invalid('NOTIFICATION_RULE_LOCKED');
  }
  return {
    version: data.version as number, defaultPublicChannelId, adminChannelId, rules, buildingChannels,
    allowExternalChannelIds: data.allowExternalChannelIds as string[]
  };
}

export function testMessageInput(value: unknown): { target: 'DEFAULT_PUBLIC' | 'ADMIN' | 'BUILDING'; buildingId: string | null } {
  const data = reviewObject(value, ['target', 'buildingId'], ['target']);
  if (data.target !== 'DEFAULT_PUBLIC' && data.target !== 'ADMIN' && data.target !== 'BUILDING') invalid('VALIDATION_FAILED');
  if (data.target === 'BUILDING') {
    if (!isUuid(data.buildingId)) invalid('VALIDATION_FAILED');
  } else if (data.buildingId !== undefined) invalid('VALIDATION_FAILED');
  return { target: data.target as 'DEFAULT_PUBLIC' | 'ADMIN' | 'BUILDING', buildingId: data.target === 'BUILDING' ? data.buildingId as string : null };
}
export function linkStartInput(value: unknown): { slackUserId: string | null } {
  const data = reviewObject(value ?? {}, ['slackUserId'], []);
  if (data.slackUserId === undefined || data.slackUserId === null) return { slackUserId: null };
  if (typeof data.slackUserId !== 'string' || !SLACK_USER_ID.test(data.slackUserId)) invalid('VALIDATION_FAILED');
  return { slackUserId: data.slackUserId as string };
}
export function linkConfirmInput(value: unknown): string {
  const data = reviewObject(value, ['code']);
  if (typeof data.code !== 'string' || !LINK_CODE.test(data.code)) invalid('VALIDATION_FAILED');
  return data.code as string;
}
export function prefsInput(value: unknown): boolean {
  const data = reviewObject(value, ['dmEnabled']);
  if (!isBool(data.dmEnabled)) invalid('VALIDATION_FAILED');
  return data.dmEnabled as boolean;
}
export const noBody = (request: { body?: unknown }): void => {
  const body = request.body;
  if (body !== undefined && !(typeof body === 'object' && body !== null && !Array.isArray(body) && Object.keys(body).length === 0)) {
    throw new AuthError('VALIDATION_FAILED', 400);
  }
};

// Public error that may carry a few fixed, non-secret detail keys (see error.filter.ts).
export class SlackError extends AuthError {
  constructor(code: string, status: number, readonly details?: Record<string, string | number>, retryAfter?: number) {
    super(code, status, retryAfter);
  }
}

export type SendReason = 'NOT_IN_CHANNEL' | 'CHANNEL_NOT_FOUND' | 'TOKEN_INVALID' | 'UNREACHABLE';
// Fixed public translation of a failed Slack send. Slack text, tokens and URLs are never forwarded.
export function sendFailure(error: unknown): never {
  if (!(error instanceof SlackApiError)) throw error;
  if (error.kind === 'RATE_LIMITED') throw new SlackError('SLACK_RATE_LIMITED', 429, { retryAfter: error.retryAfter ?? 30 }, error.retryAfter ?? 30);
  const reason: SendReason = error.kind === 'NOT_IN_CHANNEL' ? 'NOT_IN_CHANNEL'
    : error.kind === 'CHANNEL_NOT_FOUND' || error.kind === 'ARCHIVED' ? 'CHANNEL_NOT_FOUND'
      : error.kind === 'TOKEN_INVALID' || error.kind === 'SCOPE_MISSING' ? 'TOKEN_INVALID' : 'UNREACHABLE';
  throw new SlackError('SLACK_SEND_FAILED', 502, { reason });
}
