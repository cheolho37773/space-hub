import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import { SessionController } from '../src/features/auth/session.ts';
import { MembersController } from '../src/features/member-admin/members.ts';
import { allowedReturnTo } from '../src/features/auth/session.ts';
import type { MemberDetail, StatusEvent } from '../src/features/member-admin/members.ts';

const member: MemberDetail = {
  id: '33333333-3333-4333-8333-333333333333',
  email: 'synthetic@example.invalid',
  name: '합성 회원',
  department: null,
  status: 'SUSPENDED',
  role: 'MEMBER',
  createdAt: '2026-11-19T00:00:00Z',
  statusVersion: 7,
  allowedActions: [],
  restrictionCode: 'STATUS_ORIGIN_UNKNOWN',
  suspensionOrigin: 'UNKNOWN',
  allowedRoleChanges: [],
  roleRestrictionCode: 'MEMBER_STATE_INVALID',
};

test('member route guards anonymous sessions, unknown suspension is truthful, status reasons are plain text', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, ws: false, watch: null },
  });
  const session = new SessionController();
  const controller = new MembersController(session);
  try {
    const { App } = await vite.ssrLoadModule('/src/app/App.tsx') as typeof import('../src/app/App.tsx');
    const page = await vite.ssrLoadModule('/src/features/member-admin/MembersPage.tsx') as typeof import('../src/features/member-admin/MembersPage.tsx');
    const panel = await vite.ssrLoadModule('/src/features/member-admin/MemberDetailPanel.tsx') as typeof import('../src/features/member-admin/MemberDetailPanel.tsx');
    const route = renderToStaticMarkup(createElement(MemoryRouter, {
      initialEntries: ['/admin/members'],
    }, createElement(App)));
    assert.match(route, /<h1>회원 관리<\/h1>/);
    assert.match(route, /운영자 추가 인증이 필요합니다/);
    assert.doesNotMatch(route, /상태 변경 이력|이용 정지 확정/);
    assert.equal(allowedReturnTo('/admin/members'), '/admin/members');
    for (const path of ['//external.invalid/admin/members', '/admin/members?q=private', '/admin/members/other']) {
      assert.equal(allowedReturnTo(path), '/');
    }
    const renderDetail = (target: MemberDetail) => renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(panel.MemberDetailPanel, {
        member: target,
        history: { items: [], nextCursor: null, originKnown: false },
        roleHistory: null,
        fresh: true,
        busy: false,
        controller,
      })));
    const unknown = renderDetail(member);
    assert.match(unknown, /정지 출처를 확인할 수 없어 재활성화할 수 없습니다/);
    assert.match(unknown, /기존 정지 기록을 확인할 수 없어 재활성화할 수 없습니다/);
    assert.doesNotMatch(unknown, /<textarea|type="submit"|상태 버전/);
    assert.equal((unknown.match(/role="tab"/g) || []).length, 4);
    assert.equal((unknown.match(/role="tabpanel"/g) || []).length, 4);
    assert.equal((unknown.match(/hidden=""/g) || []).length, 3);
    assert.match(unknown, /id="member-detail-tab-basic"[^>]*aria-selected="true"[^>]*aria-controls="member-detail-panel-basic"[^>]*tabindex="0"/);
    assert.match(unknown, /id="member-detail-panel-basic"[^>]*aria-labelledby="member-detail-tab-basic"/);
    const active = renderDetail({
      ...member,
      status: 'ACTIVE',
      allowedActions: ['SUSPEND'],
      restrictionCode: null,
      suspensionOrigin: 'NOT_SUSPENDED',
      allowedRoleChanges: ['SUPER_ADMIN'],
      roleRestrictionCode: null,
    });
    assert.doesNotMatch(active, /<textarea|roleReason|name="reason"|작업 취소/);
    const pending = renderDetail({ ...member, status: 'PENDING' });
    assert.match(pending, /href="\/admin\/membership-applications"/);
    const event: StatusEvent = {
      id: member.id,
      action: 'SUSPENDED',
      previousStatus: 'ACTIVE',
      nextStatus: 'SUSPENDED',
      previousVersion: 6,
      nextVersion: 7,
      reason: '<script>synthetic</script>\n합성 사유',
      actor: { id: member.id, name: '합성 운영자' },
      createdAt: member.createdAt,
    };
    const history = renderToStaticMarkup(createElement(page.MemberStatusRecord, { event }));
    assert.match(history, /&lt;script&gt;synthetic&lt;\/script&gt;/);
    assert.doesNotMatch(history, /<script>|상태 버전/);
  } finally {
    controller.dispose();
    session.dispose();
    await vite.close();
  }
});
