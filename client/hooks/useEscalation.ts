'use client';
import { useState, useCallback, useEffect } from 'react';
import { apiFetch } from '@/lib/api';
import { EscalationSettings } from '@/types/escalation';
import { getSessionToken, subscribeToSessionEvents } from '@/lib/sessionManager';

const CACHE_TTL_MS = 60_000;
let cachedEscalation: EscalationSettings | null = null;
let cachedEscalationAt = 0;
let cachedEscalationToken: string | null = null;

function readEscalationCache(): EscalationSettings | null {
  const token = getSessionToken();
  if (!token || token !== cachedEscalationToken) {
    cachedEscalation = null;
    cachedEscalationToken = null;
    return null;
  }
  if (cachedEscalation && Date.now() - cachedEscalationAt < CACHE_TTL_MS) {
    return cachedEscalation;
  }
  return null;
}

function writeEscalationCache(data: EscalationSettings): void {
  const token = getSessionToken();
  if (!token) return;
  cachedEscalation = data;
  cachedEscalationAt = Date.now();
  cachedEscalationToken = token;
}

export function useEscalation() {
  const [settings, setSettings] = useState<EscalationSettings | null>(() => readEscalationCache());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchSettings = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<EscalationSettings>('/api/escalations', { silent });
      writeEscalationCache(res);
      setSettings(res);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to load escalation settings');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const updateSettings = useCallback(async (data: Partial<EscalationSettings>) => {
    try {
      const res = await apiFetch<EscalationSettings>('/api/escalations', {
        method: 'PUT',
        body: data,
      });
      writeEscalationCache(res);
      setSettings(res);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update escalation settings');
      throw err;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        cachedEscalation = null;
        cachedEscalationToken = null;
        setSettings(null);
      }
    });
    const cached = readEscalationCache();
    if (cached) {
      setSettings(cached);
      void fetchSettings(true);
    } else {
      void fetchSettings(false);
    }
    return unsubscribe;
  }, [fetchSettings]);

  return { settings, loading, error, updateSettings, fetchSettings };
}
