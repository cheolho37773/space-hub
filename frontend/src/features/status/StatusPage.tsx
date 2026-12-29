import { useCallback, useEffect, useRef, useState } from 'react';
import { checkHealth } from '../../shared/api/health.ts';
import type { HealthResult } from '../../shared/api/health.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { Feedback, StatusBadge } from '../../shared/ui/Feedback.tsx';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { IconName } from '../../shared/ui/Icon.tsx';
import type { Tone } from '../../shared/ui/Feedback.tsx';

const statusCopy = {
  ready: { title: '서비스가 정상입니다', description: 'API 서버와 데이터베이스에 연결되었습니다.' },
  'not-ready': { title: '데이터베이스가 준비되지 않았습니다', description: 'API 서버에 연결되었습니다. 잠시 후 다시 확인해 주세요.' },
  connection: { title: '서비스 연결을 확인할 수 없습니다', description: '연결을 확인한 후 다시 시도해 주세요.' },
  timeout: { title: '응답 시간이 초과되었습니다', description: '서버에서 응답을 받는 데 시간이 오래 걸립니다. 다시 확인해 주세요.' },
  invalid: { title: '서비스 응답 형식을 확인할 수 없습니다', description: '상태를 확인하는 데 필요한 응답을 받지 못했습니다. 다시 확인해 주세요.' },
};

const timeFormat = new Intl.DateTimeFormat('ko-KR', {
  year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

function useServiceStatus() {
  const active = useRef<AbortController | null>(null);
  const [result, setResult] = useState<HealthResult | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);

  const check = useCallback(
    async () => {
      if (active.current) return;

      const controller = new AbortController();
      active.current = controller;
      setResult(null);

      try {
        const next = await checkHealth({ signal: controller.signal });
        if (!controller.signal.aborted && active.current === controller) {
          setResult(next);
          setCheckedAt(new Date());
        }
      } catch {
        // Leaving the route aborts its request.
      } finally {
        if (active.current === controller) active.current = null;
      }
    },
    []
  );

  useEffect(() => {
    void check();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, [check]);

  return { result, checkedAt, check };
}

function ServiceCard({
  name,
  detail,
  tone,
  status,
  icon,
}: {
  name: string;
  detail: string;
  tone: Tone;
  status: string;
  icon: IconName;
}) {
  return (
    <section className="service-card diagnostic-service-card">
      <div className="diagnostic-service-heading">
        <span className="diagnostic-service-icon">
          <Icon name={icon} size={25} />
        </span>
        <div>
          <h2>{name}</h2>
          <p>{detail}</p>
        </div>
      </div>
      <StatusBadge tone={tone}>
        {status}
      </StatusBadge>
    </section>
  );
}

export function StatusPage() {
  const { result, checkedAt, check } = useServiceStatus();
  const connected = result && (
    result.kind === 'ready' || result.kind === 'not-ready' || result.apiConnected
  );
  const apiStatus = connected ? '연결됨' : result ? '확인되지 않음' : '확인 중';
  const dbStatus = result?.kind === 'ready'
    ? '준비 완료'
    : result?.kind === 'not-ready' ? '준비 안 됨'
      : result ? '확인되지 않음' : '확인 중';

  const tone = result?.kind === 'ready'
    ? 'success'
    : result?.kind === 'not-ready' ? 'warning'
      : result ? 'error' : 'neutral';
  const copy = result ? statusCopy[result.kind]
    : { title: '확인 중', description: 'API 서버와 데이터베이스의 연결을 확인하고 있습니다.' };
  const id = result && 'requestId' in result ? result.requestId : undefined;

  return (
    <div className="page diagnostic-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">서비스 연결</p>
          <h1>서비스 상태</h1>
          <p>API 서버와 데이터베이스의 연결 상태를 확인합니다.</p>
        </div>
        <Button
          className="button--secondary"
          aria-disabled={!result}
          onClick={() => {
            if (result) void check();
          }}
        >
          <span
            className="refresh-icon"
            aria-hidden="true"
          >↻</span>
          다시 확인
        </Button>
      </div>
      <div className="diagnostic-summary">
        <div className="diagnostic-summary-icon">
          <Icon name="activity" size={27} />
        </div>
        <div
          className="status-region"
          role="status"
          aria-atomic="true"
        >
          <Feedback
            title={copy.title}
            description={copy.description}
            tone={tone}
          >
            {id && <p className="request-id">요청 ID <code>
              {id}
            </code></p>}
          </Feedback>
        </div>
      </div>
      <div className="service-list">
        <ServiceCard
          name="API 서버"
          icon="activity"
          detail="웹 요청을 처리하는 서버"
          tone={connected ? 'success' : result ? 'error' : 'neutral'}
          status={apiStatus}
        />
        <ServiceCard
          name="데이터베이스"
          icon="database"
          detail="서비스 데이터에 대한 접근"
          tone={result?.kind === 'ready' ? 'success' : result?.kind === 'not-ready' ? 'warning' : 'neutral'}
          status={dbStatus}
        />
      </div>
      <div className="diagnostic-footer">
        <p className="last-check">
          마지막 확인 <span>
            {checkedAt
              ? <time dateTime={checkedAt.toISOString()}>
                {timeFormat.format(checkedAt)}
              </time>
              : '확인 기록 없음'}
          </span>
        </p>
        <span>필요할 때 ‘다시 확인’으로 최신 상태를 확인하세요.</span>
      </div>
    </div>
  );
}
