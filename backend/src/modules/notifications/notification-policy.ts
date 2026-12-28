import { MANDATORY_EVENTS, type NotificationEvent } from '../slack/slack-policy.js';
import type { SlackFailure } from '../slack/slack-client.js';

export type Route = 'DM' | 'PUBLIC' | 'ADMIN';
export type OutboxKind = 'RESERVATION_CREATED' | 'RESERVATION_UPDATED' | 'RESERVATION_CANCELLED' | 'MEMBERSHIP_SUBMITTED' | 'MEMBERSHIP_DECIDED';
export type RuleSet = { dm: boolean; publicChannel: boolean; adminChannel: boolean };
export type PlannedDelivery = { event: NotificationEvent; route: Route; recipientUserId: string | null; channelId: string | null; dedupeKey: string };

export const STALE_HOURS = 24;
export const LEASE_SECONDS = 60;
export const MAX_ATTEMPTS = 5;
export const RETRY_DELAY_SECONDS = [30, 120, 600, 1800] as const;
export const FAILURE_WINDOW_SECONDS = 600;

export type PlanInput = {
  eventId: string;
  kind: OutboxKind;
  notifyChanged: boolean;
  addedMemberIds: string[];
  removedMemberIds: string[];
  batchId: string | null;
  cancelSource: string | null;
  organizerId: string | null;
  memberIds: string[];
  reviewUserId: string | null;
  rules: Partial<Record<NotificationEvent, RuleSet>>;
  publicChannelId: string | null;
  adminChannelId: string | null;
};

export function cancelEvent(source: string | null): NotificationEvent {
  return source === 'ADMIN' ? 'ADMIN_CANCELLED' : source === 'BLOCK' ? 'BLOCK_IMPACT' : 'RESERVATION_CANCELLED';
}

// Expands one stored event into delivery rows. Duplicates collapse through the dedupe keys.
export function planDeliveries(input: PlanInput): PlannedDelivery[] {
  const out: PlannedDelivery[] = [];
  const seen = new Set<string>();
  const push = (row: PlannedDelivery) => {
    if (seen.has(row.dedupeKey)) return;
    seen.add(row.dedupeKey);
    out.push(row);
  };
  const dm = (event: NotificationEvent, users: Iterable<string>) => {
    const rule = input.rules[event];
    if (!(MANDATORY_EVENTS.includes(event) || rule?.dm)) return;
    for (const userId of new Set(users)) {
      push({ event, route: 'DM', recipientUserId: userId, channelId: null, dedupeKey: `${input.eventId}:${event}:DM:${userId}` });
    }
  };
  const channels = (event: NotificationEvent) => {
    const rule = input.rules[event];
    if (!rule) return;
    const used = new Set<string>();
    const scope = event === 'BLOCK_IMPACT' && input.batchId ? `batch:${input.batchId}` : input.eventId;
    const add = (route: 'PUBLIC' | 'ADMIN', enabled: boolean, channelId: string | null) => {
      // One message per channel even when the public and admin channels are the same.
      if (!enabled || !channelId || used.has(channelId)) return;
      used.add(channelId);
      push({ event, route, recipientUserId: null, channelId, dedupeKey: `${scope}:${event}:${route}:${channelId}` });
    };
    add('PUBLIC', rule.publicChannel, input.publicChannelId);
    add('ADMIN', rule.adminChannel, input.adminChannelId);
  };
  const reservationAudience = () => [...(input.organizerId ? [input.organizerId] : []), ...input.memberIds];

  switch (input.kind) {
    case 'MEMBERSHIP_SUBMITTED':
      channels('MEMBERSHIP_SUBMITTED');
      break;
    case 'MEMBERSHIP_DECIDED':
      if (input.reviewUserId) dm('MEMBERSHIP_DECIDED', [input.reviewUserId]);
      channels('MEMBERSHIP_DECIDED');
      break;
    case 'RESERVATION_CREATED':
      dm('RESERVATION_CREATED', reservationAudience());
      channels('RESERVATION_CREATED');
      break;
    case 'RESERVATION_UPDATED': {
      if (input.notifyChanged) {
        const added = new Set(input.addedMemberIds);
        dm('RESERVATION_CHANGED', reservationAudience().filter(id => !added.has(id)));
        channels('RESERVATION_CHANGED');
      }
      if (input.addedMemberIds.length) {
        dm('PARTICIPANT_ADDED', input.addedMemberIds);
        channels('PARTICIPANT_ADDED');
      }
      if (input.removedMemberIds.length) {
        dm('PARTICIPANT_REMOVED', input.removedMemberIds);
        channels('PARTICIPANT_REMOVED');
      }
      break;
    }
    case 'RESERVATION_CANCELLED': {
      const event = cancelEvent(input.cancelSource);
      dm(event, reservationAudience());
      channels(event);
      break;
    }
  }
  return out;
}

// Roster as of an event: undo the later events' additions and removals, newest first.
export function rosterAtEvent(current: string[], later: { version: number; addedMemberIds: string[]; removedMemberIds: string[] }[]): string[] {
  const roster = new Set(current.map(id => id.toLowerCase()));
  for (const event of [...later].sort((a, b) => b.version - a.version)) {
    for (const id of event.addedMemberIds) roster.delete(id.toLowerCase());
    for (const id of event.removedMemberIds) roster.add(id.toLowerCase());
  }
  return [...roster];
}

export type WorkspaceGate = { action: 'SEND' } | { action: 'SKIP'; reason: string } | { action: 'FAIL'; reason: SlackFailure };
export function workspaceGate(enabled: boolean, disconnected: boolean, status: string): WorkspaceGate {
  if (!enabled) return { action: 'SKIP', reason: 'SLACK_DISABLED' };
  if (disconnected) return { action: 'SKIP', reason: 'SLACK_DISCONNECTED' };
  if (status === 'CONNECTED' || status === 'UNREACHABLE') return { action: 'SEND' };
  if (status === 'TOKEN_INVALID') return { action: 'FAIL', reason: 'TOKEN_INVALID' };
  if (status === 'SCOPE_MISSING') return { action: 'FAIL', reason: 'SCOPE_MISSING' };
  return { action: 'SKIP', reason: 'SLACK_NOT_READY' };
}

export type SkipInput = {
  event: NotificationEvent;
  route: Route;
  stale: boolean;
  rule: RuleSet | undefined;
  // Channel currently configured for the route; a delivery planned for another channel is not redirected.
  currentChannelId: string | null;
  plannedChannelId: string | null;
  recipient: { active: boolean; linked: boolean; sameWorkspace: boolean; dmEnabled: boolean } | null;
  reservation: { status: string; endsAtMs: number } | null;
  nowMs: number;
  recipientIsParticipant: boolean;
  superseded: boolean;
};
const ANNOUNCE_WHILE_OPEN: NotificationEvent[] = ['RESERVATION_CREATED', 'RESERVATION_CHANGED', 'PARTICIPANT_ADDED'];

// Checked right before sending; returns a fixed reason code or null when the message may be sent.
export function skipReason(input: SkipInput): string | null {
  if (input.stale) return 'STALE_EVENT';
  const mandatory = MANDATORY_EVENTS.includes(input.event);
  const enabled = input.route === 'DM' ? mandatory || input.rule?.dm === true
    : input.route === 'PUBLIC' ? input.rule?.publicChannel === true : input.rule?.adminChannel === true;
  if (!enabled) return 'RULE_OFF';
  if (input.route !== 'DM' && (!input.currentChannelId || input.currentChannelId !== input.plannedChannelId)) return 'CHANNEL_CHANGED';
  if (input.route === 'DM') {
    const user = input.recipient;
    if (!user || !user.active) return 'MEMBER_INACTIVE';
    if (!user.linked) return 'NOT_LINKED';
    if (!user.sameWorkspace) return 'NOT_LINKED';
    if (!mandatory && !user.dmEnabled) return 'DM_OFF';
  }
  if (ANNOUNCE_WHILE_OPEN.includes(input.event)) {
    if (!input.reservation || input.reservation.status !== 'CONFIRMED' || input.reservation.endsAtMs <= input.nowMs) return 'RESERVATION_CLOSED';
    if (input.route === 'DM' && !input.recipientIsParticipant) return 'NOT_PARTICIPANT';
  }
  if (input.event === 'RESERVATION_CHANGED' && input.superseded) return 'SUPERSEDED';
  return null;
}

export type RetryOutcome = { state: 'RETRY_WAIT'; delaySeconds: number; reason: SlackFailure } | { state: 'FAILED'; reason: SlackFailure };
// `attempts` already includes the attempt that just failed.
export function retryOutcome(failure: SlackFailure, attempts: number, retryAfter: number | undefined, random: () => number = Math.random): RetryOutcome {
  if (failure === 'UNREACHABLE') {
    if (attempts >= MAX_ATTEMPTS) return { state: 'FAILED', reason: failure };
    const base = RETRY_DELAY_SECONDS[Math.min(attempts, RETRY_DELAY_SECONDS.length) - 1];
    return { state: 'RETRY_WAIT', delaySeconds: Math.round(base * (0.8 + 0.4 * random()) * 1000) / 1000, reason: failure };
  }
  if (failure === 'RATE_LIMITED') {
    if (attempts >= MAX_ATTEMPTS) return { state: 'FAILED', reason: failure };
    return { state: 'RETRY_WAIT', delaySeconds: Math.max(1, retryAfter ?? 30), reason: failure };
  }
  return { state: 'FAILED', reason: failure };
}

// A failed failure notice must not create another notice.
export const raisesFailureNotice = (event: NotificationEvent): boolean => event !== 'DELIVERY_FAILED';
