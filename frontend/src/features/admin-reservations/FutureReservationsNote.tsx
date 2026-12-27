import { Link } from 'react-router';
import { futureReservationNote, type ReservationFilters } from './reservations.ts';

/** Shows the number of upcoming confirmed reservations affected by a deactivation or suspension. No automatic cancellation. */
export function FutureReservationsNote({ count, filters, subject = '향후 확정 예약' }: {
  count: unknown;
  filters: Partial<ReservationFilters>;
  subject?: string;
}) {
  const note = futureReservationNote(count, filters);
  if (!note) return null;
  return <p className="panel future-reservations" role="note">
    {subject} <strong>{note.count}건</strong> · 자동 취소되지 않습니다.{' '}
    {note.count > 0 && <Link to={note.href}>예약 관리에서 보기</Link>}
  </p>;
}
