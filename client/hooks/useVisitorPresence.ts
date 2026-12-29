'use client';

import { useEffect, useRef } from 'react';
import { BASE_URL } from '@/lib/api';

const HEARTBEAT_THROTTLE_MS = 20_000;

interface UseVisitorPresenceOptions {
  enabled: boolean;
  heartbeatPath: string;
  inactivePath: string;
}

export function useVisitorPresence({
  enabled,
  heartbeatPath,
  inactivePath,
}: UseVisitorPresenceOptions): void {
  const lastSentAtRef = useRef(0);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const clearTimer = () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const sendHeartbeat = () => {
      if (document.visibilityState !== 'visible') return;
      dirtyRef.current = false;
      lastSentAtRef.current = Date.now();
      fetch(`${BASE_URL}${heartbeatPath}`, {
        method: 'POST',
        credentials: 'include',
      }).catch(() => {});
    };

    const sendInactiveBeacon = () => {
      clearTimer();
      dirtyRef.current = false;
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(`${BASE_URL}${inactivePath}`);
      }
    };

    const scheduleOrSend = () => {
      if (document.visibilityState !== 'visible') return;
      dirtyRef.current = true;
      const elapsed = Date.now() - lastSentAtRef.current;
      if (elapsed >= HEARTBEAT_THROTTLE_MS) {
        clearTimer();
        sendHeartbeat();
        return;
      }
      if (timerRef.current === null) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          if (dirtyRef.current && document.visibilityState === 'visible') {
            sendHeartbeat();
          }
        }, HEARTBEAT_THROTTLE_MS - elapsed);
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        sendInactiveBeacon();
      } else if (document.visibilityState === 'visible') {
        scheduleOrSend();
      }
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'scroll',
      'wheel',
      'touchstart',
    ];
    for (const ev of events) {
      window.addEventListener(ev, scheduleOrSend, { passive: true });
    }
    window.addEventListener('pagehide', sendInactiveBeacon);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      clearTimer();
      for (const ev of events) {
        window.removeEventListener(ev, scheduleOrSend);
      }
      window.removeEventListener('pagehide', sendInactiveBeacon);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [enabled, heartbeatPath, inactivePath]);
}
