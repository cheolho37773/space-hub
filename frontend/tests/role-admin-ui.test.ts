import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import { MembersController } from '../src/features/member-admin/members.ts';
import type { MemberDetail, RoleEvent } from '../src/features/member-admin/members.ts';

const member: MemberDetail = {
  id: '55555555-5555-4555-8555-555555555555',
  name: '합성 권한 대상',
  email: 'synthetic-role@example.invalid',
  department: null,
  status: 'ACTIVE',
  role: 'MEMBER',
  createdAt: '2026-11-19T00:00:00Z',
  statusVersion: 4,
  allowedActions: ['SUSPEND'],
  restrictionCode: null,
  suspensionOrigin: 'NOT_SUSPENDED',
  allowedRoleChanges: ['SUPER_ADMIN'],
  roleRestrictionCode: null,
};

test('role controls explain scope/MFA, keep reason labels distinct, require fresh and explicitly show truthful history', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const session = new SessionController();
  const controller = new MembersController(session);
  try {
    const ui = await vite.ssrLoadModule('/src/features/member-admin/RoleAdministration.tsx') as typeof import('../src/features/member-admin/RoleAdministration.tsx');
    const render = (target = member, fresh = true) => renderToStaticMarkup(createElement(ui.RoleAdministration, {
      member: target, busy: false, fresh, controller,
    }));
    const renderHistory = (history: { items: RoleEvent[]; nextCursor: string | null } | null) => {
      return renderToStaticMarkup(createElement(ui.RoleHistoryPanel, { history, busy: false, controller }));
    };
    const markup = render();
    assert.match(markup, /전체 운영자는 회사 전체를 관리합니다/);
    assert.match(markup, /예외 열람 권한은 포함되지 않습니다/);
    assert.match(markup, /운영자 지정 시작/);
    assert.doesNotMatch(markup, /<textarea|전체 운영자 지정 내용 확인|권한 변경 이력 새로고침/);
    assert.doesNotMatch(markup, /상태 버전|F10|BUILDING_ADMIN|checkbox|buildingIds/);
    assert.doesNotMatch(render(member, false), /<textarea|운영자 지정 시작/);
    const form = renderToStaticMarkup(createElement(ui.RoleChangeForm, {
      member, role: 'SUPER_ADMIN', busy: false, controller, onCancel: () => {},
    }));
    assert.match(form, /추가 인증이 등록되어 있지 않으면 인증 앱을 등록/);
    assert.match(form, /이미 등록했다면 해당 기기로 추가 인증/);
    assert.match(form, /<label for="role-change-reason">전체 운영자 지정 사유 \(필수\)<\/label>/);
    assert.match(form, /<textarea[^>]*name="roleReason"[^>]*required/);
    assert.doesNotMatch(form, /<textarea[^>]*name="reason"/);
    assert.match(form, /전체 운영자 지정 내용 확인/);
    assert.match(form, /작업 취소/);
    assert.match(renderHistory(null), /권한 변경 이력 새로고침/);
    assert.doesNotMatch(renderHistory(null), /권한 변경 이력이 없습니다/);
    assert.match(renderHistory({ items: [], nextCursor: null }), /권한 변경 이력이 없습니다/);
    const self = render({ ...member, allowedRoleChanges: [], roleRestrictionCode: 'SELF_ROLE_CHANGE_FORBIDDEN' });
    assert.match(self, /본인 계정의 권한은 변경할 수 없습니다/);
    assert.doesNotMatch(self, /<textarea|운영자 지정 시작/);
    const unsupported = render({ ...member, allowedRoleChanges: [], roleRestrictionCode: 'ADMIN_LOGIN_METHOD_UNSUPPORTED' });
    assert.match(unsupported, /직접 로그인 자격이 확인되지 않아 운영자로 지정할 수 없습니다/);
    const revoke = render({ ...member, role: 'SUPER_ADMIN', allowedRoleChanges: ['MEMBER'] });
    assert.match(revoke, /권한 회수 시작/);
    assert.doesNotMatch(revoke, /<textarea/);
    const revokeForm = renderToStaticMarkup(createElement(ui.RoleChangeForm, {
      member, role: 'MEMBER', busy: false, controller, onCancel: () => {},
    }));
    assert.match(revokeForm, /기존 관리 세션이 종료됩니다/);
    assert.match(revokeForm, /비밀번호와 인증 기기는 유지됩니다/);
    const event: RoleEvent = {
      id: member.id,
      action: 'GRANTED',
      previousRole: 'MEMBER',
      nextRole: 'SUPER_ADMIN',
      memberStatusAtChange: 'ACTIVE',
      previousVersion: 4,
      nextVersion: 5,
      reason: '<script>synthetic</script>\n합성 사유',
      actor: { id: member.id, name: '합성 운영자' },
      createdAt: member.createdAt,
    };
    const history = renderHistory({ items: [event], nextCursor: 'opaque' });
    assert.match(history, /&lt;script&gt;synthetic&lt;\/script&gt;/);
    assert.doesNotMatch(history, /<script>|상태 버전/);
    assert.match(history, /권한 이력 더 보기/);
  } finally {
    controller.dispose();
    session.dispose();
    await vite.close();
  }
});
