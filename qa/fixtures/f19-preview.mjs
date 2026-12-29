import { f18Preview } from './f18-preview.mjs';

export function f19Preview() {
  const base = f18Preview();
  const now = new Date().toISOString();
  base.buildings.push({ ...base.buildings[0], id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', name: '다른 합성 건물', version: 1 });
  const names = ['B1 <img src=x onerror=void(0)>', '합성 긴 층 이름 '.repeat(9).trim(), '별관'];
  const floors = names.map((name, index) => ({
    id: `dddddddd-dddd-4ddd-8ddd-ddddddddddd${index + 1}`,
    buildingId: base.buildings[0].id, name, sortOrder: index * 10, version: index + 1, createdAt: now, updatedAt: now
  }));
  const publicFloor = row => Object.fromEntries(['id', 'buildingId', 'name', 'sortOrder'].map(key => [key, row[key]]));
  return { ...base, floors, publicFloor };
}
