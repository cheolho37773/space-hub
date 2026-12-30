import { UNUSABLE_PASSWORD_HASH } from '../auth/auth.service.js';
import { SAMPLE_ADMIN_EMAIL } from './demo-policy.js';
import { SAMPLE_PHOTO_IDS, SAMPLE_PHOTO_SIZE } from './demo-photos.js';

// The synthetic starting state of the demo. Fixed ids keep links valid across resets; dates follow the reset time in Seoul.
export type SampleRow = Record<string, string | number | boolean | null | Date | string[]>;
export type SampleStep = { table: string; rows: SampleRow[] } | { update: string; values: unknown[] };

const DAY = 86_400_000, SEOUL = 9 * 3_600_000;
const id = (group: number, index: number) => `${group}0000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
const AMENITY = { monitor: id(1, 1), projector: id(1, 2), board: id(1, 3), video: id(1, 4) };
const ADMIN = id(2, 1);
const MEMBERS = ['김하나', '이두리', '박세찬', '최네온', '정다온', '강여름', '조가을', '윤새봄', '장바다', '임한결'];
const DEPARTMENTS = ['기획팀', '디자인팀', '개발팀', '인사팀', '영업팀'];
const APPLICANTS = ['서누리', '문초롱'];
const member = (index: number) => id(2, 1 + index);

const BUILDINGS = [
  { name: '한빛 본관', address: '서울시 샘플구 예시로 10', guide: '정문 안내대에서 출입증을 받으세요.', floors: ['1층', '2층', '3층'] },
  { name: '누리 별관', address: '서울시 샘플구 예시로 12', guide: '본관 2층 연결 통로로 이동할 수 있습니다.', floors: ['1층', '2층'] }
];
type SpaceSample = { floor: number; name: string; type: 'MEETING_ROOM' | 'CONSULTATION_ROOM'; capacity: number; amenities: string[]; guide?: string; photos?: number[] };
const SPACES: SpaceSample[] = [
  { floor: 1, name: '가온 회의실', type: 'MEETING_ROOM', capacity: 8, amenities: [AMENITY.monitor, AMENITY.board], guide: '화이트보드 펜은 서랍에 있습니다.', photos: [0, 4] },
  { floor: 1, name: '상담실 1', type: 'CONSULTATION_ROOM', capacity: 3, amenities: [], photos: [2] },
  { floor: 2, name: '나래 회의실', type: 'MEETING_ROOM', capacity: 6, amenities: [AMENITY.monitor, AMENITY.video], photos: [1] },
  { floor: 2, name: '다솜 회의실', type: 'MEETING_ROOM', capacity: 4, amenities: [AMENITY.monitor] },
  { floor: 2, name: '상담실 2', type: 'CONSULTATION_ROOM', capacity: 4, amenities: [] },
  { floor: 3, name: '대회의실', type: 'MEETING_ROOM', capacity: 20, amenities: [AMENITY.projector, AMENITY.board, AMENITY.video], guide: '20명 이상이면 접이식 의자를 추가하세요.', photos: [3] },
  { floor: 3, name: '라온 회의실', type: 'MEETING_ROOM', capacity: 10, amenities: [AMENITY.projector] },
  { floor: 4, name: '마루 회의실', type: 'MEETING_ROOM', capacity: 6, amenities: [AMENITY.monitor] },
  { floor: 4, name: '상담실 3', type: 'CONSULTATION_ROOM', capacity: 2, amenities: [] },
  { floor: 5, name: '바람 회의실', type: 'MEETING_ROOM', capacity: 12, amenities: [AMENITY.projector, AMENITY.board] },
  { floor: 5, name: '새솔 회의실', type: 'MEETING_ROOM', capacity: 5, amenities: [AMENITY.monitor] },
  { floor: 5, name: '구 자료실', type: 'MEETING_ROOM', capacity: 6, amenities: [], guide: '정비가 끝나면 다시 엽니다.' }
];
const INACTIVE_SPACE = 12;
const CLOSED_IN_DAYS = 10;
const TITLES = ['주간 업무 회의', '신규 화면 검토', '분기 계획 정리', '고객 의견 공유', '채용 면접', '교육 자료 준비', '예산 검토', '프로젝트 시작 회의'];

// [day, space, member, start hour, half-hour slots, cancelled]. Never on the closed day of the first building.
const RESERVATIONS: [number, number, number, number, number, boolean?][] = [
  [-5, 1, 1, 10, 2], [-4, 6, 2, 14, 4], [-3, 3, 3, 9, 2], [-2, 8, 4, 11, 3], [-1, 1, 5, 15, 2], [-1, 10, 6, 10, 4],
  [0, 1, 1, 9, 2], [0, 1, 2, 11, 2], [0, 1, 3, 14, 3], [0, 2, 4, 10, 1], [0, 3, 5, 13, 2], [0, 6, 6, 16, 4], [0, 8, 7, 9, 3], [0, 10, 8, 15, 2],
  [1, 1, 9, 10, 2], [1, 3, 10, 14, 2], [1, 6, 1, 9, 4], [1, 9, 2, 13, 1], [1, 11, 3, 16, 2],
  [2, 2, 4, 11, 2], [2, 4, 5, 9, 2], [2, 7, 6, 15, 4], [3, 1, 7, 13, 2], [3, 10, 8, 10, 3], [4, 6, 9, 14, 4], [5, 3, 10, 11, 2],
  [6, 8, 1, 9, 2], [7, 1, 2, 10, 4], [8, 5, 3, 15, 1], [12, 6, 4, 10, 4], [14, 1, 5, 14, 2],
  [2, 1, 6, 16, 2, true], [3, 6, 7, 9, 2, true]
];

export function buildDemoSample(now: Date, photoSizes: readonly number[]): SampleStep[] {
  const midnight = Math.floor((now.getTime() + SEOUL) / DAY) * DAY - SEOUL;
  const at = (day: number, hour: number) => new Date(midnight + day * DAY + hour * 3_600_000);
  const opened = at(-60, 9);
  const stamps = { createdAt: opened, updatedAt: opened };
  const steps: SampleStep[] = [];
  const add = (table: string, rows: SampleRow[]) => { steps.push({ table, rows }); };

  const people = [
    { id: ADMIN, email: SAMPLE_ADMIN_EMAIL, name: '샘플 운영자', department: '총무팀', status: 'ACTIVE', role: 'SUPER_ADMIN' },
    ...MEMBERS.map((name, index) => ({ id: member(index + 1), email: `member${index + 1}@sample.example.invalid`, name, department: DEPARTMENTS[index % DEPARTMENTS.length]!, status: 'ACTIVE', role: 'MEMBER' })),
    ...APPLICANTS.map((name, index) => ({ id: id(2, 50 + index), email: `applicant${index + 1}@sample.example.invalid`, name, department: DEPARTMENTS[index]!, status: 'PENDING', role: 'MEMBER' }))
  ];
  add('users', people.map(person => ({ ...person, ...stamps })));
  add('password_credentials', people.map(person => ({ userId: person.id, passwordHash: UNUSABLE_PASSWORD_HASH, changedAt: opened })));
  const applicants = people.slice(1).map((person, index) => {
    const pending = person.status === 'PENDING';
    return { person, pending, reviewId: id(3, index + 1), submittedAt: pending ? new Date(now.getTime() - (index - 8) * 3_600_000) : at(-59, 10) };
  });
  add('membership_reviews', applicants.map(({ person, pending, reviewId, submittedAt }) => ({
    id: reviewId, userId: person.id, round: 1, version: pending ? 1 : 2, status: pending ? 'PENDING' : 'APPROVED', snapshotName: person.name,
    snapshotDepartment: person.department, source: 'DIRECT_SIGNUP', submittedAt, sortAt: submittedAt,
    reviewerId: pending ? null : ADMIN, reviewedAt: pending ? null : at(-58, 10)
  })));
  add('membership_review_events', applicants.flatMap(({ person, pending, reviewId, submittedAt }, index) => [
    { id: id(3, 100 + index), userId: person.id, reviewId, round: 1, kind: 'SUBMITTED', previousStatus: null, nextStatus: 'PENDING', actorId: null, requestId: id(3, 300 + index), createdAt: submittedAt },
    ...(pending ? [] : [{ id: id(3, 200 + index), userId: person.id, reviewId, round: 1, kind: 'APPROVED', previousStatus: 'PENDING', nextStatus: 'ACTIVE', actorId: ADMIN, requestId: id(3, 400 + index), createdAt: at(-58, 10) }])
  ]));

  const floors = BUILDINGS.flatMap((building, index) => building.floors.map((name, order) => ({ name, building: index + 1, order: order + 1 })));
  add('buildings', BUILDINGS.map((building, index) => ({ id: id(4, index + 1), name: building.name, nameKey: building.name, address: building.address, locationGuide: building.guide, ...stamps })));
  add('floors', floors.map((floor, index) => ({ id: id(4, 11 + index), buildingId: id(4, floor.building), name: floor.name, nameKey: floor.name, sortOrder: floor.order, ...stamps })));
  const spaceId = (index: number) => id(4, 100 + index);
  const photoRows = SPACES.flatMap((space, index) => (space.photos ?? []).map((photo, position) => ({ photo, position, space: index + 1 })));
  const photoId = (photo: number) => id(6, photo + 1);
  add('spaces', SPACES.map((space, index) => ({
    id: spaceId(index + 1), floorId: id(4, 10 + space.floor), name: space.name, nameKey: space.name, type: space.type, capacity: space.capacity, guide: space.guide ?? null,
    amenitySet: [...space.amenities].sort().join(','), photoSet: (space.photos ?? []).map(photoId).join(','), ...stamps
  })));
  add('space_amenities', SPACES.flatMap((space, index) => space.amenities.map(amenityId => ({ spaceId: spaceId(index + 1), amenityId }))));
  add('photo_storage_objects', photoRows.map(({ photo }) => ({ id: SAMPLE_PHOTO_IDS[photo]!, keyId: 'demo-sample', leaseUntil: new Date(now.getTime() + 240_000) })));
  add('space_photos', photoRows.map(({ photo, position, space }) => ({
    id: photoId(photo), spaceId: spaceId(space), storageObjectId: SAMPLE_PHOTO_IDS[photo]!, position, ...SAMPLE_PHOTO_SIZE, byteSize: photoSizes[photo]!, createdAt: opened
  })));
  // The journal must hold a checksum and size in this shape; the demo never reads an encrypted object.
  steps.push({ update: `UPDATE app.photo_storage_objects SET state='ATTACHED',"cipherSha256"=repeat('0',64),"cipherByteSize"=29`, values: [] });
  steps.push({ update: `UPDATE app.spaces SET status='INACTIVE' WHERE id=$1`, values: [spaceId(INACTIVE_SPACE)] });

  const event = (index: number, fields: string[]) => ({ id: id(7, index), actorUserId: ADMIN, action: 'CREATED', nextVersion: 1, changedFields: fields, createdAt: opened });
  add('building_events', BUILDINGS.map((_, index) => ({ ...event(index + 1, ['name', 'address', 'locationGuide', 'status']), buildingId: id(4, index + 1) })));
  add('floor_events', floors.map((_, index) => ({ ...event(20 + index, ['name', 'sortOrder']), floorId: id(4, 11 + index) })));
  add('space_events', SPACES.map((_, index) => ({ ...event(40 + index, ['name', 'type', 'capacity', 'guide', 'amenities', 'status']), spaceId: spaceId(index + 1) })));

  add('operating_policies', BUILDINGS.map((_, index) => ({ id: id(8, index + 1), buildingId: id(4, index + 1), mode: 'WEEKLY', ...stamps })));
  add('operating_windows', BUILDINGS.flatMap((_, index) => Array.from({ length: 7 }, (_, weekday) => ({ policyId: id(8, index + 1), weekday, startMinute: 480, endMinute: 1320 }))));
  add('operating_closures', [{ policyId: id(8, 1), date: new Date(midnight + CLOSED_IN_DAYS * DAY + SEOUL).toISOString().slice(0, 10), createdAt: opened }]);

  const reservations = RESERVATIONS.map(([day, space, organizer, hour, slots, cancelled], index) => {
    const startAt = at(day, hour), createdAt = new Date(Math.min(startAt.getTime() - 2 * DAY, now.getTime() - DAY));
    const priv = SPACES[space - 1]!.type === 'CONSULTATION_ROOM';
    return { id: id(9, index + 1), spaceId: spaceId(space), organizer, startAt, endAt: new Date(startAt.getTime() + slots * 1_800_000), createdAt, cancelled: Boolean(cancelled), priv, title: priv ? '개인 상담' : TITLES[index % TITLES.length]! };
  });
  add('reservations', reservations.map(row => ({
    id: row.id, spaceId: row.spaceId, organizerId: member(row.organizer), startAt: row.startAt, endAt: row.endAt, title: row.title,
    visibility: row.priv ? 'PRIVATE' : 'PUBLIC', status: row.cancelled ? 'CANCELLED' : 'CONFIRMED', version: row.cancelled ? 2 : 1, createdAt: row.createdAt, updatedAt: row.createdAt,
    cancelledAt: row.cancelled ? row.createdAt : null, cancelledById: row.cancelled ? member(row.organizer) : null,
    cancelReason: null, cancelSource: row.cancelled ? 'SELF' : null
  })));
  add('reservation_participants', reservations.flatMap((row, index) => row.priv ? [] : [
    { id: id(9, 200 + index), reservationId: row.id, kind: 'MEMBER', memberId: member(row.organizer % MEMBERS.length + 1), displayName: null, affiliation: null },
    ...(index % 5 === 0 ? [{ id: id(9, 300 + index), reservationId: row.id, kind: 'GUEST', memberId: null, displayName: '방문 손님', affiliation: '샘플 협력사' }] : [])
  ]));
  add('reservation_changes', reservations.flatMap((row, index) => [
    { id: id(9, 400 + index), reservationId: row.id, actorId: member(row.organizer), action: 'CREATED', version: 1, createdAt: row.createdAt },
    ...(row.cancelled ? [{ id: id(9, 500 + index), reservationId: row.id, actorId: member(row.organizer), action: 'CANCELLED', version: 2, createdAt: row.createdAt }] : [])
  ]));
  add('space_blocks', [{ id: id(9, 900), spaceId: spaceId(7), createdById: ADMIN, startAt: at(4, 9), endAt: at(4, 18), reason: '프로젝터 점검', groupId: id(9, 901), createdAt: at(-1, 9), updatedAt: at(-1, 9) }]);
  return steps;
}
