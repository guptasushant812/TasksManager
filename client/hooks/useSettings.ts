'use client';
import { useState, useCallback, useEffect } from 'react';
import { apiFetch } from '@/lib/api';
import { getSessionToken, subscribeToSessionEvents } from '@/lib/sessionManager';

export interface Settings {
  isPublicShareEnabled: boolean;
  publicShareToken: string;
}

const CACHE_TTL_MS = 60_000;
let cachedSettings: Settings | null = null;
let cachedSettingsAt = 0;
let cachedSettingsToken: string | null = null;

function readSettingsCache(): Settings | null {
  const token = getSessionToken();
  if (!token || token !== cachedSettingsToken) {
    cachedSettings = null;
    cachedSettingsToken = null;
    return null;
  }
  if (cachedSettings && Date.now() - cachedSettingsAt < CACHE_TTL_MS) {
    return cachedSettings;
  }
  return null;
}

function writeSettingsCache(data: Settings): void {
  const token = getSessionToken();
  if (!token) return;
  cachedSettings = data;
  cachedSettingsAt = Date.now();
  cachedSettingsToken = token;
}

export function useSettings() {
  const [settings, setSettings] = useState<Settings | null>(() => readSettingsCache());
  const [loading, setLoading] = useState(() => !readSettingsCache());
  const [error, setError] = useState<string | null>(null);

  const fetchSettings = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await apiFetch<Settings>('/api/settings', { silent });
      writeSettingsCache(data);
      setSettings(data);
      setError(null);
    } catch (err) {
      if (!silent) {
        setError(err instanceof Error ? err.message : 'Failed to fetch settings');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const toggleShare = async (enabled: boolean) => {
    try {
      const data = await apiFetch<Settings>('/api/settings', {
        method: 'PATCH',
        body: { isPublicShareEnabled: enabled },
      });
      writeSettingsCache(data);
      setSettings(data);
      return data;
    } catch (err) {
      console.error(err);
      throw err;
    }
  };

  const regenerateToken = async () => {
    try {
      const data = await apiFetch<Settings>('/api/settings/regenerate-token', {
        method: 'POST',
      });
      writeSettingsCache(data);
      setSettings(data);
      return data;
    } catch (err) {
      console.error(err);
      throw err;
    }
  };

  useEffect(() => {
    const unsubscribe = subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        cachedSettings = null;
        cachedSettingsToken = null;
        setSettings(null);
      }
    });
    const cached = readSettingsCache();
    if (cached) {
      setSettings(cached);
      setLoading(false);
      void fetchSettings(true);
    } else {
      void fetchSettings(false);
    }
    return unsubscribe;
  }, [fetchSettings]);

  return {
    settings,
    loading,
    error,
    toggleShare,
    regenerateToken,
  };
}
