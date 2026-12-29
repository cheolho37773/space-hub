import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import type { AuthState } from '../src/features/auth/session.ts';
import { MembersController } from '../src/features/member-admin/members.ts';
import type { MemberDetail, RoleEvent, StatusEvent } from '../src/features/member-admin/members.ts';

test('history sub-tabs name and connect both panels, initially expose only existing status records and preserve plain reasons', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    cacheDir: '.cache/ui01/a3/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const session = new SessionController();
  const controller = new MembersController(session);
  try {
    const ui = await vite.ssrLoadModule('/src/features/member-admin/MemberDetailPanel.tsx') as typeof import('../src/features/member-admin/MemberDetailPanel.tsx');
    const roleUi = await vite.ssrLoadModule('/src/features/member-admin/RoleAdministration.tsx') as typeof import('../src/features/member-admin/RoleAdministration.tsx');
    const event: StatusEvent = {
      id: '77777777-7777-4777-8777-777777777777',
      action: 'REACTIVATED',
      previousStatus: 'SUSPENDED',
      nextStatus: 'ACTIVE',
      previousVersion: 2,
      nextVersion: 3,
      reason: '<script>synthetic only</script>',
      actor: { id: '88888888-8888-4888-8888-888888888888', name: '합성 운영자' },
      createdAt: '2026-11-20T00:00:00Z',
    };
    const render = (items: StatusEvent[]) => renderToStaticMarkup(createElement(ui.MemberChangeHistory, {
      history: { items, nextCursor: 'opaque-history-cursor', originKnown: true },
      roleHistory: null,
      busy: false,
      controller,
    }));
    const markup = render([event]);
    assert.match(markup, /role="tablist"[^>]*aria-label="변경 이력 종류"/);
    assert.equal((markup.match(/role="tab"/g) || []).length, 2);
    assert.equal((markup.match(/role="tabpanel"/g) || []).length, 2);
    assert.match(markup, /id="member-history-tab-status"[^>]*aria-selected="true"[^>]*aria-controls="member-history-panel-status"[^>]*tabindex="0"/);
    assert.match(markup, /id="member-history-tab-role"[^>]*aria-selected="false"[^>]*aria-controls="member-history-panel-role"[^>]*tabindex="-1"/);
    assert.match(markup, /id="member-history-panel-status"[^>]*aria-labelledby="member-history-tab-status"/);
    assert.match(markup, /id="member-history-panel-role"[^>]*aria-labelledby="member-history-tab-role"[^>]*hidden=""/);
    assert.match(markup, /재활성화/);
    assert.match(markup, /&lt;script&gt;synthetic only&lt;\/script&gt;/);
    assert.match(markup, /상태 이력 더 보기/);
    assert.doesNotMatch(markup, /<script>|aria-pressed|권한 변경 이력 새로고침|상태 버전/);
    assert.match(render([]), /기록된 상태 변경 이력이 없습니다/);
    const roleEvent: RoleEvent = {
      id: event.id,
      action: 'GRANTED',
      previousRole: 'MEMBER',
      nextRole: 'SUPER_ADMIN',
      memberStatusAtChange: 'ACTIVE',
      previousVersion: 2,
      nextVersion: 3,
      reason: '<script>synthetic role only</script>',
      actor: event.actor,
      createdAt: event.createdAt,
    };
    const renderRoles = (busy: boolean, items: RoleEvent[] | null) => {
      return renderToStaticMarkup(createElement(roleUi.RoleHistoryPanel, {
        history: items === null ? null : { items, nextCursor: null },
        busy,
        controller,
      }));
    };
    const loading = renderRoles(true, null);
    assert.match(loading, /aria-busy="true"/);
    assert.match(loading, /권한 변경 이력을 불러오고 있습니다/);
    assert.match(loading, /<button[^>]*disabled=""[^>]*>권한 변경 이력 새로고침<\/button>/);
    assert.doesNotMatch(loading, /권한 변경 이력이 없습니다|불러오지 못했습니다/);
    const failed = renderRoles(false, null);
    assert.match(failed, /role="alert"/);
    assert.match(failed, /권한 변경 이력을 불러오지 못했습니다/);
    assert.doesNotMatch(failed, /<button[^>]*disabled/);
    assert.match(renderRoles(false, []), /권한 변경 이력이 없습니다/);
    const retained = renderRoles(true, [roleEvent]);
    assert.match(retained, /기존 결과를 표시하며 최신 권한 변경 이력을 확인하고 있습니다/);
    assert.match(retained, /&lt;script&gt;synthetic role only&lt;\/script&gt;/);
    assert.match(renderRoles(false, [roleEvent]), /권한 변경 이력 새로고침/);

  } finally {
    controller.dispose();
    session.dispose();
    await vite.close();
  }
});

test('role-history retry clears failed feedback while post-change history refresh preserves committed success', async () => {
  const admin: AuthState = {
    user: {
      id: '99999999-9999-4999-8999-999999999999',
      email: 'preview-admin@example.invalid',
      name: '합성 운영자',
      status: 'ACTIVE',
      role: 'SUPER_ADMIN',
    },
    session: {
      absoluteExpiresAt: '2030-01-01T08:00:00Z',
      idleExpiresAt: '2030-01-01T00:30:00Z',
    },
    access: 'MEMBER', authenticationMethod: 'PASSWORD' as const, loginMethods: { password: true, google: false },
    passwordChangeRequired: false,
    passwordChangeExpiresAt: null,
    assurance: 'PASSWORD_TOTP',
    mfa: { freshnessPolicy: 'RECENT' as const, required: true, factorState: 'ACTIVE', verified: true, freshUntil: '2030-01-01T00:05:00Z' },
    csrfToken: 'ui01-synthetic-csrf',
  };
  const member: MemberDetail = {
    id: '77777777-7777-4777-8777-777777777777',
    email: 'preview-member@example.invalid',
    name: '합성 회원',
    department: null,
    status: 'ACTIVE',
    role: 'MEMBER',
    createdAt: '2026-11-20T00:00:00Z',
    statusVersion: 3,
    allowedActions: ['SUSPEND'],
    restrictionCode: null,
    suspensionOrigin: 'NOT_SUSPENDED',
    allowedRoleChanges: ['SUPER_ADMIN'],
    roleRestrictionCode: null,
  };
  const changed: MemberDetail = {
    ...member, role: 'SUPER_ADMIN', statusVersion: 4, allowedRoleChanges: ['MEMBER'],
  };
  const event: RoleEvent = {
    id: member.id,
    action: 'GRANTED',
    previousRole: 'MEMBER',
    nextRole: 'SUPER_ADMIN',
    memberStatusAtChange: 'ACTIVE',
    previousVersion: 3,
    nextVersion: 4,
    reason: '합성 권한 변경 사유',
    actor: { id: admin.user!.id, name: admin.user!.name },
    createdAt: member.createdAt,
  };
  const session = new SessionController();
  session.acceptAuth(admin);
  let historyReads = 0;
  let posts = 0;
  const controller = new MembersController(session, async (path, init) => {
    if (path.includes('/role-history')) {
      ++historyReads;
      if (historyReads === 1) {
        return Response.json({ error: { code: 'SERVICE_NOT_READY' } }, { status: 503 });
      }
      return Response.json({ items: posts ? [event] : [], nextCursor: null });
    }
    if (init.method === 'POST') {
      ++posts;
      return Response.json({ member: changed });
    }
    return Response.json(path.includes('/status-history')
      ? { items: [], nextCursor: null, originKnown: true }
      : { member: posts ? changed : member });
  });
  try {
    await controller.select(member.id);
    await controller.loadRoleHistory();
    assert.notEqual(controller.getSnapshot().message, '');
    await controller.loadRoleHistory();
    assert.equal(controller.getSnapshot().message, '');
    assert.deepEqual(controller.getSnapshot().roleHistory?.items, []);
    assert.equal(await controller.changeRole('SUPER_ADMIN', event.reason), true);
    assert.match(controller.getSnapshot().message, /전체 운영자로 지정했습니다/);
    assert.equal(controller.getSnapshot().roleHistory?.items[0]?.action, 'GRANTED');
    assert.equal(historyReads, 3);
    assert.equal(posts, 1);
  } finally {
    controller.dispose();
    session.dispose();
  }
});
