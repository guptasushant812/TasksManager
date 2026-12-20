import { PublicLinkConfig, RecipientItem, SharingStats, TemporaryShareLinkItem } from '@/types/sharing';
import { getSessionToken, subscribeToSessionEvents } from '@/lib/sessionManager';

export interface SharingCacheEntry {
  publicLink: PublicLinkConfig | null;
  stats: SharingStats | null;
  recipients: RecipientItem[];
  temporaryLinks: TemporaryShareLinkItem[];
  cachedAt: number;
}

const SHARING_CACHE_TTL_MS = 20_000;
let sharingCache: SharingCacheEntry | null = null;
let sharingCacheToken: string | null = null;
let subscribed = false;

function ensureLockSubscription(): void {
  if (subscribed || typeof window === 'undefined') return;
  subscribed = true;
  subscribeToSessionEvents((type) => {
    if (type === 'lock') {
      clearSharingCache();
    }
  });
}

export function clearSharingCache(): void {
  sharingCache = null;
  sharingCacheToken = null;
}

export function invalidateSharingCache(): void {
  sharingCache = null;
}

export function getCachedSharingState(): SharingCacheEntry | null {
  ensureLockSubscription();
  const token = getSessionToken();
  if (!token || token !== sharingCacheToken || !sharingCache) {
    if (token !== sharingCacheToken) clearSharingCache();
    return null;
  }
  if (Date.now() - sharingCache.cachedAt > SHARING_CACHE_TTL_MS) {
    sharingCache = null;
    return null;
  }
  if (!Array.isArray(sharingCache.recipients) || !Array.isArray(sharingCache.temporaryLinks)) {
    sharingCache = null;
    return null;
  }
  return sharingCache;
}

export function setCachedSharingState(entry: Omit<SharingCacheEntry, 'cachedAt'>): void {
  ensureLockSubscription();
  const token = getSessionToken();
  if (!token) return;
  sharingCacheToken = token;
  sharingCache = {
    ...entry,
    recipients: Array.isArray(entry.recipients) ? entry.recipients : [],
    temporaryLinks: Array.isArray(entry.temporaryLinks) ? entry.temporaryLinks : [],
    cachedAt: Date.now(),
  };
}

export function updateCachedPublicLink(publicLink: PublicLinkConfig): void {
  if (!sharingCache) return;
  const token = getSessionToken();
  if (!token || token !== sharingCacheToken) return;
  sharingCache = {
    ...sharingCache,
    publicLink,
    cachedAt: Date.now(),
  };
}
