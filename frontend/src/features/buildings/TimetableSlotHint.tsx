import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { TimetableRow } from './timetable.ts';
import { slotHintPosition, timetableSlotHint, type SlotHint } from './timetable-slot-hint.ts';

type Hint = { key: string; spaceId: string; minute: number; x: number; y: number; content: SlotHint };
export function useTimetableSlotHint(date: string, version: string, clock: number) {
  const id = useId();
  const [hint, setHint] = useState<Hint | null>(null);
  const [position, setPosition] = useState<{ key: string; left: number; top: number } | null>(null);
  const node = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef('');
  const focusTarget = useRef<HTMLElement | null>(null);
  const dismiss = useCallback(() => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    pending.current = '';
    focusTarget.current = null;
    setHint(null);
  }, []);
  useEffect(() => { dismiss(); }, [date, version, clock, dismiss]);
  useEffect(() => {
    const onScroll = () => {
      // Let native keyboard focus finish auto-scrolling before measuring its anchor.
      if (timer.current !== null && focusTarget.current === document.activeElement) { setHint(null); return; }
      dismiss();
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') dismiss(); };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', dismiss);
    return () => {
      if (timer.current !== null) clearTimeout(timer.current);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [dismiss]);
  useLayoutEffect(() => {
    if (!hint || !node.current) return;
    const box = node.current.getBoundingClientRect();
    setPosition({ key: hint.key, ...slotHintPosition(hint.x, hint.y, box.width, box.height, window.innerWidth, window.innerHeight) });
  }, [hint]);
  function show(row: TimetableRow, minute: number, x: number, y: number, focus = false, target?: HTMLElement) {
    const key = `${date}:${row.space.id}:${minute}:${focus}`;
    if (pending.current === key) return;
    dismiss();
    pending.current = key;
    focusTarget.current = focus ? target ?? null : null;
    const display = () => {
      timer.current = null;
      if (focus && (!target?.isConnected || document.activeElement !== target)) return;
      const rect = focus ? target?.getBoundingClientRect() : null;
      focusTarget.current = null;
      setHint({ key, spaceId: row.space.id, minute, x: rect ? rect.left + rect.width / 2 : x, y: rect?.bottom ?? y, content: timetableSlotHint(row, date, minute) });
    };
    timer.current = setTimeout(display, 180);
  }
  const tooltip = hint && createPortal(<div ref={node} id={id} role="tooltip" className="timetable-slot-tooltip"
    style={{ left: position?.left ?? 0, top: position?.top ?? 0, visibility: position?.key === hint.key ? 'visible' : 'hidden' }}>
    <span>{hint.content.date}</span><strong>{hint.content.time}</strong>
    <span className={hint.content.available ? 'timetable-slot-tooltip__available' : ''}>{hint.content.status}</span>
  </div>, document.body);
  return { hint, tooltip, show, dismiss, describedBy: (spaceId: string, minute: number) => hint?.spaceId === spaceId && hint.minute === minute ? id : undefined };
}
