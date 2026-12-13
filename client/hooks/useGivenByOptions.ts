'use client';
import { useState, useEffect } from 'react';
import { STANDARD_GIVEN_BY_LIST, normalizeGivenBy } from '@/lib/normalizeGivenBy';
import { apiFetch } from '@/lib/api';

function cleanAndExtractEntities(list: string[]): string[] {
  const set = new Set<string>();
  for (const item of list) {
    if (!item || typeof item !== 'string') continue;
    const parts = item.split(/\s*(?:&|\band\b|,)\s*/i);
    for (const part of parts) {
      const normalized = normalizeGivenBy(part.trim());
      if (normalized && !normalized.includes('&') && !normalized.includes(',')) {
        set.add(normalized);
      }
    }
  }
  return Array.from(set).sort((a, b) => a.localeCompare(b));
}

const GIVEN_BY_CACHE_TTL_MS = 60_000;
let cachedOptions: string[] | null = null;
let cachedAt = 0;
let inFlightGivenBy: Promise<string[] | null> | null = null;

async function loadGivenByOptions(): Promise<string[] | null> {
  if (cachedOptions && Date.now() - cachedAt < GIVEN_BY_CACHE_TTL_MS) {
    return cachedOptions;
  }
  if (!inFlightGivenBy) {
    inFlightGivenBy = apiFetch<{ success: boolean; data: string[] }>('/api/tasks/given-by')
      .then((res) => {
        if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
          cachedOptions = cleanAndExtractEntities(res.data);
          cachedAt = Date.now();
          return cachedOptions;
        }
        return null;
      })
      .catch(() => null)
      .finally(() => {
        inFlightGivenBy = null;
      });
  }
  return inFlightGivenBy;
}

export function useGivenByOptions(): string[] {
  const [options, setOptions] = useState<string[]>(() =>
    cachedOptions ?? cleanAndExtractEntities([...STANDARD_GIVEN_BY_LIST])
  );

  useEffect(() => {
    if (cachedOptions && Date.now() - cachedAt < GIVEN_BY_CACHE_TTL_MS) {
      setOptions(cachedOptions);
      return;
    }

    let mounted = true;
    loadGivenByOptions().then((loaded) => {
      if (mounted && loaded) {
        setOptions(loaded);
      }
    });

    return () => {
      mounted = false;
    };
  }, []);

  return options;
}
