import { useEffect, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { Button } from '../../shared/ui/Button.tsx';
import { buildingReasonError } from './buildings.ts';
import { isFresh } from '../membership/review.ts';
import { ActivationController, activationCounts } from './activation.ts';
import type { ActivationTarget } from './activation.ts';

export function ActivationForm({ buildingId, target, active, onCancel, onDone }: {
  buildingId: string;
  target: ActivationTarget;
  active: boolean;
  onCancel: () => void;
  onDone: () => void;
}) {
  const label = target.kind === 'BUILDING' ? '전체 층 활성화' : '전체 공간 활성화';
  const session = useAuth();
  const [controller] = useState(() => new ActivationController(session.controller, buildingId, target, active));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const [reason, setReason] = useState('');
  const [, setClock] = useState(Date.now());
  const error = buildingReasonError(reason);
  const expired = !!view.preview && Date.parse(view.preview.expiresAt) <= Date.now();
  useEffect(() => () => controller.dispose(), [controller]);
  useEffect(() => {
    const until = view.preview?.expiresAt;
    if (!until) {
      return;
    }
    const timer = window.setTimeout(() => setClock(Date.now()), Math.max(0, Date.parse(until) - Date.now() + 10));
    return () => window.clearTimeout(timer);
  }, [view.preview?.expiresAt]);
  return <form
    className="auth-form resource-activation"
    aria-label={label}
    onSubmit={async (event) => {
      event.preventDefault();
      if (view.preview && !expired) {
        if (await controller.confirm()) {
          onDone();
        }
      } else {
        await controller.preview(reason);
      }
    }}
  >
    <h4>{label}</h4>
    <p>{target.kind === 'BUILDING'
      ? '모든 층과 소속 공간을 활성화하며 개별 중지 대상도 포함합니다. 일부만 변경하려면 개별 동작을 이용해 주세요.'
      : '이 층의 모든 공간을 활성화하며 개별 중지 대상도 포함합니다. 일부만 변경하려면 개별 동작을 이용해 주세요.'}</p>
    <label className="field"><span>{label} 사유</span>
      <textarea
        name="activationReason"
        required
        value={reason}
        disabled={view.busy || !!view.preview || view.uncertain}
        onChange={(event) => setReason(event.target.value)}
      />
    </label>
    <p className="auth-help">{[...reason.trim()].length}/500자</p>
    {view.message && <p role="alert">{view.message}</p>}
    {view.preview && <>
      <strong>{view.preview.target.name} · {label}</strong>
      <dl className="deletion-impact">
        {(Object.keys(activationCounts) as (keyof typeof activationCounts)[]).map((key) => <div key={key}><dt>{activationCounts[key]}</dt><dd>{view.preview!.impact[key]}개</dd></div>)}
      </dl>
      {view.preview.impact.floorsToActivate + view.preview.impact.spacesToActivate === 0 && <p>변경할 대상이 없습니다. 확정해도 상태는 바뀌지 않습니다.</p>}
      <p className="auth-help">확인 기한: {new Date(view.preview.expiresAt).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })}</p>
    </>}
    {expired && <p role="alert">확인 기한이 지났습니다. 영향을 다시 조회하고 재확인해 주세요.</p>}
    <div className="review-actions">
      <Button
        type="submit"
        disabled={view.busy || view.uncertain || !isFresh(session.auth) || !!error}
      >{view.preview && !expired ? `${label} 확정` : `${label} 영향 조회`}</Button>
      <Button
        className="button--secondary"
        disabled={view.busy}
        onClick={onCancel}
      >{label} 취소</Button>
      {view.uncertain && <Button onClick={onDone}>대상 목록 다시 확인</Button>}
    </div>
  </form>;
}
