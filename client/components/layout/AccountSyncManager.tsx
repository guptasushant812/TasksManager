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

const PREFS_SYNC_COOLDOWN_MS = 60_000;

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

    const triggerSync = (force = false) => {
      if (!isSessionActive()) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      const now = Date.now();
      if (!force && now - lastSyncAtRef.current < PREFS_SYNC_COOLDOWN_MS) return;
      lastSyncAtRef.current = now;
      void syncAccountPreferencesFromServer();
    };

    if (isSessionActive()) {
      triggerSync(true);
    }

    const unsubscribeSession = subscribeToSessionEvents((type) => {
      if (type === 'unlock') {
        triggerSync(true);
      }
    });

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        triggerSync(false);
      }
    };

    const handleOnline = () => {
      triggerSync(true);
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      unsubscribeSession();
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [pathname]);

  return null;
}
