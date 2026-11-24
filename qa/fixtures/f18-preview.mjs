import { f16Preview } from './f16-preview.mjs';

export function f18Preview() {
  const base = f16Preview();
  const now = new Date().toISOString();
  const reason = base.remember('<img src=x onerror=void(0)>\n\t합성 운영 사유');
  const guide = '<img src=x onerror=void(0)>\n' + '합성 위치 안내는 평문이며 실주소가 아닙니다. '.repeat(28);
  const buildings = [
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1', name: ('합성 공간 안내 건물 ' + '긴 이름 확인 '.repeat(7)).trim(),
      address: '합성 주소 · 실제 장소 아님', locationGuide: guide, timeZone: 'Asia/Seoul', status: 'ACTIVE', version: 3, createdAt: now, updatedAt: now },
    { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', name: '합성 운영 중지 건물', address: null,
      locationGuide: null, timeZone: 'Asia/Seoul', status: 'INACTIVE', version: 2, createdAt: now, updatedAt: now }
  ];
  const events = [
    { id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1', action: 'REACTIVATED', previousVersion: 2, nextVersion: 3,
      changedFields: ['status'], reason, actor: { id: base.states.admin.user.id, name: '합성 운영자' }, createdAt: now },
    { id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2', action: 'DEACTIVATED', previousVersion: 1, nextVersion: 2,
      changedFields: ['status'], reason, actor: { id: base.states.admin.user.id, name: '합성 운영자' }, createdAt: now }
  ];
  const publicBuilding = row => Object.fromEntries(['id', 'name', 'address', 'locationGuide', 'timeZone'].map(key => [key, row[key]]));
  return { ...base, buildings, events, reason, publicBuilding };
}
