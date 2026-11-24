import { createContext, useContext, useEffect, useId, useState, useSyncExternalStore } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAuth } from './AuthProvider.tsx';
import { MfaController } from './mfa.ts';
import type { FreshnessPolicy } from './session.ts';
import { Button, LinkButton } from '../../shared/ui/Button.tsx';
import { Feedback } from '../../shared/ui/Feedback.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import { ProcessSteps } from '../../shared/ui/ProcessSteps.tsx';
import { Input } from '../../shared/ui/Input.tsx';
const Context = createContext<MfaController | null>(null);
export function MfaProvider({ children }: { children: ReactNode }) {
  const { controller: session } = useAuth();
  const [controller] = useState(() => new MfaController(session));
  useEffect(() => () => controller.dispose(), [controller]);
  return <Context.Provider value={controller}>
    {children}
  </Context.Provider>;
}
function useMfa() {
  const controller = useContext(Context);
  if (!controller) throw new Error('MFA provider required');
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { ...view, controller };
}
function Page({ children, title = '운영자 추가 인증' }: { children: ReactNode; title?: string }) {
  const { auth, busy } = useAuth();
  return <div className="page security-page">
    <div className="page-heading">
      <div>
        <p className="eyebrow">ACCOUNT SECURITY</p>
        <h1>
          {title}
        </h1>
        <p>인증 단계에 따라 진행하고 계정을 안전하게 보호하세요.</p>
      </div>
      <span className="page-label"><Icon
        name="shield"
        size={16}
      />계정 보안</span>
    </div>
    {busy
      ? <p
        role="status"
        className="auth-help"
      >로그인 상태 확인 중…</p>
      : !auth?.user
        ? <Feedback
          title="로그인이 필요합니다"
          description="비밀번호로 로그인한 후 본인 인증을 진행하세요."
        >
          <LinkButton to="/login">로그인</LinkButton>
        </Feedback>
        : auth.user.role !== 'SUPER_ADMIN' || auth.user.status !== 'ACTIVE'
          ? <Feedback
            title="운영자 전용 기능입니다"
            description="현재 계정은 운영자 추가 인증 대상이 아닙니다."
          >
            <LinkButton to="/account-status">내 계정 상태</LinkButton>
          </Feedback>
          : children}
  </div>;
}
function PasswordForm({ title, onSubmit, disabled, codeRequired = false }: {
  title: string;
  onSubmit: (password: string, code: string) => Promise<void>;
  disabled: boolean;
  codeRequired?: boolean
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const { auth } = useAuth();
  useEffect(() => {
    setPassword('');
    setCode('');
  }, [auth]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = password;
    const otp = code;
    setPassword('');
    setCode('');
    await onSubmit(current, otp);
  }
  return <form
    className="auth-form mfa-form"
    onSubmit={(event) => {
      void submit(event);
    }}
    aria-busy={disabled}
  >
    <h2>
      {title}
    </h2>
    <Input
      label="현재 비밀번호"
      name="password"
      type="password"
      autoComplete="current-password"
      required
      value={password}
      disabled={disabled}
      onChange={(event) => setPassword(event.target.value)}
    />
    {codeRequired && <Otp
      value={code}
      onChange={setCode}
      disabled={disabled}
    />}
    <Button
      type="submit"
      disabled={disabled}
    >
      {title}
    </Button>
  </form>;
}
export function SecurityOperation({ title, description, children }: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();

  return <section className="security-operation">
    <h3>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
      >
        <span>{title}</span>
        <Icon
          name="arrow"
          size={17}
        />
      </button>
    </h3>
    <p className="auth-help">{description}</p>
    <div
      id={id}
      hidden={!open}
    >
      {open && <div className="security-operation-content">
        {children}
        <Button
          className="button--secondary"
          onClick={() => setOpen(false)}
        >설정 닫기</Button>
      </div>}
    </div>
  </section>;
}

export function Otp({ value, onChange, disabled }: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  return <Input
    label="인증 앱의 6자리 번호"
    name="code"
    type="text"
    inputMode="numeric"
    pattern="[0-9]{6}"
    maxLength={6}
    autoComplete="one-time-code"
    required
    value={value}
    onChange={(event) => onChange(event.target.value)}
    disabled={disabled}
  />;
}
export function VerifiedMfaContent({
  policy,
  fresh,
  recoveryCodesRemaining,
  children,
}: {
  policy: FreshnessPolicy;
  fresh: boolean;
  recoveryCodesRemaining?: number;
  children: ReactNode;
}) {
  const developmentSession = policy === 'DEV_SESSION';

  return <>
    <Feedback
      tone="success"
      title="추가 인증 완료"
      description={developmentSession
        ? '개발용: 현재 로그인 세션 동안 추가 인증 유지'
        : fresh
          ? '최근 5분 이내 인증이 유효합니다. 중요 작업 재인증은 5분 동안 유지됩니다.'
          : '현재 세션은 추가 인증되었습니다. 중요 작업 전 비밀번호와 새 번호로 재인증하세요. 재인증은 5분 동안 유지됩니다.'}
    />
    {recoveryCodesRemaining !== undefined && <p className="security-code-count">
      남은 복구 코드: <strong>{recoveryCodesRemaining}개</strong>
    </p>}
    {!developmentSession && children}
  </>;
}

export function MfaPage() {
  const session = useAuth();
  const mfa = useMfa();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [clock, setClock] = useState(Date.now());
  const controller = mfa.controller;
  useEffect(() => {
    void controller.read();
  }, [controller, session.auth]);
  useEffect(() => () => controller.clearEnrollment(), [controller]);
  useEffect(() => {
    setCode('');
  }, [session.auth]);
  const expiresAt = mfa.enrollment?.expiresAt;
  useEffect(
    () => {
      if (!expiresAt) return;
      const timer = window.setTimeout(() => controller.clearEnrollment(), Math.max(0, Date.parse(expiresAt) - Date.now()));
      return () => window.clearTimeout(timer);
    },
    [controller, expiresAt]
  );
  const freshUntil = session.auth?.mfa.freshUntil;
  useEffect(
    () => {
      setClock(Date.now());
      if (!freshUntil) return;
      const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(freshUntil) - Date.now() + 10));
      return () => window.clearTimeout(timer);
    },
    [freshUntil]
  );
  const auth = session.auth;
  const pending = mfa.enrollment;
  const fresh = !!freshUntil && Date.parse(freshUntil) > clock;
  const disabled = mfa.busy || session.busy;
  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pending) return;
    const otp = code;
    setCode('');
    if (await controller.action('enrollment/confirm', { enrollmentId: pending.enrollmentId, code: otp })) navigate('/security/recovery-codes', { replace: true });
  }
  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const otp = code;
    setCode('');
    await controller.action('verify', { code: otp });
  }
  return <Page>
    <div className="security-workspace">
      <p
        role="status"
        aria-live="polite"
        className="security-feedback"
      >
        {mfa.message || (mfa.busy ? '인증 요청을 처리하고 있습니다.' : '인증 번호는 한 번만 사용하며 자동으로 다시 제출하지 않습니다.')}
      </p>
      {!mfa.status && !mfa.busy && <Button
        className="button--secondary"
        onClick={() => {
          void controller.read();
        }}
      >인증 상태 다시 확인</Button>}
      {auth?.assurance === 'RECOVERY_ONLY' && <Feedback
        tone="warning"
        title="새 기기 등록 전용 복구 상태"
        description={`관리 기능은 이용할 수 없습니다. 최대 10분 안에 새 인증 앱을 등록하세요.${mfa.recoveryExpiresAt ? ` 복구 기한: ${new Date(mfa.recoveryExpiresAt).toLocaleTimeString('ko-KR')}` : ''}`}
      />}
      {pending
        ? <section
          className="auth-card security-enrollment"
          aria-labelledby="enrollment-heading"
        >
            <ProcessSteps
              label="인증 앱 등록 절차"
              steps={['본인 확인', '인증 앱 연결', '복구 코드 보관']}
              current={1}
            />
            <div className="workflow-card-heading">
              <h2 id="enrollment-heading">인증 앱에 새 기기 등록</h2>
              <p>QR을 스캔하거나 수동 키를 인증 앱에 입력하세요. 이 키는 등록 중에만 표시됩니다. 화면·키·번호를 다른 사람이나 채팅에 전달하지 마세요.</p>
            </div>
            <div className="security-enrollment-layout">
              <div className="security-app-connection">
                <img
                  className="mfa-qr"
                  src={pending.qrDataUrl}
                  alt="인증 앱 등록용 QR 코드"
                  referrerPolicy="no-referrer"
                />
                <p className="auth-help">수동 등록 키</p>
                <code className="mfa-secret">{pending.secret}</code>
              </div>
              <div className="security-code-confirmation">
                <h3>인증 앱 번호로 연결을 확인하세요</h3>
                <p className="auth-help">30초마다 바뀌는 6자리 인증 번호를 입력하세요. 등록 요청은 5분 안에 확인해야 합니다.</p>
                <form
                  className="auth-form"
                  onSubmit={(event) => {
                    void confirm(event);
                  }}
                >
                  <Otp
                    value={code}
                    onChange={setCode}
                    disabled={disabled}
                  />
                  <Button
                    type="submit"
                    disabled={disabled}
                  >새 기기 등록 확정</Button>
                </form>
                <Button
                  className="button--secondary"
                  disabled={disabled}
                  onClick={() => {
                    setCode('');
                    void controller.action('enrollment/cancel', { enrollmentId: pending.enrollmentId });
                  }}
                >등록 취소</Button>
              </div>
            </div>
          </section>
        : <>
            {(auth?.mfa.factorState === 'NONE' || auth?.assurance === 'RECOVERY_ONLY') && <section
              className="auth-card security-primary"
            >
              <ProcessSteps
                label="인증 앱 등록 절차"
                steps={['본인 확인', '인증 앱 연결', '복구 코드 보관']}
                current={0}
              />
              <div className="workflow-card-heading">
                <span className="workflow-symbol"><Icon
                  name="shield"
                  size={24}
                /></span>
                <h2>추가 인증을 설정하세요</h2>
                <p>현재 비밀번호를 확인한 뒤 본인의 인증 앱을 연결합니다.</p>
              </div>
              <PasswordForm
                title="인증 앱 등록 시작"
                disabled={disabled}
                onSubmit={async (password) => {
                  await controller.action('enrollment/start', { password });
                }}
              />
            </section>}
            {auth?.mfa.factorState === 'ACTIVE' && !auth.mfa.verified && auth.assurance !== 'RECOVERY_ONLY' && <section
              className="auth-card security-primary"
            >
              <div className="workflow-card-heading">
                <span className="workflow-symbol"><Icon
                  name="shield"
                  size={24}
                /></span>
                <h2>인증 앱 번호 확인</h2>
                <p>로그인할 때마다 본인의 인증 앱에서 새 번호를 확인해 주세요.</p>
              </div>
              <form
                className="auth-form"
                onSubmit={(event) => {
                  void verify(event);
                }}
              >
                <Otp
                  value={code}
                  onChange={setCode}
                  disabled={disabled}
                />
                <Button
                  type="submit"
                  disabled={disabled}
                >추가 인증</Button>
              </form>
            </section>}
            {auth?.mfa.verified && ['PASSWORD_TOTP', 'GOOGLE_TOTP'].includes(auth.assurance) && <div
              className="security-verified-layout"
            >
              <section
                className="auth-card security-primary"
                aria-label="현재 인증과 재인증"
              >
                <VerifiedMfaContent
                  policy={auth.mfa.freshnessPolicy}
                  fresh={fresh}
                  recoveryCodesRemaining={mfa.security?.recoveryCodesRemaining}
                >
                  <PasswordForm
                    title="중요 작업 재인증"
                    codeRequired
                    disabled={disabled}
                    onSubmit={async (password, otp) => {
                      await controller.action('reauth', { password, code: otp });
                    }}
                  />
                </VerifiedMfaContent>
              </section>
              <aside
                className="auth-card security-tools"
                aria-label="인증 기기와 복구 코드 관리"
              >
                <div className="workflow-card-heading">
                  <h2>보안 관리</h2>
                  <p>필요한 작업을 선택해 설정을 펼치세요.</p>
                </div>
                <SecurityOperation
                  title="인증 기기 교체"
                  description="새 기기를 확정할 때 기존 기기와 옛 복구 코드가 무효화됩니다."
                >
                  <p
                    className="auth-help"
                  >기존 기기는 새 기기를 확정할 때 해제됩니다. 확정하면 옛 복구 코드와 다른 세션도 무효화됩니다. MFA를 상시 끄는 기능은 제공하지 않습니다.</p>
                  {fresh
                    ? <PasswordForm
                      title="새 기기 등록 시작"
                      disabled={disabled}
                      onSubmit={async (password) => {
                        await controller.action('enrollment/start', { password });
                      }}
                    />
                    : <p className="auth-help">먼저 중요 작업 재인증을 완료하세요.</p>}
                </SecurityOperation>
                <SecurityOperation
                  title="복구 코드 재발급"
                  description="인증 기기는 유지하고 새 일회용 코드를 발급합니다."
                >
                  <p
                    className="auth-help"
                  >옛 복구 코드 10개를 모두 무효화하고 새 코드 10개를 한 번 표시합니다. 인증 기기는 유지합니다.</p>
                  <Button
                    disabled={disabled || !fresh}
                    onClick={() => {
                      void controller.action('recovery-codes/rotate').then((ok) => {
                        if (ok) navigate('/security/recovery-codes');
                      });
                    }}
                  >복구 코드 새로 발급</Button>
                </SecurityOperation>
              </aside>
            </div>}
            {auth?.mfa.factorState === 'RECOVERY_REQUIRED' && auth.assurance !== 'RECOVERY_ONLY' && <Feedback
              tone="warning"
              title="인증 기기 복구가 필요합니다"
              description="비밀번호만으로 새 기기를 등록할 수 없습니다. 미사용 복구 코드 또는 소유자 승인 grant로 복구를 시작하세요."
            />}
          </>}
      <p className="security-help">
        <Link to="/security/mfa/recover">기기를 잃었거나 인증할 수 없나요? 복구하기</Link>
      </p>
    </div>
  </Page>;
}

export function RecoveryCodesPage() {
  const mfa = useMfa();
  const navigate = useNavigate();
  const controller = mfa.controller;
  useEffect(() => () => controller.clearCodes(), [controller]);
  return <Page title="일회용 복구 코드">
    {mfa.codes
      ? <section
        className="auth-card recovery-codes-card"
        aria-label="새 복구 코드 10개"
      >
        <ProcessSteps
          label="인증 앱 등록 절차"
          steps={['본인 확인', '인증 앱 연결', '복구 코드 보관']}
          current={2}
        />
        <div className="workflow-card-heading">
          <span className="workflow-symbol"><Icon
            name="shield"
            size={24}
          /></span>
          <h2>이 화면에서 한 번만 표시합니다</h2>
        </div>
        <p
          className="auth-help"
        >새 코드 10개를 본인만 접근할 수 있는 별도 안전한 장소에 직접 보관하세요. 각 코드는 한 번만 사용할 수 있습니다. 자동 다운로드·클립보드 복사는 하지 않습니다. 화면을 나가거나 새로고침하면 원문을 다시 조회할 수 없습니다.</p>
        <ol className="recovery-code-list">
          {mfa.codes.map((value, index) => <li key={index}>
            <code>
              {value}
            </code>
          </li>)}
        </ol>
        <Button onClick={() => {
          controller.clearCodes();
          navigate('/security/mfa', { replace: true });
        }}>안전하게 보관했습니다</Button>
      </section>
      : <Feedback
        title="표시할 새 복구 코드가 없습니다"
        description="원문은 다시 조회할 수 없습니다. 필요하면 인증 앱 추가 인증과 최근 재인증 후 새 코드를 발급하세요."
      >
        <LinkButton to="/security/mfa">보안 설정으로 이동</LinkButton>
      </Feedback>}
  </Page>;
}
export function MfaRecoverPage() {
  const session = useAuth();
  const mfa = useMfa();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'code' | 'grant'>('code');
  const [password, setPassword] = useState('');
  const [value, setValue] = useState('');
  useEffect(() => () => mfa.controller.clearEnrollment(), [mfa.controller]);
  useEffect(() => {
    setPassword('');
    setValue('');
  }, [session.auth, mode]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const current = password;
    const recovery = value;
    setPassword('');
    setValue('');
    const ok = mode === 'code'
      ? await mfa.controller.action('recover', { password: current, recoveryCode: recovery })
      : await mfa.controller.action('recover-offline', { password: current, grant: recovery });
    if (ok) navigate('/security/mfa', { replace: true });
  }
  return <Page title="인증 기기 복구">
    <div className="auth-card security-recovery-card">
      <Feedback
        tone="warning"
        title="복구 후에는 새 기기를 등록해야 합니다"
        description="복구는 관리 권한을 부여하지 않습니다. 성공하면 옛 인증 기기와 기존 세션을 차단하고 최대 10분 동안 새 기기 등록만 허용합니다. 비밀번호는 초기화하지 않습니다."
      />
      <section
        className="security-recovery-method"
        aria-label="복구 방법 선택"
      >
        <div
          className="workflow-card-heading"
        ><h2>복구 방법을 선택하세요</h2><p>본인 확인에 사용할 미사용 코드를 준비해 주세요.</p></div>
      <div
        className="mfa-mode"
        role="group"
        aria-label="복구 방법"
      >
        <Button
          className="button--secondary"
          aria-pressed={mode === 'code'}
          onClick={() => setMode('code')}
        >복구 코드 사용</Button>
        <Button
          className="button--secondary"
          aria-pressed={mode === 'grant'}
          onClick={() => setMode('grant')}
        >소유자 승인 grant 사용</Button>
      </div>
      {mode === 'grant'
        && <p
          className="auth-help"
        >복구 코드까지 분실했다면 프로젝트 소유자가 별도 경로로 신원을 확인하고 오프라인 Tool에서 직접 승인해야 합니다. 이 화면은 초기화를 승인하지 않습니다. 승인된 미사용 grant를 정해진 10분 기한 안에 제출하세요.</p>}
      <form
        className="auth-form"
        onSubmit={(event) => {
          void submit(event);
        }}
        aria-busy={mfa.busy}
      >
        <Input
          label="현재 비밀번호"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          disabled={mfa.busy || session.busy}
        />
        <Input
          label={mode === 'code' ? '미사용 복구 코드' : '소유자가 승인한 grant'}
          name={mode === 'code' ? 'recoveryCode' : 'grant'}
          type="password"
          autoComplete="off"
          required
          value={value}
          onChange={(event) => setValue(event.target.value)}
          disabled={mfa.busy || session.busy}
        />
        <Button
          type="submit"
          disabled={mfa.busy || session.busy}
        >
          {mfa.busy ? '복구 확인 중…' : '복구 후 새 기기 등록'}
        </Button>
        <p
          role="status"
          aria-live="polite"
          className="auth-help"
        >
          {mfa.message || '비밀번호·복구 코드는 자동으로 다시 제출하지 않습니다.'}
        </p>
      </form>
      </section>
      <LinkButton to="/security/mfa">추가 인증으로 돌아가기</LinkButton>
    </div>
  </Page>;
}
