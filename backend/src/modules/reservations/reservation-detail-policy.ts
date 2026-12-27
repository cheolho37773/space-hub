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

type ParticipantRow = { id?: string; memberId?: string | null; kind: string; displayName: string | null; affiliation: string | null; member: { name: string; status: string } | null };

export type FullParticipant = { kind: 'MEMBER'; name: string; memberId?: string } | { kind: 'GUEST'; name: string; affiliation: string | null };

// Rows arrive in id order; MEMBER rows precede GUEST rows (stable partition).
export function fullParticipants(rows: ParticipantRow[], withMemberIds = false): FullParticipant[] {
  const members = rows.filter(row => row.kind === 'MEMBER' && row.member)
    .map(row => ({ kind: 'MEMBER' as const, ...reservationDisplayName(row.member!), ...(withMemberIds && row.memberId ? { memberId: row.memberId } : {}) }));
  const text = (value: string | null) => value ?? '';
  const order = (left: string, right: string) => left < right ? -1 : left > right ? 1 : 0;
  // GUEST order: displayName, affiliation (null first), then row id.
  const guests = rows.filter(row => row.kind === 'GUEST')
    .sort((a, b) => order(text(a.displayName), text(b.displayName))
      || (a.affiliation === null ? 0 : 1) - (b.affiliation === null ? 0 : 1)
      || order(text(a.affiliation), text(b.affiliation))
      || order(a.id ?? '', b.id ?? ''))
    .map(row => ({ kind: 'GUEST' as const, name: row.displayName ?? '', affiliation: row.affiliation }));
  return [...members, ...guests];
}
