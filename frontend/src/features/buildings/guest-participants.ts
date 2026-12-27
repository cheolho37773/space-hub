export type GuestParticipant = { name: string; affiliation: string | null };
export const guestLimit = 50;
export const guestFieldLimit = 50;
export const guestNotice = '명단 확인에 필요한 최소 정보만 입력하세요. 계정·초대·알림은 만들어지지 않습니다.';
export const duplicateNameNotice = '같은 이름이 이미 명단에 있습니다. 그래도 추가할까요?';
const control = /[\u0000-\u001f\u007f-\u009f]/;
const length = (value: string) => [...value].length;

export function normalizeGuest(name: string, affiliation: string): { guest: GuestParticipant } | { error: string } {
  const trimmed = name.trim();
  const group = affiliation.trim();
  if (!trimmed) return { error: '이름을 입력해 주세요.' };
  if (length(trimmed) > guestFieldLimit) return { error: '이름은 50자 이하로 입력해 주세요.' };
  if (length(group) > guestFieldLimit) return { error: '소속은 50자 이하로 입력해 주세요.' };
  if (control.test(trimmed) || control.test(group)) return { error: '이름과 소속에 줄바꿈·제어 문자는 쓸 수 없습니다.' };
  return { guest: { name: trimmed, affiliation: group || null } };
}

export function hasSameName(name: string, names: string[]): boolean {
  const target = name.trim();
  return names.some(item => item.trim() === target);
}

export function guestsForRequest(guests: GuestParticipant[]): GuestParticipant[] {
  return guests
    .map(guest => ({ name: guest.name.trim(), affiliation: guest.affiliation?.trim() || null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'en') || (a.affiliation ?? '').localeCompare(b.affiliation ?? '', 'en'));
}

export function guestLabel(guest: GuestParticipant): string {
  return guest.affiliation ? `${guest.name} (${guest.affiliation})` : guest.name;
}
