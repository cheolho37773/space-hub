import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { SessionController } from './session.ts';

const AuthContext = createContext<SessionController | null>(null);
export function AuthProvider({ children }: { children: ReactNode }) {
  const channelRef = useRef<BroadcastChannel | null>(null);
  const [controller] = useState(() => new SessionController(fetch, () => {
    channelRef.current?.postMessage('changed');
  }));
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  useEffect(
    () => {
      void controller.refresh(true);
      const onFocus = () => {
        if (document.visibilityState === 'visible') void controller.revalidateInBackground();
      };
      const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('space-hub-auth') : null;
      channelRef.current = channel;
      if (channel) channel.onmessage = (event: MessageEvent<unknown>) => {
        if (event.data === 'changed') void controller.refresh(true);
      };
      window.addEventListener('focus', onFocus);
      document.addEventListener('visibilitychange', onFocus);
      return () => {
        controller.dispose();
        window.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onFocus);
        channel?.close();
        channelRef.current = null;
      };
    },
    [controller]
  );
  useEffect(
    () => {
      if (!view.auth?.session) return;
      let timer: number;
      const schedule = () => {
        window.clearTimeout(timer);
        const deadline = controller.getSessionDeadline();
        if (deadline === null) return;
        timer = window.setTimeout(() => {
          const latest = controller.getSessionDeadline();
          if (latest !== null && latest > Date.now()) schedule();
          else void controller.refresh();
        }, Math.max(0, Math.min(deadline - Date.now() + 50, 2_147_483_647)));
      };
      const unsubscribe = controller.subscribeDeadline(schedule);
      schedule();
      return () => { window.clearTimeout(timer); unsubscribe(); };
    },
    [controller, view.auth]
  );
  return <AuthContext.Provider value={controller}>
    {children}
  </AuthContext.Provider>;
}
export function useAuth() {
  const controller = useContext(AuthContext);
  if (!controller) throw new Error('Authentication provider required');
  const view = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  return { ...view, controller };
}
