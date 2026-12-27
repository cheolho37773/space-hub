export type DetailAccess = 'FULL' | 'SUMMARY' | 'NONE';

export function reservationAccess(actorId: string, row: {
  organizerId: string;
  visibility: string;
  spaceType: string;
  participants: { memberId: string | null; kind: string }[];
}): DetailAccess {
  if (row.organizerId === actorId || row.participants.some(member => member.kind === 'MEMBER' && member.memberId === actorId)) return 'FULL';
  return row.visibility === 'PUBLIC' && row.spaceType === 'MEETING_ROOM' ? 'SUMMARY' : 'NONE';
}

export function reservationDisplayName(member: { name: string; status: string }): { name: string } {
  return { name: member.status === 'ACTIVE' && member.name.trim() ? member.name : '표시할 수 없는 회원' };
}

type ParticipantRow = { kind: string; displayName: string | null; affiliation: string | null; member: { name: string; status: string } | null };

export type FullParticipant = { kind: 'MEMBER'; name: string } | { kind: 'GUEST'; name: string; affiliation: string | null };

// Rows arrive in id order; MEMBER rows precede GUEST rows (stable partition).
export function fullParticipants(rows: ParticipantRow[]): FullParticipant[] {
  const members = rows.filter(row => row.kind === 'MEMBER' && row.member)
    .map(row => ({ kind: 'MEMBER' as const, ...reservationDisplayName(row.member!) }));
  const guests = rows.filter(row => row.kind === 'GUEST')
    .map(row => ({ kind: 'GUEST' as const, name: row.displayName ?? '', affiliation: row.affiliation }));
  return [...members, ...guests];
}
