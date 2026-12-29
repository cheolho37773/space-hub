import { f19Preview } from './f19-preview.mjs';

export function f20Preview() {
  const base = f19Preview();
  const amenities = [
    ['MONITOR', '모니터'], ['PROJECTOR', '프로젝터'], ['WHITEBOARD', '화이트보드'], ['VIDEO_CONFERENCE', '화상회의']
  ].map(([code, name], index) => ({ id: `eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee${index + 1}`, code, name, sortOrder: index }));
  const shortAmenity = row => ({ id: row.id, code: row.code, name: row.name });
  const spaces = [0, 1].map(index => ({
    id: `ffffffff-ffff-4fff-8fff-fffffffffff${index + 1}`, buildingId: base.buildings[0].id, floorId: base.floors[0].id,
    name: index ? '합성 상담실' : ('합성 긴 회의실 '.repeat(9)).trim(), type: index ? 'CONSULTATION_ROOM' : 'MEETING_ROOM',
    capacity: index ? 4 : 1000, guide: '<img src=x onerror=void(0)>\n합성 이용 안내 · 개인정보 아님',
    amenities: amenities.map(shortAmenity), status: index ? 'INACTIVE' : 'ACTIVE', version: index + 1,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  }));
  const publicSpace = row => Object.fromEntries(['id', 'buildingId', 'floorId', 'name', 'type', 'capacity', 'guide', 'amenities'].map(key => [key, row[key]]));
  return { ...base, amenities, spaces, publicSpace, shortAmenity };
}
