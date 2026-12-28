import type { NotificationEvent } from '../slack/slack-policy.js';
import type { Route } from './notification-policy.js';

// Slack control characters in user-entered text must not become mentions or links.
export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const HEADLINE: Record<NotificationEvent, string> = {
  MEMBERSHIP_SUBMITTED: '새 가입 신청이 접수되었습니다.',
  MEMBERSHIP_DECIDED: '가입 심사 결과가 처리되었습니다.',
  RESERVATION_CREATED: '예약이 확정되었습니다.',
  RESERVATION_CHANGED: '예약이 변경되었습니다.',
  PARTICIPANT_ADDED: '예약 참석자로 추가되었습니다.',
  PARTICIPANT_REMOVED: '예약 참석자에서 제외되었습니다.',
  RESERVATION_CANCELLED: '예약이 취소되었습니다.',
  ADMIN_CANCELLED: '운영자가 예약을 취소했습니다.',
  BLOCK_IMPACT: '점검·공사로 예약이 취소되었습니다.',
  DELIVERY_FAILED: 'Slack 알림 발송에 실패한 건이 있습니다.'
};
const CHANNEL_HEADLINE: Partial<Record<NotificationEvent, string>> = {
  PARTICIPANT_ADDED: '예약 참석자가 추가되었습니다.',
  PARTICIPANT_REMOVED: '예약 참석자가 변경되었습니다.'
};

const parts = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
});
function seoul(date: Date): { day: string; time: string } {
  const map: Record<string, string> = {};
  for (const part of parts.formatToParts(date)) map[part.type] = part.value;
  return { day: `${map.year}-${map.month}-${map.day}`, time: `${map.hour}:${map.minute}` };
}
// Local wall-clock time without a zone label (D-92).
export function formatPeriod(start: Date, end: Date): string {
  const a = seoul(start), b = seoul(end);
  return a.day === b.day ? `${a.day} ${a.time}~${b.time}` : `${a.day} ${a.time} ~ ${b.day} ${b.time}`;
}

export type MessageInput = {
  event: NotificationEvent;
  route: Route;
  label: string | null;
  origin: string;
  reservation: {
    id: string; title: string | null; visibility: string; spaceType: string; cancelReason: string | null;
    startAt: Date; endAt: Date; building: string; floor: string; space: string;
  } | null;
  // Set for the single channel summary of a block.
  blockSummary: { count: number; building: string } | null;
};

export function buildMessage(input: MessageInput): string {
  const lines: string[] = [];
  const prefix = input.label ? `[space-hub ${input.label}] ` : '';
  const dm = input.route === 'DM';
  if (input.blockSummary) {
    lines.push(`${prefix}점검·공사로 예약 ${input.blockSummary.count}건이 취소되었습니다.`);
    lines.push(`장소: ${escapeSlack(input.blockSummary.building)}`);
    // Ordinary members cannot open the admin page, so the public channel gets no link.
    if (input.route !== 'PUBLIC') lines.push(`상세: ${input.origin}/admin/reservations`);
    return lines.join('\n');
  }
  lines.push(`${prefix}${(!dm && CHANNEL_HEADLINE[input.event]) || HEADLINE[input.event]}`);
  // A failure notice carries no reservation details, only the check link.
  const reservation = input.event === 'DELIVERY_FAILED' ? null : input.reservation;
  if (reservation) {
    const removed = input.event === 'PARTICIPANT_REMOVED';
    lines.push(`장소: ${escapeSlack([reservation.building, reservation.floor, reservation.space].join(' · '))}`);
    lines.push(`일시: ${formatPeriod(reservation.startAt, reservation.endAt)}`);
    // Titles go only to DMs of public meeting-room reservations; removed members get neither a title nor a link.
    if (dm && !removed && reservation.visibility === 'PUBLIC' && reservation.spaceType === 'MEETING_ROOM' && reservation.title) {
      lines.push(`제목: ${escapeSlack(reservation.title)}`);
    }
    if (dm && input.event === 'ADMIN_CANCELLED' && reservation.cancelReason) lines.push(`사유: ${escapeSlack(reservation.cancelReason)}`);
    if (!removed) lines.push(`상세: ${input.origin}/reservations/${reservation.id}`);
  } else if (input.event === 'MEMBERSHIP_SUBMITTED') {
    lines.push(`심사: ${input.origin}/admin/membership-applications`);
  } else if (input.event === 'DELIVERY_FAILED') {
    lines.push(`확인: ${input.origin}/admin/slack`);
  }
  return lines.join('\n');
}
