import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { participantMessage, searchParticipants, type MemberParticipant } from './member-participants.ts';

type Props = {
  selected: MemberParticipant[];
  onChange: (members: MemberParticipant[]) => void;
  capacity: number;
  disabled: boolean;
};

export function MemberParticipantPicker({ selected, onChange, capacity, disabled }: Props) {
  const session = useAuth();
  const id = useId();
  const searchInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const active = useRef<AbortController | null>(null);
  const [query, setQuery] = useState('');
  const [offset, setOffset] = useState(0);
  const [revision, setRevision] = useState(0);
  const [items, setItems] = useState<MemberParticipant[]>([]);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searched, setSearched] = useState(false);
  const userId = session.auth?.user?.id;
  const csrf = session.auth?.csrfToken;

  function invalidate() {
    generation.current += 1;
    active.current?.abort();
  }

  useEffect(() => {
    setQuery('');
    setItems([]);
    setOffset(0);
    setNextOffset(null);
    setError('');
    setSearched(false);
    return invalidate;
  }, [userId, csrf]);

  useEffect(() => {
    invalidate();
    const current = generation.current;
    const run = new AbortController();
    active.current = run;
    const trimmed = query.trim();
    if (!trimmed || trimmed.length > 100 || !csrf || disabled) {
      setLoading(false);
      return () => run.abort();
    }
    setLoading(true);
    setError('');
    const timer = window.setTimeout(() => {
      void searchParticipants(trimmed, offset, csrf, run.signal).then(page => {
        if (run.signal.aborted || current !== generation.current) return;
        setItems(previous => [...new Map([...(offset ? previous : []), ...page.items].map(item => [item.id, item])).values()]);
        setNextOffset(page.nextOffset);
        setSearched(true);
      }).catch(error => {
        if (run.signal.aborted || current !== generation.current) return;
        setError(participantMessage(error));
        if (error instanceof AuthError && [401, 403].includes(error.status)) void session.controller.refresh(true);
      }).finally(() => {
        if (!run.signal.aborted && current === generation.current) setLoading(false);
      });
    }, 300);
    return () => { window.clearTimeout(timer); run.abort(); };
  }, [query, offset, revision, csrf, disabled, session.controller]);

  return <section className="participant-picker" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>참석자 · 총 {selected.length + 1}명 / 정원 {capacity}명</h3>
    <p className="auth-help" id={`${id}-notice`}>추가한 회원은 상담실 예약을 포함한 전체 예약 상세와 참석자 명단을 볼 수 있습니다. 별도 수락 없이 참석자로 등록됩니다.</p>
    <ul className="participant-picker__list" aria-label="선택한 참석자">
      <li><span>{session.auth?.user?.name ?? '본인'} · 예약자 (고정)</span></li>
      {selected.map(member => <li key={member.id}>
        <span>{member.name} · {member.department ?? '부서 미등록'}</span>
        <Button type="button" className="button--secondary" disabled={disabled} aria-label={`${member.name} 참석자 제거`} onClick={() => {
          onChange(selected.filter(item => item.id !== member.id));
          searchInput.current?.focus();
        }}>제거</Button>
      </li>)}
    </ul>
    {selected.length + 1 > capacity && <p role="alert" className="field-error">참석 인원이 공간 정원을 초과했습니다. 참석자를 제거해 주세요.</p>}
    <div className="field">
      <label htmlFor={`${id}-query`}>회원 이름·부서 검색</label>
      <input ref={searchInput} id={`${id}-query`} value={query} maxLength={100} disabled={disabled} aria-describedby={`${id}-notice`} onChange={event => {
        invalidate();
        setQuery(event.target.value);
        setOffset(0);
        setItems([]);
        setNextOffset(null);
        setError('');
        setSearched(false);
      }} />
    </div>
    {loading && <p role="status">회원 검색 중…</p>}
    {error && <div role="alert"><p>{error}</p><Button type="button" disabled={disabled || loading} onClick={() => { invalidate(); setRevision(value => value + 1); }}>회원 검색 재시도</Button></div>}
    {!loading && !error && searched && items.length === 0 && <p role="status">검색 결과가 없습니다. 다른 이름이나 부서로 검색해 주세요.</p>}
    {items.length > 0 && <ul className="participant-picker__list" aria-label="회원 검색 결과">{items.filter(member => member.id !== userId).map(member => {
      const chosen = selected.some(item => item.id === member.id);
      return <li key={member.id}>
        <span>{member.name} · {member.department ?? '부서 미등록'}</span>
        <Button type="button" className="button--secondary" disabled={disabled || chosen || selected.length + 1 >= capacity} aria-label={`${member.name} ${member.department ?? '부서 미등록'} 참석자 선택`} onClick={() => onChange([...selected, member])}>{chosen ? '선택됨' : '선택'}</Button>
      </li>;
    })}</ul>}
    {nextOffset !== null && !error && <Button type="button" disabled={disabled || loading} onClick={() => { invalidate(); setOffset(nextOffset); }}>회원 더 보기</Button>}
  </section>;
}
