export type DetailAccess = 'FULL' | 'SUMMARY' | 'NONE';

export function reservationAccess(actorId: string, row: {
  organizerId: string;
  visibility: string;
  spaceType: string;
  participants: { memberId: string; kind: string }[];
}): DetailAccess {
  if (row.organizerId === actorId || row.participants.some(member => member.kind === 'MEMBER' && member.memberId === actorId)) return 'FULL';
  return row.visibility === 'PUBLIC' && row.spaceType === 'MEETING_ROOM' ? 'SUMMARY' : 'NONE';
}

export function reservationDisplayName(member: { name: string; status: string }): { name: string } {
  return { name: member.status === 'ACTIVE' && member.name.trim() ? member.name : '표시할 수 없는 회원' };
}
