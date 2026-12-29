'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '@/lib/api';
import {
  getCachedSharingState,
  invalidateSharingCache,
  setCachedSharingState,
  updateCachedPublicLink,
} from '@/lib/sharingCache';
import {
  PublicLinkConfig,
  RecipientItem,
  SharingConfigResponse,
  SharingStats,
  TemporaryShareLinkItem,
} from '@/types/sharing';

const SHARING_SYNC_CHANNEL = 'tasksmanager_sharing_sync';

export function broadcastSharingMutation(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('tasksmanagerSharingChanged'));
  if ('BroadcastChannel' in window) {
    try {
      const ch = new BroadcastChannel(SHARING_SYNC_CHANNEL);
      ch.postMessage({ type: 'SHARING_UPDATED', at: Date.now() });
      ch.close();
    } catch {}
  }
}

export function useSharingData() {
  const [loading, setLoading] = useState(() => !getCachedSharingState());
  const [error, setError] = useState<string | null>(null);
  const [existingMatch, setExistingMatch] = useState<RecipientItem | null>(null);
  const inFlightRef = useRef(false);
  const lastSyncAtRef = useRef(0);
  const lastSlicesRef = useRef({
    publicLink: '',
    stats: '',
    recipients: '',
    temporaryLinks: '',
  });

  const [publicLink, setPublicLink] = useState<PublicLinkConfig | null>(
    () => getCachedSharingState()?.publicLink ?? null
  );
  const [stats, setStats] = useState<SharingStats | null>(
    () => getCachedSharingState()?.stats ?? null
  );
  const [recipients, setRecipients] = useState<RecipientItem[]>(
    () => getCachedSharingState()?.recipients ?? []
  );
  const [temporaryLinks, setTemporaryLinks] = useState<TemporaryShareLinkItem[]>(
    () => getCachedSharingState()?.temporaryLinks ?? []
  );

  const loadAll = useCallback(async (invalidate = false, silent = false) => {
    if (inFlightRef.current && silent) return;
    inFlightRef.current = true;
    lastSyncAtRef.current = Date.now();
    if (invalidate) {
      invalidateSharingCache();
    }
    try {
      const [configRes, recRes, tempRes] = await Promise.all([
        apiFetch<SharingConfigResponse>('/api/sharing/config', { silent }),
        apiFetch<RecipientItem[]>('/api/sharing/recipients', { silent }),
        apiFetch<TemporaryShareLinkItem[]>('/api/sharing/temporary-links', { silent }),
      ]);
      if (!configRes || typeof configRes !== 'object' || !configRes.publicLink || !configRes.stats) {
        throw new Error('Received an invalid sharing configuration response.');
      }
      if (!Array.isArray(recRes) || !Array.isArray(tempRes)) {
        throw new Error('Received an invalid sharing access list response.');
      }
      const nextPub = JSON.stringify(configRes.publicLink);
      if (nextPub !== lastSlicesRef.current.publicLink) {
        lastSlicesRef.current.publicLink = nextPub;
        setPublicLink(configRes.publicLink);
      }
      const nextStats = JSON.stringify(configRes.stats);
      if (nextStats !== lastSlicesRef.current.stats) {
        lastSlicesRef.current.stats = nextStats;
        setStats(configRes.stats);
      }
      const nextRec = JSON.stringify(recRes);
      if (nextRec !== lastSlicesRef.current.recipients) {
        lastSlicesRef.current.recipients = nextRec;
        setRecipients(recRes);
      }
      const nextTemp = JSON.stringify(tempRes);
      if (nextTemp !== lastSlicesRef.current.temporaryLinks) {
        lastSlicesRef.current.temporaryLinks = nextTemp;
        setTemporaryLinks(tempRes);
      }
      setCachedSharingState({
        publicLink: configRes.publicLink,
        stats: configRes.stats,
        recipients: recRes,
        temporaryLinks: tempRes,
      });
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load sharing settings.');
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll(false, false);

    const handleSync = () => {
      void loadAll(true, true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastSyncAtRef.current < 1500) return;
        lastSyncAtRef.current = now;
        void loadAll(false, true);
      }
    };

    window.addEventListener('tasksmanagerSharingChanged', handleSync);
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);

    let channel: BroadcastChannel | null = null;
    if ('BroadcastChannel' in window) {
      try {
        channel = new BroadcastChannel(SHARING_SYNC_CHANNEL);
        channel.addEventListener('message', handleSync);
      } catch {}
    }

    return () => {
      window.removeEventListener('tasksmanagerSharingChanged', handleSync);
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
      channel?.removeEventListener('message', handleSync);
      channel?.close();
    };
  }, [loadAll]);

  const refreshAfterMutation = useCallback(async () => {
    await loadAll(true, false);
    broadcastSharingMutation();
  }, [loadAll]);

  const handlePublicUpdated = useCallback((updated: PublicLinkConfig) => {
    setPublicLink(updated);
    updateCachedPublicLink(updated);
    broadcastSharingMutation();
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setExistingMatch(null);
  }, []);

  const reportError = useCallback((msg: string, match?: RecipientItem | null) => {
    setError(msg);
    setExistingMatch(match || null);
  }, []);

  return {
    loading,
    error,
    existingMatch,
    publicLink,
    stats,
    recipients,
    temporaryLinks,
    loadAll,
    refreshAfterMutation,
    handlePublicUpdated,
    clearError,
    reportError,
  };
}
