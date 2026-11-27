import { f20Preview } from './f20-preview.mjs';

export function ui03Preview() {
  const base = f20Preview();
  base.floors.forEach((row, index) => { row.status = index === 1 ? 'INACTIVE' : 'ACTIVE'; });
  base.spaces.push({ ...structuredClone(base.spaces[0]), id: 'ffffffff-ffff-4fff-8fff-fffffffffff4',
    floorId: base.floors[2].id, name: '페이지 밖 층 합성 공간', capacity: 6 });
  return base;
}
