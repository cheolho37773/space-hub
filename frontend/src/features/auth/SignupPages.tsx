import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from './AuthProvider.tsx';
import { SIGNUP_NOTICE_VERSION, SignupController, validateSignup } from './signup.ts';
import type { SignupErrors, SignupFields } from './signup.ts';
import { Input } from '../../shared/ui/Input.tsx';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';

const SignupCompletion = createContext({ completed: false, setCompleted: (_value: boolean) => {} });
export function SignupFlowProvider({ children }: { children: ReactNode }) {
  const [completed, setCompleted] = useState(false);
  const { auth, busy } = useAuth();
  useEffect(() => {
    if (busy || auth?.user) setCompleted(false);
  }, [busy, auth]);
  return <SignupCompletion.Provider value={{ completed, setCompleted }}>
    {children}
  </SignupCompletion.Provider>;
}
const emptyFields: SignupFields = { email: '', name: '', department: '', password: '', confirmation: '' };
export function SignupPage() {
  const session = useAuth();
  const [controller] = useState(() => new SignupController(session.controller));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [fields, setFields] = useState<SignupFields>(emptyFields);
  const [errors, setErrors] = useState<SignupErrors>({});
  const form = useRef<HTMLFormElement>(null);
  const { setCompleted } = useContext(SignupCompletion);
  const navigate = useNavigate();
  useEffect(() => {
    setCompleted(false);
    return () => controller.dispose();
  }, [controller, setCompleted]);
  useEffect(() => {
    if (session.auth?.user) {
      setFields(emptyFields);
      setErrors({});
    }
  }, [session.auth?.user]);
  function field(key: keyof SignupFields) {
    return {
      value: fields[key],
      onChange: (event: ChangeEvent<HTMLInputElement>) => setFields((previous) => ({ ...previous, [key]: event.target.value })),
      error: errors[key]
    };
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors = validateSignup(fields);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      window.setTimeout(() => form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus(), 0);
      return;
    }
    const submitted = fields;
    setFields((previous) => ({ ...previous, password: '', confirmation: '' }));
    if (await controller.submit(submitted)) {
      setFields(emptyFields);
      setCompleted(true);
      navigate('/signup-complete', { replace: true });
    }
  }
  if (session.auth?.user) return <div className="page auth-page">
    <h1>회원가입</h1>
    <div className="signup-blocked">
      <Feedback title="현재 로그인 중입니다" description="현재 계정을 유지합니다. 로그인 중에는 새 계정 가입을 신청할 수 없습니다.">
        <LinkButton to="/account-status">내 계정 상태 확인</LinkButton>
      </Feedback>
    </div>
  </div>;
  const disabled = view.busy || session.busy || !session.ready || session.logoutUncertain || session.auth?.access !== 'ANONYMOUS';
  return <div className="page auth-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">JOIN SPACE-HUB</p>
        <h1>회원가입</h1>
        <p>계정을 신청한 후 운영자 승인을 기다려 주세요.</p>
      </div>
    </div>
    <section className="signup-notice" aria-labelledby="signup-notice-heading">
      <h2 id="signup-notice-heading">로컬 검증용 개인정보 안내</h2>
      <p>현재는 로컬 검증 단계입니다. 실제 개인정보 대신 합성 정보만 입력해 주세요.</p>
      <p>계정 생성과 운영자 가입 심사를 위해 이메일, 비밀번호, 이름을 수집합니다. 부서는 선택 항목이며 입력하지 않아도 신청할 수 있습니다. 비밀번호는 서버에서 해시로 저장합니다.</p>
      <p>가입 후 운영자 승인이 필요하며, 승인은 이메일 소유 인증을 대신하지 않습니다. 이번 가입에서는 이메일 소유 인증이나 메일 발송을 제공하지 않습니다.</p>
      <p>이 안내는 최종 회사 개인정보 처리방침이나 법적 동의가 아닙니다. 보존 기간과 회사 문의 창구는 공개 운영 전에 확정할 예정입니다.</p>
      <small>안내 버전: {SIGNUP_NOTICE_VERSION}</small>
    </section>
    <section className="auth-card" aria-label="가입 신청 정보">
      <form
        ref={form}
        onSubmit={(event) => {
          void submit(event);
        }}
        className="auth-form"
        aria-busy={view.busy}
        aria-describedby="signup-notice-heading"
      >
        <Input
          label="이메일"
          name="email"
          type="email"
          autoComplete="username"
          required
          maxLength={254}
          disabled={disabled}
          {...field('email')}
        />
        <Input
          label="이름"
          name="name"
          autoComplete="name"
          required
          maxLength={100}
          disabled={disabled}
          {...field('name')}
        />
        <Input
          label="부서 (선택)"
          name="department"
          autoComplete="organization"
          maxLength={100}
          disabled={disabled}
          {...field('department')}
        />
        <Input
          label="비밀번호"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          disabled={disabled}
          aria-describedby="signup-password-help"
          {...field('password')}
        />
        <p id="signup-password-help" className="auth-help">유니코드 문자 기준 15~128자입니다. 공백과 붙여넣기를 허용하며 문자 종류 조합을 강제하지 않습니다. 흔한 비밀번호는 서버에서 차단합니다.</p>
        <Input
          label="비밀번호 확인"
          name="confirmation"
          type="password"
          autoComplete="new-password"
          required
          disabled={disabled}
          {...field('confirmation')}
        />
        <Button type="submit" disabled={disabled}>
          {view.busy ? '가입 신청 중…' : '가입 신청'}
        </Button>
        <p role="status" aria-live="polite" className="auth-help">
          {view.message
            || (disabled ? '로그인 상태 확인이 필요합니다. 상태 확인 후 신청해 주세요.' : '가입은 자동 로그인되지 않습니다. 신청 후 별도로 로그인해 본인 상태를 확인하세요.')}
        </p>
        <p className="auth-help">이미 계정이 있거나 신청 결과가 불확실한가요? <Link to="/login">로그인</Link></p>
      </form>
    </section>
  </div>;
}
export function SignupCompletePage() {
  const { completed } = useContext(SignupCompletion);
  return <div className="page auth-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">NEXT STEP</p>
        <h1>
          {completed ? '가입 신청 완료' : '가입 신청 안내'}
        </h1>
      </div>
    </div>
    <Feedback
      tone={completed ? 'success' : 'neutral'}
      title={completed ? '가입 신청이 접수되었습니다' : '가입 후에는 운영자 승인이 필요합니다'}
      description={completed
        ? '이용하려면 운영자 승인이 필요합니다. 자동 로그인되지 않으며, 별도로 로그인해 본인 승인 대기 상태를 확인할 수 있습니다.'
        : '이 페이지를 여는 것만으로 계정 생성이나 신청 완료가 확인되지는 않습니다. 이미 신청했다면 로그인해 본인 상태를 확인해 주세요.'}
    >
      <LinkButton to="/login">로그인</LinkButton>
    </Feedback>
  </div>;
}
