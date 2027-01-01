import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { IconName } from '../../shared/ui/Icon.tsx';
import { resetText } from './demo.ts';
import type { DemoRole } from './demo.ts';

const ROLES: { role: DemoRole; title: string; description: string; icon: IconName }[] = [
  { role: 'MEMBER', title: '회원으로 체험', description: '빈 회의실을 찾아 예약하고, 내 예약을 바꾸거나 취소해 보세요.', icon: 'calendar' },
  { role: 'OPERATOR', title: '운영자로 체험', description: '건물과 공간을 등록·수정·삭제하고, 예약과 회원을 관리해 보세요.', icon: 'spaces' }
];

export function DemoEntry({ ended }: { ended: boolean }) {
  const { busy, ready, auth, controller } = useAuth();

  return <div className="page home-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">DEMO</p>
        <h1>가입 없이<br />바로 체험해 보세요.</h1>
        <p>회의실과 상담실을 예약하고 관리하는 서비스입니다. 샘플 데이터로 주요 기능을 써 볼 수 있습니다.</p>
      </div>
    </div>
    {ended && <div className="demo-ended" role="status">
      <Feedback
        title="체험이 끝났습니다"
        description="데이터가 초기화되었거나 오래 사용하지 않아 처음 화면으로 돌아왔습니다. 다시 시작할 수 있습니다."
      />
    </div>}
    <section className="demo-roles" aria-label="체험할 역할 선택">
      {ROLES.map(({ role, title, description, icon }) => <div className="demo-role" key={role}>
        <span className="shortcut-icon"><Icon name={icon} size={24} /></span>
        <h2>{title}</h2>
        <p>{description}</p>
        <Button disabled={!ready || busy || !auth} onClick={() => { void controller.enterDemo(role).then(entered => { if (entered) window.scrollTo(0, 0); }); }}>{busy ? '준비 중…' : title}</Button>
      </div>)}
    </section>
    <div className="home-guide">
      <span className="home-guide-icon"><Icon name="shield" size={22} /></span>
      <div>
        <h2>실제 개인정보를 입력하지 마세요</h2>
        <p>다른 체험자도 같은 데이터를 봅니다. 입력한 내용은 매시 정각에 모두 지워지고 샘플로 돌아갑니다.</p>
      </div>
    </div>
  </div>;
}

export function DemoBanner({ onLeave }: { onLeave: () => void }) {
  const { auth, busy, controller } = useAuth();
  const navigate = useNavigate();
  const [, tick] = useState(0);
  const next = auth?.demo?.nextResetAt;

  useEffect(() => {
    if (!next) return;
    const timer = window.setTimeout(() => tick(value => value + 1), Math.max(0, Math.min(Date.parse(next) - Date.now() + 50, 3_600_000)));
    return () => window.clearTimeout(timer);
  }, [next]);

  if (!auth?.demo) return null;
  const other: DemoRole = auth.user?.role === 'SUPER_ADMIN' ? 'MEMBER' : 'OPERATOR';

  return <aside className="demo-banner" aria-label="체험판 안내">
    <p><strong>체험판</strong><span>{resetText(auth.demo.nextResetAt)}</span><small>실제 개인정보를 입력하지 마세요.</small></p>
    {auth.user && <div className="demo-banner-actions">
      <Button
        className="button--secondary"
        disabled={busy}
        onClick={() => { void controller.enterDemo(other).then(entered => { if (entered) { navigate('/'); window.scrollTo(0, 0); } }); }}
      >{other === 'OPERATOR' ? '운영자로 전환' : '회원으로 전환'}</Button>
      <Button className="button--secondary" disabled={busy} onClick={onLeave}>나가기</Button>
    </div>}
  </aside>;
}
