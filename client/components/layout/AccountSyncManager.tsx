'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import {
  applyThemeToDocument,
  getLocalTheme,
  subscribeToAccountPreferences,
  syncAccountPreferencesFromServer,
} from '@/lib/accountSync';
import { isSessionActive, subscribeToSessionEvents } from '@/lib/sessionManager';
import { isPublicAppPath } from '@/lib/appResumeState';

const PREFS_POLL_INTERVAL_MS = 15_000;

export default function AccountSyncManager() {
  const pathname = usePathname();
  const lastSyncAtRef = useRef(0);

  useEffect(() => {
    applyThemeToDocument(getLocalTheme());
    return subscribeToAccountPreferences(() => {
      applyThemeToDocument(getLocalTheme());
    });
  }, []);

  useEffect(() => {
    if (isPublicAppPath(pathname)) return;

    const triggerSync = () => {
      if (!isSessionActive()) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      if (now - lastSyncAtRef.current < 2000) return;
      lastSyncAtRef.current = now;
      void syncAccountPreferencesFromServer();
    };

    if (isSessionActive()) {
      void syncAccountPreferencesFromServer();
    }

    const unsubscribeSession = subscribeToSessionEvents((type) => {
      if (type === 'unlock') {
        void syncAccountPreferencesFromServer();
      }
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerSync();
      }
    };

    window.addEventListener('focus', triggerSync);
    window.addEventListener('online', triggerSync);
    document.addEventListener('visibilitychange', handleVisibility);

    const intervalId = window.setInterval(triggerSync, PREFS_POLL_INTERVAL_MS);

    return () => {
      unsubscribeSession();
      window.removeEventListener('focus', triggerSync);
      window.removeEventListener('online', triggerSync);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.clearInterval(intervalId);
    };
  }, [pathname]);

  return null;
}
