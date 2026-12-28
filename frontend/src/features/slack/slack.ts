import { AuthError, type AuthTransport } from '../auth/session.ts';
import { commonMessage, exact, isRecord, isText, isTime, isUuid, record } from '../admin-reservations/common.ts';

export const slackStatuses = ['NOT_CONFIGURED', 'CONNECTED', 'TOKEN_INVALID', 'SCOPE_MISSING', 'WRONG_WORKSPACE', 'UNREACHABLE'] as const;
export type SlackStatus = typeof slackStatuses[number];
export const notificationEvents = [
  'MEMBERSHIP_SUBMITTED', 'MEMBERSHIP_DECIDED', 'RESERVATION_CREATED', 'RESERVATION_CHANGED', 'PARTICIPANT_ADDED',
  'PARTICIPANT_REMOVED', 'RESERVATION_CANCELLED', 'ADMIN_CANCELLED', 'BLOCK_IMPACT', 'DELIVERY_FAILED',
] as const;
export type NotificationEvent = typeof notificationEvents[number];
export type RuleField = 'dm' | 'publicChannel' | 'adminChannel';
export const ruleFields: RuleField[] = ['dm', 'publicChannel', 'adminChannel'];
export type LockReason = 'PRIVATE_EVENT' | 'MANDATORY_DM' | 'NO_DM_TARGET';
export type Channel = { id: string; name: string; extShared: boolean };
export type Rule = { event: NotificationEvent; dm: boolean; publicChannel: boolean; adminChannel: boolean };
export type RuleLock = { event: NotificationEvent; field: RuleField; value: boolean; reason: LockReason };
export type SlackConnection = {
  enabled: boolean; status: SlackStatus; envLabel: 'TEST' | 'DEV' | 'PROD' | null; teamName: string | null;
  missingScopes: string[]; disconnected: boolean; checkedAt: string | null;
};
export type ChannelLookup = { id: string; name: string; archived: boolean; isMember: boolean; extShared: boolean };
export type BuildingChannel = { buildingId: string; buildingName: string; channel: Channel | null };
export type NotificationSettings = {
  version: number; defaultPublicChannel: Channel | null; adminChannel: Channel | null; rules: Rule[]; locks: RuleLock[];
  buildingChannels: BuildingChannel[]; updatedAt: string;
};
export type TestTarget = 'DEFAULT_PUBLIC' | 'ADMIN' | 'BUILDING';
export type AccountSlack = {
  available: boolean; eligible: boolean; link: { slackUserIdSuffix: string; linkedAt: string } | null;
  pending: { expiresAt: string; remainingAttempts: number } | null; dmEnabled: boolean; mandatoryEvents: NotificationEvent[];
};

export const channelIdPattern = /^[CG][A-Z0-9]{6,}$/;
export const slackUserIdPattern = /^[UW][A-Z0-9]{6,}$/;
export const codePattern = /^\d{6}$/;

export const eventLabels: Record<NotificationEvent, string> = {
  MEMBERSHIP_SUBMITTED: '가입 신청 접수',
  MEMBERSHIP_DECIDED: '가입 승인·반려',
  RESERVATION_CREATED: '예약 생성',
  RESERVATION_CHANGED: '예약 변경',
  PARTICIPANT_ADDED: '참석자 추가',
  PARTICIPANT_REMOVED: '참석자 제외',
  RESERVATION_CANCELLED: '예약 취소',
  ADMIN_CANCELLED: '운영자 취소',
  BLOCK_IMPACT: '점검·공사 차단 영향',
  DELIVERY_FAILED: '알림 발송 실패',
};
export const fieldLabels: Record<RuleField, string> = { dm: '개인 DM', publicChannel: '공용 채널', adminChannel: '운영자 채널' };
export const lockReasonLabels: Record<LockReason, string> = {
  PRIVATE_EVENT: '개인정보 보호를 위해 공용 채널로 보내지 않습니다.',
  MANDATORY_DM: '필수 알림이라 항상 개인 DM으로 보냅니다.',
  NO_DM_TARGET: '받을 회원이 없어 개인 DM을 쓰지 않습니다.',
};
export const statusLabels: Record<SlackStatus, { label: string; tone: 'neutral' | 'success' | 'warning' | 'error'; help: string }> = {
  NOT_CONFIGURED: { label: '미설정', tone: 'neutral', help: 'Slack 연동이 설정되지 않았습니다. 서버 설정을 먼저 확인해 주세요.' },
  CONNECTED: { label: '연결됨', tone: 'success', help: 'Slack 워크스페이스와 연결되어 있습니다.' },
  TOKEN_INVALID: { label: '토큰 오류', tone: 'error', help: '앱 토큰이 올바르지 않거나 만료되었습니다. 서버 설정을 확인해 주세요.' },
  SCOPE_MISSING: { label: '권한 부족', tone: 'warning', help: '앱에 필요한 권한이 부족합니다. 아래 권한을 Slack 앱에 추가한 뒤 다시 확인해 주세요.' },
  WRONG_WORKSPACE: { label: '다른 워크스페이스', tone: 'error', help: '허용된 워크스페이스가 아닙니다. 서버 설정을 확인해 주세요.' },
  UNREACHABLE: { label: '연결 불가', tone: 'warning', help: 'Slack에 연결하지 못했습니다. 잠시 후 다시 확인해 주세요.' },
};

const isChannelId = (value: unknown) => typeof value === 'string' && channelIdPattern.test(value);
const bool = (value: unknown) => typeof value === 'boolean';

export function parseChannel(value: unknown): Channel {
  const row = record(value);
  if (!exact(row, ['id', 'name', 'extShared']) || !isChannelId(row.id) || !isText(row.name) || !bool(row.extShared)) throw new Error('Invalid channel');
  return row as Channel;
}
const channelOrNull = (value: unknown) => value === null ? null : parseChannel(value);

export function parseConnection(value: unknown): SlackConnection {
  const row = record(value);
  if (!exact(row, ['enabled', 'status', 'envLabel', 'teamName', 'missingScopes', 'disconnected', 'checkedAt'])
    || !bool(row.enabled) || !slackStatuses.includes(row.status as SlackStatus)
    || !(row.envLabel === null || row.envLabel === 'TEST' || row.envLabel === 'DEV' || row.envLabel === 'PROD')
    || !(row.teamName === null || typeof row.teamName === 'string')
    || !Array.isArray(row.missingScopes) || !row.missingScopes.every(isText) || !bool(row.disconnected)
    || !(row.checkedAt === null || isTime(row.checkedAt))) throw new Error('Invalid Slack status');
  return row as SlackConnection;
}
export function parseLookup(value: unknown): ChannelLookup {
  const row = record(value);
  if (!exact(row, ['id', 'name', 'archived', 'isMember', 'extShared']) || !isChannelId(row.id) || !isText(row.name)
    || !bool(row.archived) || !bool(row.isMember) || !bool(row.extShared)) throw new Error('Invalid channel lookup');
  return row as ChannelLookup;
}
function parseRule(value: unknown): Rule {
  const row = record(value);
  if (!exact(row, ['event', 'dm', 'publicChannel', 'adminChannel']) || !notificationEvents.includes(row.event as NotificationEvent)
    || !bool(row.dm) || !bool(row.publicChannel) || !bool(row.adminChannel)) throw new Error('Invalid rule');
  return row as Rule;
}
function parseLock(value: unknown): RuleLock {
  const row = record(value);
  if (!exact(row, ['event', 'field', 'value', 'reason']) || !notificationEvents.includes(row.event as NotificationEvent)
    || !ruleFields.includes(row.field as RuleField) || !bool(row.value)
    || !['PRIVATE_EVENT', 'MANDATORY_DM', 'NO_DM_TARGET'].includes(String(row.reason))) throw new Error('Invalid lock');
  return row as RuleLock;
}
export function parseSettings(value: unknown): NotificationSettings {
  const row = record(value);
  if (!exact(row, ['version', 'defaultPublicChannel', 'adminChannel', 'rules', 'locks', 'buildingChannels', 'updatedAt'])
    || !Number.isSafeInteger(row.version) || Number(row.version) < 1 || !isTime(row.updatedAt)
    || !Array.isArray(row.rules) || row.rules.length !== notificationEvents.length
    || !Array.isArray(row.locks) || !Array.isArray(row.buildingChannels)) throw new Error('Invalid notification settings');
  const rules = row.rules.map(parseRule);
  if (!rules.every((rule, index) => rule.event === notificationEvents[index])) throw new Error('Invalid rule order');
  const buildingChannels = row.buildingChannels.map((item): BuildingChannel => {
    const entry = record(item);
    if (!exact(entry, ['buildingId', 'buildingName', 'channel']) || !isUuid(entry.buildingId) || !isText(entry.buildingName)) throw new Error('Invalid building channel');
    return { buildingId: entry.buildingId, buildingName: entry.buildingName, channel: channelOrNull(entry.channel) };
  });
  return {
    version: row.version as number, defaultPublicChannel: channelOrNull(row.defaultPublicChannel), adminChannel: channelOrNull(row.adminChannel),
    rules, locks: row.locks.map(parseLock), buildingChannels, updatedAt: row.updatedAt as string,
  };
}
export function parseSent(value: unknown): { sentAt: string } {
  const row = record(value);
  if (!exact(row, ['sentAt']) || !isTime(row.sentAt)) throw new Error('Invalid test result');
  return row as { sentAt: string };
}
function parsePending(value: unknown) {
  if (value === null) return null;
  const row = record(value);
  if (!exact(row, ['expiresAt', 'remainingAttempts']) || !isTime(row.expiresAt)
    || !Number.isSafeInteger(row.remainingAttempts) || Number(row.remainingAttempts) < 0) throw new Error('Invalid pending link');
  return row as { expiresAt: string; remainingAttempts: number };
}
export const parsePendingStart = (value: unknown) => {
  const result = parsePending(value);
  if (!result) throw new Error('Invalid pending link');
  return result;
};
export function parseAccount(value: unknown): AccountSlack {
  const row = record(value);
  if (!exact(row, ['available', 'eligible', 'link', 'pending', 'dmEnabled', 'mandatoryEvents'])
    || !bool(row.available) || !bool(row.eligible) || !bool(row.dmEnabled)
    || !Array.isArray(row.mandatoryEvents) || !row.mandatoryEvents.every(event => notificationEvents.includes(event as NotificationEvent))) {
    throw new Error('Invalid Slack account');
  }
  let link: AccountSlack['link'] = null;
  if (row.link !== null) {
    const entry = record(row.link);
    if (!exact(entry, ['slackUserIdSuffix', 'linkedAt']) || typeof entry.slackUserIdSuffix !== 'string' || !/^[A-Z0-9]{1,8}$/.test(entry.slackUserIdSuffix)
      || !isTime(entry.linkedAt)) throw new Error('Invalid Slack link');
    link = entry as AccountSlack['link'];
  }
  return { available: row.available as boolean, eligible: row.eligible as boolean, link, pending: parsePending(row.pending), dmEnabled: row.dmEnabled as boolean, mandatoryEvents: row.mandatoryEvents as NotificationEvent[] };
}

export const failureReasons = [
  'TOKEN_INVALID', 'SCOPE_MISSING', 'UNREACHABLE', 'RATE_LIMITED', 'CHANNEL_NOT_FOUND', 'NOT_IN_CHANNEL', 'ARCHIVED', 'USER_NOT_FOUND', 'OTHER',
] as const;
export type FailureReason = typeof failureReasons[number];
export type DeliverySummary = {
  since: string; sent: number; waiting: number; failed: number; skipped: number;
  failures: { reason: FailureReason; count: number }[]; lastSentAt: string | null;
};
export const failureHelp: Record<FailureReason, { label: string; action: string }> = {
  TOKEN_INVALID: { label: '앱 토큰 오류', action: '서버의 Slack 앱 토큰이 올바른지 확인하고, 연결 상태에서 다시 확인해 주세요.' },
  SCOPE_MISSING: { label: '앱 권한 부족', action: 'Slack 앱에 필요한 권한을 추가하고 앱을 다시 설치한 뒤 연결 상태를 다시 확인해 주세요.' },
  UNREACHABLE: { label: 'Slack 연결 불가', action: 'Slack 서비스나 네트워크 상태를 확인해 주세요. 잠시 후 다시 확인해도 계속되면 운영 담당자에게 알려 주세요.' },
  RATE_LIMITED: { label: '요청 한도 초과', action: '짧은 시간에 알림이 몰려 여러 번 다시 시도했지만 보내지 못했습니다. 계속되면 알림 규칙을 줄여 주세요.' },
  CHANNEL_NOT_FOUND: { label: '채널 없음', action: '지정한 채널 ID가 맞는지 확인하고 채널을 다시 저장해 주세요.' },
  NOT_IN_CHANNEL: { label: '앱이 채널에 없음', action: 'Slack에서 해당 채널에 앱을 초대해 주세요.' },
  ARCHIVED: { label: '보관된 채널', action: '보관된 채널입니다. 다른 채널을 지정해 주세요.' },
  USER_NOT_FOUND: { label: 'Slack 사용자 없음', action: '회원의 Slack 계정이 삭제되었거나 바뀌었습니다. 회원이 Slack 연결을 해제한 뒤 다시 연결해야 합니다.' },
  OTHER: { label: '기타 오류', action: '원인을 알 수 없는 실패입니다. 연결 상태를 다시 확인하고, 계속되면 운영 담당자에게 알려 주세요.' },
};
const count = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;
export function parseDeliverySummary(value: unknown): DeliverySummary {
  const row = record(value);
  if (!exact(row, ['since', 'sent', 'waiting', 'failed', 'skipped', 'failures', 'lastSentAt']) || !isTime(row.since)
    || !count(row.sent) || !count(row.waiting) || !count(row.failed) || !count(row.skipped)
    || !(row.lastSentAt === null || isTime(row.lastSentAt)) || !Array.isArray(row.failures)) throw new Error('Invalid delivery summary');
  const failures = row.failures.map(item => {
    const entry = record(item);
    if (!exact(entry, ['reason', 'count']) || !failureReasons.includes(entry.reason as FailureReason) || !count(entry.count)) throw new Error('Invalid failure reason');
    return entry as { reason: FailureReason; count: number };
  });
  return { ...row, failures } as DeliverySummary;
}

/** Error whose extra fields (remainingAttempts, channelId, problem, reason, retryAfter) are kept for messages. */
export class SlackError extends AuthError {
  readonly details: Record<string, unknown>;
  constructor(status: number, code: string, details: Record<string, unknown>, retryAfter?: number) {
    super(status, code, retryAfter);
    this.details = details;
  }
}
export type SlackSend = { method?: string; body?: unknown; csrfToken?: string; signal?: AbortSignal };
export async function slackRequest(path: string, options: SlackSend = {}, transport: AuthTransport = fetch): Promise<unknown> {
  const { method = 'GET', body, csrfToken, signal } = options;
  const timeout = AbortSignal.timeout(15_000);
  const headers: Record<string, string> = {};
  if (method !== 'GET') headers['X-CSRF-Token'] = csrfToken ?? '';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const init: RequestInit = {
    method,
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    ...(Object.keys(headers).length ? { headers } : {}),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  const response = await transport(path, init);
  if (!response.ok) {
    const data: unknown = await response.json().catch(() => null);
    const error = isRecord(data) && isRecord(data.error) ? data.error : {};
    const code = typeof error.code === 'string' ? error.code : 'UNKNOWN';
    const nested = isRecord(error.details) ? error.details : error;
    const details = Object.fromEntries(Object.entries(nested).filter(([key]) => key !== 'code' && key !== 'message'));
    const header = response.headers.get('Retry-After');
    const fromHeader = header && /^\d{1,6}$/.test(header) ? Number(header) : undefined;
    const fromBody = typeof details.retryAfter === 'number' ? details.retryAfter : undefined;
    throw new SlackError(response.status, code, details, fromHeader ?? fromBody);
  }
  return response.json();
}

const post = (path: string, csrfToken: string, body?: unknown, method = 'POST') => slackRequest(path, { method, csrfToken, body }, fetch);
export const loadConnection = async (signal?: AbortSignal) => parseConnection(await slackRequest('/api/admin/slack/status', { signal }));
export const checkConnection = async (csrf: string) => parseConnection(await post('/api/admin/slack/check', csrf));
export const disconnectSlack = async (csrf: string) => parseConnection(await post('/api/admin/slack/disconnect', csrf));
export const reconnectSlack = async (csrf: string) => parseConnection(await post('/api/admin/slack/reconnect', csrf));
export const lookupChannel = async (channelId: string, csrf: string) => parseLookup(await post('/api/admin/slack/channels/lookup', csrf, { channelId }));
export const loadSettings = async (signal?: AbortSignal) => parseSettings(await slackRequest('/api/admin/notification-settings', { signal }));
export const saveSettings = async (body: SettingsBody, csrf: string) => parseSettings(await post('/api/admin/notification-settings', csrf, body, 'PUT'));
export const sendTest = async (target: TestTarget, buildingId: string | null, csrf: string) => parseSent(await post(
  '/api/admin/slack/test-message', csrf, target === 'BUILDING' ? { target, buildingId } : { target },
));
export const loadDeliverySummary = async (signal?: AbortSignal) => parseDeliverySummary(await slackRequest('/api/admin/slack/delivery-summary', { signal }));
export const loadAccountSlack = async (signal?: AbortSignal) => parseAccount(await slackRequest('/api/account/slack', { signal }));
export const startLink = async (slackUserId: string | null, csrf: string) => parsePendingStart(await post(
  '/api/account/slack/link/start', csrf, slackUserId ? { slackUserId } : {},
));
export const confirmLink = async (code: string, csrf: string) => parseAccount(await post('/api/account/slack/link/confirm', csrf, { code }));
export const removeLink = async (csrf: string) => parseAccount(await slackRequest('/api/account/slack/link', { method: 'DELETE', csrfToken: csrf }));
export const savePrefs = async (dmEnabled: boolean, csrf: string) => parseAccount(await post('/api/account/notification-prefs', csrf, { dmEnabled }, 'PUT'));

export type SettingsBody = {
  version: number; defaultPublicChannelId: string | null; adminChannelId: string | null; rules: Rule[];
  buildingChannels: { buildingId: string; channelId: string | null }[]; allowExternalChannelIds: string[];
};
export type SettingsDraft = {
  defaultPublicChannel: Channel | null; adminChannel: Channel | null; rules: Rule[];
  buildingChannels: Record<string, Channel | null>; confirmedExternal: string[];
};

export function toDraft(settings: NotificationSettings): SettingsDraft {
  return {
    defaultPublicChannel: settings.defaultPublicChannel, adminChannel: settings.adminChannel,
    rules: applyLocks(settings.rules, settings.locks),
    buildingChannels: Object.fromEntries(settings.buildingChannels.map(item => [item.buildingId, item.channel])),
    confirmedExternal: [],
  };
}
export const findLock = (locks: RuleLock[], event: NotificationEvent, field: RuleField) => locks.find(lock => lock.event === event && lock.field === field);
export function applyLocks(rules: Rule[], locks: RuleLock[]): Rule[] {
  return rules.map(rule => {
    const next = { ...rule };
    for (const lock of locks) if (lock.event === rule.event) next[lock.field] = lock.value;
    return next;
  });
}
export function toggleRule(rules: Rule[], locks: RuleLock[], event: NotificationEvent, field: RuleField): Rule[] {
  if (findLock(locks, event, field)) return rules;
  return rules.map(rule => rule.event === event ? { ...rule, [field]: !rule[field] } : rule);
}
const channelId = (channel: Channel | null) => channel?.id ?? null;
/** Every channel in the draft that is externally shared; each needs an explicit confirmation before saving. */
export function externalChannels(draft: SettingsDraft): Channel[] {
  const all = [draft.defaultPublicChannel, draft.adminChannel, ...Object.values(draft.buildingChannels)];
  const seen = new Map<string, Channel>();
  for (const channel of all) if (channel?.extShared) seen.set(channel.id, channel);
  return [...seen.values()];
}
/** The server may report a kept channel as externally shared after it was saved; show the warning and require confirmation again. */
export function markExternal(draft: SettingsDraft, id: string): SettingsDraft {
  const mark = (channel: Channel | null) => channel && channel.id === id ? { ...channel, extShared: true } : channel;
  return {
    ...draft,
    defaultPublicChannel: mark(draft.defaultPublicChannel),
    adminChannel: mark(draft.adminChannel),
    buildingChannels: Object.fromEntries(Object.entries(draft.buildingChannels).map(([key, channel]) => [key, mark(channel)])),
    confirmedExternal: draft.confirmedExternal.filter(value => value !== id),
  };
}
export const unconfirmedExternal = (draft: SettingsDraft) => externalChannels(draft).filter(channel => !draft.confirmedExternal.includes(channel.id));
export function buildBody(settings: NotificationSettings, draft: SettingsDraft): SettingsBody {
  return {
    version: settings.version,
    defaultPublicChannelId: channelId(draft.defaultPublicChannel),
    adminChannelId: channelId(draft.adminChannel),
    rules: draft.rules,
    buildingChannels: settings.buildingChannels
      .filter(item => channelId(item.channel) !== channelId(draft.buildingChannels[item.buildingId] ?? null))
      .map(item => ({ buildingId: item.buildingId, channelId: channelId(draft.buildingChannels[item.buildingId] ?? null) })),
    allowExternalChannelIds: externalChannels(draft).map(channel => channel.id).filter(id => draft.confirmedExternal.includes(id)),
  };
}
export function isDirty(settings: NotificationSettings, draft: SettingsDraft): boolean {
  const body = buildBody(settings, draft);
  const base = toDraft(settings);
  return body.buildingChannels.length > 0
    || channelId(base.defaultPublicChannel) !== body.defaultPublicChannelId
    || channelId(base.adminChannel) !== body.adminChannelId
    || JSON.stringify(base.rules) !== JSON.stringify(draft.rules);
}
export function channelCount(draft: SettingsDraft): number {
  return [draft.defaultPublicChannel, draft.adminChannel, ...Object.values(draft.buildingChannels)].filter(Boolean).length;
}
/** Test target is usable only when the saved settings hold the channel the server will send to. */
export function testTargetReady(settings: NotificationSettings, target: TestTarget, buildingId: string): boolean {
  if (target === 'DEFAULT_PUBLIC') return settings.defaultPublicChannel !== null;
  if (target === 'ADMIN') return settings.adminChannel !== null;
  const building = settings.buildingChannels.find(item => item.buildingId === buildingId);
  return Boolean(building) && (building!.channel !== null || settings.defaultPublicChannel !== null);
}

export function lookupProblem(result: ChannelLookup): string | null {
  if (result.archived) return '보관된 채널은 사용할 수 없습니다.';
  if (!result.isMember) return '앱이 이 채널에 들어가 있지 않습니다. Slack에서 채널에 앱을 추가한 뒤 다시 확인해 주세요.';
  return null;
}

const sendReasons: Record<string, string> = {
  NOT_IN_CHANNEL: '앱이 채널에 들어가 있지 않습니다.',
  CHANNEL_NOT_FOUND: '채널을 찾을 수 없습니다.',
  TOKEN_INVALID: '앱 토큰이 올바르지 않습니다.',
  UNREACHABLE: 'Slack에 연결하지 못했습니다.',
};
const channelProblems: Record<string, string> = { NOT_FOUND: '찾을 수 없는 채널', ARCHIVED: '보관된 채널', NOT_MEMBER: '앱이 들어가 있지 않은 채널' };
const slackMessages: Record<string, string> = {
  SLACK_DISCONNECTED: 'Slack 연동이 해제된 상태입니다. 재연결한 뒤 다시 시도해 주세요.',
  SLACK_NOT_READY: 'Slack이 연결된 상태가 아닙니다. 연결 상태를 먼저 확인해 주세요.',
  SLACK_CHANNEL_ID_INVALID: '채널 ID 형식이 올바르지 않습니다. C 또는 G로 시작하는 ID를 입력해 주세요.',
  SLACK_CHANNEL_NOT_FOUND: '채널을 찾을 수 없습니다. ID를 확인하고 앱이 채널에 들어가 있는지 확인해 주세요.',
  SLACK_CHANNEL_NOT_SET: '발송할 채널이 저장되어 있지 않습니다. 채널을 저장한 뒤 다시 시도해 주세요.',
  SLACK_CHANNEL_EXTERNAL_CONFIRM_REQUIRED: '외부 조직과 공유된 채널입니다. 경고를 확인하고 확인 체크를 선택해 주세요.',
  NOTIFICATION_SETTINGS_INVALID: '설정 내용이 올바르지 않습니다. 입력을 확인해 주세요.',
  NOTIFICATION_RULE_LOCKED: '고정된 알림 규칙은 바꿀 수 없습니다. 최신 설정을 다시 불러와 주세요.',
  NOTIFICATION_SETTINGS_VERSION_CONFLICT: '다른 운영자가 먼저 설정을 바꿨습니다. 입력한 내용은 그대로 두었습니다. 최신 설정을 다시 불러온 뒤 필요한 부분을 다시 적용해 주세요.',
  SLACK_RATE_LIMITED: '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
  SLACK_TEST_RATE_LIMITED: '테스트 발송은 1분에 1회만 할 수 있습니다.',
  MEMBER_NOT_APPROVED: '승인된 회원만 Slack 계정을 연결할 수 있습니다.',
  SLACK_ALREADY_LINKED: '이미 Slack 계정이 연결되어 있습니다.',
  SLACK_USER_NOT_FOUND: '서비스 이메일로 Slack 계정을 찾지 못했습니다. Slack 회원 ID를 직접 입력해 주세요.',
  SLACK_USER_NOT_ELIGIBLE: '이 Slack 계정은 연결할 수 없습니다. 게스트·봇·삭제된 계정이거나 다른 워크스페이스 계정입니다.',
  SLACK_USER_TAKEN: '이미 다른 회원이 연결한 Slack 계정입니다.',
  SLACK_LINK_RATE_LIMITED: '연결을 너무 자주 시도했습니다. 코드 요청·연결 해제 뒤에는 1분에 1회만 시작할 수 있습니다.',
  SLACK_LINK_NOT_PENDING: '진행 중인 연결이 없습니다. 연결을 다시 시작해 주세요.',
  SLACK_LINK_CODE_EXPIRED: '코드가 만료되었습니다. 연결을 다시 시작해 주세요.',
  SLACK_LINK_CODE_INVALID: '코드가 올바르지 않습니다.',
};
export const isVersionConflict = (error: unknown) => error instanceof AuthError && error.code === 'NOTIFICATION_SETTINGS_VERSION_CONFLICT';

function wait(error: AuthError) {
  return typeof error.retryAfter === 'number' && error.retryAfter > 0 ? ` ${error.retryAfter}초 뒤에 다시 시도해 주세요.` : '';
}
export function slackMessage(error: unknown): string {
  const common = commonMessage(error);
  if (!(error instanceof AuthError)) return 'Slack 요청 결과를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.';
  if (error.code === 'MFA_FRESH_REQUIRED' || error.code === 'MFA_REQUIRED' || error.code === 'MFA_RECOVERY_RESTRICTED' || error.code === 'CSRF_INVALID') return common ?? '';
  const details = error instanceof SlackError ? error.details : {};
  if (error.code === 'SLACK_LINK_CODE_INVALID' && typeof details.remainingAttempts === 'number') {
    return details.remainingAttempts > 0
      ? `코드가 올바르지 않습니다. 남은 시도 ${details.remainingAttempts}회입니다.`
      : '코드를 너무 많이 틀렸습니다. 연결을 다시 시작해 주세요.';
  }
  if (error.code === 'SLACK_CHANNEL_INVALID') {
    const problem = typeof details.problem === 'string' ? channelProblems[details.problem] : undefined;
    return `저장할 수 없는 채널이 있습니다${problem ? ` (${problem}${typeof details.channelId === 'string' ? `: ${details.channelId}` : ''})` : ''}. 채널을 다시 확인해 주세요.`;
  }
  if (error.code === 'SLACK_SEND_FAILED') {
    const reason = typeof details.reason === 'string' ? sendReasons[details.reason] : undefined;
    return `Slack 발송에 실패했습니다.${reason ? ` ${reason}` : ''}`;
  }
  if (slackMessages[error.code]) return slackMessages[error.code] + (error.status === 429 ? wait(error) : '');
  if (common) return common;
  if (error.status === 409) return '다른 변경과 충돌했습니다. 최신 상태를 다시 불러와 주세요.';
  if (error.status === 404) return '요청한 대상을 찾을 수 없습니다.';
  if (error.status === 502) return 'Slack 요청이 실패했습니다. 잠시 후 다시 시도해 주세요.';
  return 'Slack 요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

export type AccountMode = 'PENDING_APPROVAL' | 'UNAVAILABLE' | 'LINKED' | 'CODE' | 'IDLE';
export function accountMode(data: AccountSlack): AccountMode {
  if (!data.eligible) return 'PENDING_APPROVAL';
  if (data.link) return 'LINKED';
  if (!data.available) return 'UNAVAILABLE';
  return data.pending ? 'CODE' : 'IDLE';
}
export const normalizeCode = (value: string) => value.replace(/\D/g, '').slice(0, 6);
export const normalizeSlackUserId = (value: string) => value.trim().toUpperCase();
