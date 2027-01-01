import { useEffect, useRef, useState } from 'react';
import { authResponse } from '../auth/session.ts';
import { discoveryRequest, type DiscoverySpace } from '../buildings/discovery.ts';
import { parsePhotos } from '../buildings/photos.ts';

const AT_ONCE = 3;
let running = 0;
const waiting: (() => void)[] = [];

// A long list must not ask for every photo at the same time.
async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= AT_ONCE) await new Promise<void>(resolve => { waiting.push(resolve); });
  running += 1;
  try {
    return await work();
  } finally {
    running -= 1;
    waiting.shift()?.();
  }
}

async function loadCover(space: DiscoverySpace, signal: AbortSignal): Promise<Blob | null> {
  signal.throwIfAborted();
  const prefix = `/api/buildings/${space.buildingId}/floors/${space.floorId}/spaces/${space.id}`;
  const cover = parsePhotos(await discoveryRequest(`${prefix}/photos`, signal), prefix, false).photos[0];
  if (!cover) return null;
  const response = await authResponse((_path, init) => fetch(cover.contentUrl, init), '', { signal });
  if (response.headers.get('Content-Type')?.split(';')[0] !== 'image/webp') throw new Error('Invalid photo content');
  return response.blob();
}

// The first photo of a space once it scrolls into view, or its seats when there is none.
export function SpaceCover({ space }: { space: DiscoverySpace }) {
  const node = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState('');

  useEffect(() => {
    if (!node.current || visible) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    }, { rootMargin: '200px' });
    observer.observe(node.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const run = new AbortController();
    let created = '';
    // Photos are decoration here, so a failure simply leaves the seats.
    inTurn(() => loadCover(space, run.signal)).then(blob => {
      if (!blob || run.signal.aborted) return;
      created = URL.createObjectURL(blob);
      setUrl(created);
    }).catch(() => undefined);
    return () => {
      run.abort();
      setUrl('');
      if (created) URL.revokeObjectURL(created);
    };
  }, [visible, space.id]);

  return <div className="space-cover" ref={node}>
    {url
      ? <img src={url} alt={`${space.name} 사진`} />
      : <div className="space-cover__seats" aria-hidden="true">{Array.from({ length: Math.min(space.capacity, 24) }, (_, index) => <i key={index} />)}</div>}
  </div>;
}
