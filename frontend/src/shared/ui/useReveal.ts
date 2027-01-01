import { useEffect, useRef } from 'react';

// Lists stack above their detail on narrow screens, so a choice must bring the detail into view.
export function useReveal<T extends HTMLElement>(key: string | null | undefined) {
  const node = useRef<T>(null);

  useEffect(() => {
    if (key && window.matchMedia('(max-width: 1100px)').matches) node.current?.scrollIntoView({ block: 'start' });
  }, [key]);

  return node;
}
