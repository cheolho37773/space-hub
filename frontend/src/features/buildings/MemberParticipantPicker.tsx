import { useEffect, useId, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider.tsx';
import { AuthError } from '../auth/session.ts';
import { Button } from '../../shared/ui/Button.tsx';
import { duplicateNameNotice, guestFieldLimit, guestLabel, guestLimit, guestNotice, hasSameName, normalizeGuest, type GuestParticipant } from './guest-participants.ts';
import { participantMessage, searchParticipants, type MemberParticipant } from './member-participants.ts';

type Props = {
  selected: MemberParticipant[];
  onChange: (members: MemberParticipant[]) => void;
  guests: GuestParticipant[];
  onGuestsChange: (guests: GuestParticipant[]) => void;
  capacity: number;
  disabled: boolean;
};

export function MemberParticipantPicker({ selected, onChange, guests, onGuestsChange, capacity, disabled }: Props) {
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
  const [guestOpen, setGuestOpen] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [guestAffiliation, setGuestAffiliation] = useState('');
  const [guestError, setGuestError] = useState('');
  const [pending, setPending] = useState<{ member: MemberParticipant } | { guest: GuestParticipant } | null>(null);
  const guestNameInput = useRef<HTMLInputElement>(null);
  const total = selected.length + guests.length + 1;
  const organizerName = session.auth?.user?.name ?? '';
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
    setGuestOpen(false);
    setGuestName('');
    setGuestAffiliation('');
    setGuestError('');
    setPending(null);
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

  const names = () => [organizerName, ...selected.map(item => item.name), ...guests.map(item => item.name)].filter(Boolean);

  function addMember(member: MemberParticipant) {
    if (hasSameName(member.name, names())) setPending({ member });
    else onChange([...selected, member]);
  }

  function submitGuest() {
    const result = normalizeGuest(guestName, guestAffiliation);
    if ('error' in result) {
      setGuestError(result.error);
      guestNameInput.current?.focus();
      return;
    }
    if (guests.length >= guestLimit) {
      setGuestError('직접 입력 참석자는 최대 50명까지 추가할 수 있습니다.');
      return;
    }
    if (total >= capacity) {
      setGuestError('공간 정원을 초과해 추가할 수 없습니다.');
      return;
    }
    setGuestError('');
    if (hasSameName(result.guest.name, names())) setPending({ guest: result.guest });
    else commitGuest(result.guest);
  }

  function commitGuest(guest: GuestParticipant) {
    onGuestsChange([...guests, guest]);
    setGuestName('');
    setGuestAffiliation('');
    guestNameInput.current?.focus();
  }

  function confirmPending() {
    if (!pending) return;
    if ('member' in pending) onChange([...selected, pending.member]);
    else commitGuest(pending.guest);
    setPending(null);
  }

  return <section className="participant-picker" aria-labelledby={`${id}-heading`}>
    <h3 id={`${id}-heading`}>참석자 · 총 {total}명 / 정원 {capacity}명</h3>
    <p className="auth-help" id={`${id}-notice`}>직접 입력한 사람은 회원이 아니므로 예약 상세 접근 권한이 생기지 않습니다. 추가한 회원은 상담실 예약을 포함한 전체 예약 상세와 참석자 명단을 볼 수 있습니다. 별도 수락 없이 참석자로 등록됩니다.</p>
    <ul className="participant-picker__list" aria-label="선택한 참석자">
      <li><span>{session.auth?.user?.name ?? '본인'} · 예약자 (고정)</span></li>
      {selected.map(member => <li key={member.id}>
        <span>{member.name} · {member.department ?? '부서 미등록'} <span className="participant-badge">회원</span></span>
        <Button type="button" className="button--secondary" disabled={disabled} aria-label={`${member.name} 참석자 제거`} onClick={() => {
          onChange(selected.filter(item => item.id !== member.id));
          searchInput.current?.focus();
        }}>제거</Button>
      </li>)}
      {guests.map((guest, index) => <li key={`${index}-${guest.name}`}>
        <span>{guestLabel(guest)} <span className="participant-badge participant-badge--guest">직접 입력</span></span>
        <Button type="button" className="button--secondary" disabled={disabled} aria-label={`${guestLabel(guest)} 직접 입력 참석자 제거`} onClick={() => {
          onGuestsChange(guests.filter((_, position) => position !== index));
          searchInput.current?.focus();
        }}>제거</Button>
      </li>)}
    </ul>
    {total > capacity && <p role="alert" className="field-error">참석 인원이 공간 정원을 초과했습니다. 참석자를 제거해 주세요.</p>}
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
        <Button type="button" className="button--secondary" disabled={disabled || chosen || total >= capacity} aria-label={`${member.name} ${member.department ?? '부서 미등록'} 참석자 선택`} onClick={() => addMember(member)}>{chosen ? '선택됨' : '선택'}</Button>
      </li>;
    })}</ul>}
    {nextOffset !== null && !error && <Button type="button" disabled={disabled || loading} onClick={() => { invalidate(); setOffset(nextOffset); }}>회원 더 보기</Button>}
    <div className="participant-guest">
      {!guestOpen
        ? <Button type="button" className="button--secondary" disabled={disabled} aria-expanded="false" onClick={() => { setGuestOpen(true); window.setTimeout(() => guestNameInput.current?.focus(), 0); }}>찾는 사람이 없나요? 직접 입력</Button>
        : <div role="group" aria-labelledby={`${id}-guest-heading`}>
          <h4 id={`${id}-guest-heading`}>직접 입력 참석자</h4>
          <p className="auth-help" id={`${id}-guest-notice`}>{guestNotice}</p>
          <div className="field">
            <label htmlFor={`${id}-guest-name`}>이름 (필수)</label>
            <input ref={guestNameInput} id={`${id}-guest-name`} value={guestName} maxLength={guestFieldLimit} disabled={disabled} aria-describedby={`${id}-guest-notice`} aria-invalid={Boolean(guestError)} onChange={event => { setGuestName(event.target.value); setGuestError(''); setPending(null); }} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-guest-affiliation`}>소속 (선택)</label>
            <input id={`${id}-guest-affiliation`} value={guestAffiliation} maxLength={guestFieldLimit} disabled={disabled} onChange={event => { setGuestAffiliation(event.target.value); setGuestError(''); setPending(null); }} />
          </div>
          {guestError && <p role="alert" className="field-error">{guestError}</p>}
          {pending && <div role="alert" className="participant-guest__confirm">
            <p>{duplicateNameNotice}</p>
            <Button type="button" disabled={disabled} onClick={confirmPending}>그래도 추가</Button>
            <Button type="button" className="button--secondary" disabled={disabled} onClick={() => setPending(null)}>취소</Button>
          </div>}
          <div className="participant-guest__actions">
            <Button type="button" disabled={disabled || guests.length >= guestLimit} onClick={submitGuest}>직접 입력 추가</Button>
            <Button type="button" className="button--secondary" disabled={disabled} onClick={() => { setGuestOpen(false); setGuestError(''); setPending(null); }}>닫기</Button>
          </div>
        </div>}
    </div>
    {pending && 'member' in pending && !guestOpen && <div role="alert" className="participant-guest__confirm">
      <p>{duplicateNameNotice}</p>
      <Button type="button" disabled={disabled} onClick={confirmPending}>그래도 추가</Button>
      <Button type="button" className="button--secondary" disabled={disabled} onClick={() => setPending(null)}>취소</Button>
    </div>}
  </section>;
}
