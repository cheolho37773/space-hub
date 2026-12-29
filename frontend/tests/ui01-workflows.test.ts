import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

test('workflow stages avoid unconfirmed completion, closed security actions hide private inputs, health keeps two independent checks', async () => {
  const vite = await createServer({
    configFile: false,
    appType: 'custom',
    cacheDir: '.cache/ui01/b/ssr',
    server: { middlewareMode: true, ws: false, watch: null },
  });

  try {
    const steps = await vite.ssrLoadModule('/src/shared/ui/ProcessSteps.tsx') as
      typeof import('../src/shared/ui/ProcessSteps.tsx');
    const security = await vite.ssrLoadModule('/src/features/auth/MfaPages.tsx') as
      typeof import('../src/features/auth/MfaPages.tsx');
    const status = await vite.ssrLoadModule('/src/features/status/StatusPage.tsx') as
      typeof import('../src/features/status/StatusPage.tsx');

    const labels = ['정보 입력', '운영자 심사', '로그인 후 이용'];
    const confirmed = renderToStaticMarkup(createElement(steps.ProcessSteps, {
      label: '가입 절차',
      steps: labels,
      current: 1,
    }));
    assert.match(confirmed, /<ol[^>]*aria-label="가입 절차"/);
    assert.equal((confirmed.match(/aria-current="step"/g) || []).length, 1);

    const unknown = renderToStaticMarkup(createElement(steps.ProcessSteps, {
      label: '가입 절차',
      steps: labels,
    }));
    assert.doesNotMatch(unknown, /aria-current="step"|process-step--complete/);

    const closed = renderToStaticMarkup(createElement(security.SecurityOperation, {
      title: '인증 기기 교체',
      description: '필요할 때 선택하는 보안 작업',
      children: createElement('input', { name: 'synthetic-private-input', type: 'password' }),
    }));
    assert.match(closed, /<button[^>]*aria-expanded="false"[^>]*aria-controls="[^"]+"/);
    assert.match(closed, /hidden=""/);
    assert.doesNotMatch(closed, /synthetic-private-input|설정 닫기/);

    const health = renderToStaticMarkup(createElement(status.StatusPage));
    assert.match(health, /<h1>서비스 상태<\/h1>/);
    assert.match(health, /<h2>API 서버<\/h2>/);
    assert.match(health, /<h2>데이터베이스<\/h2>/);
    assert.match(health, /확인 기록 없음/);
    assert.doesNotMatch(health, /서비스가 정상입니다|준비 완료|연결됨/);
  } finally {
    await vite.close();
  }
});
