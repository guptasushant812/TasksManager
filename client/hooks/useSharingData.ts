'use client';
import { useCallback, useEffect, useState } from 'react';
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

export function useSharingData() {
  const [loading, setLoading] = useState(() => !getCachedSharingState());
  const [error, setError] = useState<string | null>(null);
  const [existingMatch, setExistingMatch] = useState<RecipientItem | null>(null);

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

  const loadAll = useCallback(async (invalidate = false) => {
    if (invalidate) {
      invalidateSharingCache();
    }
    try {
      const [configRes, recRes, tempRes] = await Promise.all([
        apiFetch<SharingConfigResponse>('/api/sharing/config'),
        apiFetch<RecipientItem[]>('/api/sharing/recipients'),
        apiFetch<TemporaryShareLinkItem[]>('/api/sharing/temporary-links'),
      ]);
      if (!configRes || typeof configRes !== 'object' || !configRes.publicLink || !configRes.stats) {
        throw new Error('Received an invalid sharing configuration response.');
      }
      if (!Array.isArray(recRes) || !Array.isArray(tempRes)) {
        throw new Error('Received an invalid sharing access list response.');
      }
      setPublicLink(configRes.publicLink);
      setStats(configRes.stats);
      setRecipients(recRes);
      setTemporaryLinks(tempRes);
      setCachedSharingState({
        publicLink: configRes.publicLink,
        stats: configRes.stats,
        recipients: recRes,
        temporaryLinks: tempRes,
      });
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sharing settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const refreshAfterMutation = useCallback(async () => {
    await loadAll(true);
  }, [loadAll]);

  const handlePublicUpdated = useCallback((updated: PublicLinkConfig) => {
    setPublicLink(updated);
    updateCachedPublicLink(updated);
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
