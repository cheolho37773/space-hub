import { useEffect, useState, useSyncExternalStore } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Input } from '../../shared/ui/Input.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { PasswordController, canChangePassword, passwordError } from './passwords.ts';
import type { PasswordFields } from './passwords.ts';

function usePasswords() {
  const session = useAuth();
  const [controller] = useState(() => new PasswordController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(() => () => controller.dispose(), [controller]);
  return { session, controller, view };
}

export function ForgotPasswordPage() {
  const { session, controller, view } = usePasswords();
  const [email, setEmail] = useState('');
  useEffect(() => setEmail(''), [session.auth]);
  const disabled = view.busy || session.busy || !session.ready || session.logoutUncertain;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = email;
    setEmail('');
    await controller.submit('request', value);
  }

  return <div className="page password-page">
    <div className="page-heading">
      <div>
        <h1>비밀번호 찾기</h1>
        <p>운영자의 신원 확인 후 임시 비밀번호를 전달받을 수 있습니다.</p>
      </div>
    </div>
    <section className="auth-card password-card">
      {view.accepted
        ? <Feedback
          tone="success"
          title="비밀번호 초기화 요청을 접수했습니다"
          description="처리 가능한 계정이면 운영자가 요청을 확인합니다. 등록 여부와 처리 상태는 이 화면에서 안내하지 않습니다. 운영자에게 직접 문의해 주세요."
        >
          <LinkButton to="/login">로그인으로 이동</LinkButton>
        </Feedback>
        : <form
          className="auth-form"
          onSubmit={(event) => { void submit(event); }}
          aria-busy={view.busy}
        >
          <h2>가입 이메일로 요청</h2>
          <Input
            label="이메일"
            name="email"
            type="email"
            autoComplete="username"
            required
            maxLength={254}
            value={email}
            disabled={disabled}
            onChange={(event) => setEmail(event.target.value)}
          />
          <p className="auth-help">이메일 자동 발송 기능은 제공하지 않습니다. 요청 후 다른 운영자의 안내를 기다려 주세요.</p>
          <Button type="submit" disabled={disabled}>
            {view.busy ? '요청 중…' : '비밀번호 초기화 요청'}
          </Button>
        </form>}
      {view.message && <p role="alert" className="field-error">{view.message}</p>}
    </section>
  </div>;
}

const emptyFields = (): PasswordFields => ({ currentPassword: '', newPassword: '', newPasswordConfirmation: '' });

export function PasswordChangeForm({ busy, temporary, onSubmit }: {
  busy: boolean;
  temporary: boolean;
  onSubmit: (fields: PasswordFields) => Promise<void>;
}) {
  const [fields, setFields] = useState(emptyFields);
  const [attempted, setAttempted] = useState(false);
  const error = passwordError(fields);

  function change(name: keyof PasswordFields, value: string) {
    setFields((current) => ({ ...current, [name]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAttempted(true);
    if (error) return;
    const value = fields;
    setFields(emptyFields());
    setAttempted(false);
    await onSubmit(value);
  }

  return <form
    className="auth-form"
    aria-label="비밀번호 변경"
    aria-busy={busy}
    onSubmit={(event) => { void submit(event); }}
  >
    <h2>{temporary ? '임시 비밀번호를 새 비밀번호로 변경' : '현재 비밀번호 확인 후 변경'}</h2>
    <Input
      label={temporary ? '현재 비밀번호 (임시 비밀번호)' : '현재 비밀번호'}
      name="currentPassword"
      type="password"
      autoComplete="current-password"
      required
      value={fields.currentPassword}
      disabled={busy}
      onChange={(event) => change('currentPassword', event.target.value)}
    />
    <Input
      label="새 비밀번호"
      name="newPassword"
      type="password"
      autoComplete="new-password"
      required
      value={fields.newPassword}
      disabled={busy}
      onChange={(event) => change('newPassword', event.target.value)}
    />
    <Input
      label="새 비밀번호 확인"
      name="newPasswordConfirmation"
      type="password"
      autoComplete="new-password"
      required
      value={fields.newPasswordConfirmation}
      disabled={busy}
      onChange={(event) => change('newPasswordConfirmation', event.target.value)}
    />
    <p className="auth-help">15~128자의 새 비밀번호를 입력하세요. 공백·유니코드와 붙여넣기를 사용할 수 있습니다. 현재 비밀번호와 달라야 하며 흔한 비밀번호는 사용할 수 없습니다.</p>
    {attempted && error && <p role="alert" className="field-error">{error}</p>}
    <Button type="submit" disabled={busy}>{busy ? '변경 중…' : '비밀번호 변경'}</Button>
  </form>;
}

export function PasswordChangePage({ required = false }: { required?: boolean }) {
  const { session, controller, view } = usePasswords();
  const navigate = useNavigate();
  const [, setClock] = useState(Date.now());
  const freshUntil = session.auth?.mfa.freshUntil;
  useEffect(() => {
    if (!freshUntil) return;
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(freshUntil) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [freshUntil]);
  const auth = session.auth;
  const temporary = auth?.access === 'PASSWORD_CHANGE_ONLY';
  const allowed = canChangePassword(auth);

  return <div className="page password-page">
    <div className="page-heading">
      <div>
        <h1>{required ? '비밀번호 최초 변경' : '비밀번호 변경'}</h1>
        <p>변경을 완료하면 모든 세션이 종료되며 새 비밀번호로 다시 로그인해야 합니다.</p>
      </div>
    </div>
    {temporary && <Feedback
      tone="warning"
      title="임시 비밀번호로 로그인했습니다"
      description="현재 비밀번호에 전달받은 임시 비밀번호를 입력하세요. 최초 변경 전에는 다른 기능과 추가 인증을 이용할 수 없습니다. 임시 비밀번호가 만료되면 운영자에게 재발급을 요청하세요."
    />}
    {!auth?.user
      ? <Feedback title="로그인이 필요합니다" description="로그인 후 본인의 비밀번호를 변경할 수 있습니다.">
        <LinkButton to="/login">로그인</LinkButton>
      </Feedback>
      : required && !temporary
        ? <Feedback title="최초 변경 대상이 아닙니다" description="일반 비밀번호 변경 화면을 이용하세요.">
          <LinkButton to="/account/password">비밀번호 변경</LinkButton>
        </Feedback>
        : !auth.loginMethods.password
          ? <Feedback
            title="서비스 비밀번호가 없는 계정입니다"
            description="현재 비밀번호 변경은 이용할 수 없습니다. 로그인 수단 관리에서 본인 Google 인증 후 비밀번호를 추가할 수 있습니다."
          >
            <LinkButton to="/security/login-methods">로그인 수단 관리</LinkButton>
          </Feedback>
          : !allowed
          ? <Feedback title="추가 인증 상태를 확인해 주세요" description="운영자 중요 작업 인증이 필요합니다. 복구 전용 세션에서는 인증 기기 복구를 먼저 완료하세요.">
            <LinkButton to="/security/mfa">계정 보안으로 이동</LinkButton>
          </Feedback>
          : <section className="auth-card password-card">
            <PasswordChangeForm
              key={`${auth.user.id}/${auth.session?.absoluteExpiresAt}`}
              busy={view.busy || session.busy}
              temporary={temporary}
              onSubmit={async (fields) => {
                if (await controller.submit('change', fields)) navigate('/login', { replace: true });
              }}
            />
            {view.message && <p role="alert" className="field-error">{view.message}</p>}
          </section>}
  </div>;
}
