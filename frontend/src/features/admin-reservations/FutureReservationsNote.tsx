import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { futureReservationNote, loadUpcomingCount, type ReservationFilters, type UpcomingScope } from './reservations.ts';

function Note({ count, filters, subject }: { count: number; filters: Partial<ReservationFilters>; subject: string }) {
  const note = futureReservationNote(count, filters);
  if (!note) return null;
  return <p className="panel future-reservations" role="note">
    {subject} <strong>{note.count}건</strong> · 자동 취소되지 않습니다.{' '}
    {note.count > 0 && <Link to={note.href}>예약 관리에서 보기</Link>}
  </p>;
}

/** Shows the number of upcoming confirmed reservations affected by a suspension (count comes from the member detail). */
export function FutureReservationsNote({ count, filters, scope, subject = '향후 확정 예약' }: {
  count?: unknown;
  filters: Partial<ReservationFilters>;
  scope?: UpcomingScope;
  subject?: string;
}) {
  if (scope) return <ScopedNote scope={scope} filters={filters} subject={subject} />;
  return Number.isSafeInteger(count) ? <Note count={count as number} filters={filters} subject={subject} /> : null;
}

/** Loads the count when the deactivation confirmation opens. A failure hides the count and never blocks the action. */
function ScopedNote({ scope, filters, subject }: { scope: UpcomingScope; filters: Partial<ReservationFilters>; subject: string }) {
  const [count, setCount] = useState<number | null>(null);
  const { buildingId, floorId, spaceId } = scope;
  useEffect(() => {
    const controller = new AbortController();
    setCount(null);
    loadUpcomingCount({ buildingId, floorId, spaceId }, controller.signal)
      .then(setCount)
      .catch(() => { if (!controller.signal.aborted) setCount(null); });
    return () => controller.abort();
  }, [buildingId, floorId, spaceId]);
  return count === null ? null : <Note count={count} filters={filters} subject={subject} />;
}
