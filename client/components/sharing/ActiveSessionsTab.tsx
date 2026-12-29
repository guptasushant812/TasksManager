'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Globe,
  Laptop,
  LogOut,
  MapPin,
  Monitor,
  RefreshCw,
  Shield,
  Smartphone,
  Tablet,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, BASE_URL } from '@/lib/api';
import { getPasswordUpdatedAt, getSessionToken } from '@/lib/sessionManager';
import { showSuccessToast } from '@/lib/toast';
import { broadcastSharingMutation } from '@/hooks/useSharingData';
import { OwnerSessionItem, SharedSessionItem } from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import ShareStatusBadge from './ShareStatusBadge';

interface ActiveSessionsTabProps {
  onRefreshAll: () => Promise<void>;
  onError: (msg: string) => void;
}

function formatBrowserOs(browser?: string, os?: string): string {
  const b = browser && browser !== 'Unknown Browser' ? browser : null;
  const o = os && os !== 'Unknown OS' ? os : null;
  if (b && o) return `${b} on ${o}`;
  if (b) return b;
  if (o) return o;
  return 'Browser details unavailable';
}

function formatIp(ip?: string | null): string | null {
  if (!ip || ip === 'unknown' || ip === '127.0.0.1') return null;
  return ip;
}

function DeviceTypeIcon({ device }: { device?: string }) {
  const d = (device || '').toLowerCase();
  if (d === 'mobile') return <Smartphone size={13} aria-hidden="true" />;
  if (d === 'tablet') return <Tablet size={13} aria-hidden="true" />;
  return <Monitor size={13} aria-hidden="true" />;
}

function OsIcon({ os }: { os?: string }) {
  const lower = (os || '').toLowerCase();
  if (lower.includes('windows')) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M3 5.5L10.5 4.4V11.5H3V5.5ZM11.5 4.2L21 2.8V11.5H11.5V4.2ZM3 12.5H10.5V19.6L3 18.5V12.5ZM11.5 12.5H21V21.2L11.5 19.8V12.5Z" />
      </svg>
    );
  }
  if (lower.includes('mac') || lower.includes('ios')) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16.365 1.43c0 1.14-.493 2.27-1.177 3.08-.744.9-1.99 1.57-2.987 1.57-.12 0-.23-.02-.3-.03-.01-.06-.04-.22-.04-.39 0-1.15.572-2.27 1.206-2.98.804-.94 2.142-1.64 3.248-1.68.03.13.05.28.05.43zm4.565 15.71c-.03.07-.463 1.58-1.518 3.12-.945 1.34-1.94 2.71-3.43 2.71-1.517 0-1.9-.88-3.63-.88-1.698 0-2.302.91-3.67.91-1.377 0-2.332-1.26-3.428-2.8-1.287-1.82-2.323-4.63-2.323-7.28 0-4.28 2.797-6.55 5.552-6.55 1.448 0 2.675.95 3.6.95.865 0 2.222-1.01 3.902-1.01.613 0 2.886.06 4.374 2.19-.13.09-2.383 1.37-2.383 4.19 0 3.26 2.854 4.42 2.955 4.45z" />
      </svg>
    );
  }
  if (lower.includes('android')) {
    return (
      <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M17.6 9.48l1.84-3.18c.16-.31.04-.69-.26-.85-.29-.15-.65-.06-.83.22l-1.88 3.24a11.46 11.46 0 00-8.94 0L5.65 5.67c-.19-.29-.58-.38-.87-.2-.28.18-.37.54-.22.83L6.4 9.48A10.78 10.78 0 001 18h22a10.78 10.78 0 00-5.4-8.52zM7 15.25a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5zm10 0a1.25 1.25 0 110-2.5 1.25 1.25 0 010 2.5z" />
      </svg>
    );
  }
  return <Laptop size={13} aria-hidden="true" />;
}

const PRESENCE_ACTIVE_THRESHOLD_MS = 45_000;

function isSessionCurrentlyLive(lastRaw?: string | null, nowMs: number = Date.now()): boolean {
  if (!lastRaw) return false;
  const t = new Date(lastRaw).getTime();
  if (Number.isNaN(t)) return false;
  return nowMs - t <= PRESENCE_ACTIVE_THRESHOLD_MS;
}

function getTimestampMs(raw?: string | null): number {
  if (!raw) return 0;
  const t = new Date(raw).getTime();
  return Number.isNaN(t) ? 0 : t;
}

function sortSessionsByActivity(sessions: SharedSessionItem[], nowMs: number): SharedSessionItem[] {
  return [...sessions].sort((a, b) => {
    const aLive = isSessionCurrentlyLive(a.lastActiveAt, nowMs);
    const bLive = isSessionCurrentlyLive(b.lastActiveAt, nowMs);
    if (aLive !== bLive) return aLive ? -1 : 1;

    const aLast = getTimestampMs(a.lastActiveAt) || getTimestampMs(a.firstLoginAt || a.createdAt);
    const bLast = getTimestampMs(b.lastActiveAt) || getTimestampMs(b.firstLoginAt || b.createdAt);
    if (bLast !== aLast) return bLast - aLast;

    return getTimestampMs(b.firstLoginAt || b.createdAt) - getTimestampMs(a.firstLoginAt || a.createdAt);
  });
}

function formatRelativeTime(raw?: string | null, nowMs: number = Date.now()): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  const diffSec = Math.max(0, Math.floor((nowMs - d.getTime()) / 1000));
  if (diffSec < 60) return 'Active just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Active ${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `Active ${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `Active ${diffDays}d ago`;
}

function formatShortIST(raw?: string | null): string | null {
  if (!raw) return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  }).format(d);
}

function SessionMetaLine({
  browserOs,
  device,
  ip,
  location,
  firstRaw,
  lastRaw,
  firstTooltip,
  lastTooltip,
  firstLabel,
  nowMs,
}: {
  browserOs?: string;
  device?: string;
  ip?: string | null;
  location?: string | null;
  firstRaw?: string | null;
  lastRaw?: string | null;
  firstTooltip?: string | null;
  lastTooltip?: string | null;
  firstLabel: string;
  nowMs: number;
}) {
  const relativeLast = formatRelativeTime(lastRaw, nowMs);
  const shortFirst = formatShortIST(firstRaw);

  return (
    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, color: 'var(--text-secondary)' }}>
        <DeviceTypeIcon device={device} />
        <span>{browserOs ? `${browserOs} (${device || 'Desktop'})` : device || 'Desktop'}</span>
      </span>
      {location && (
        <>
          <span aria-hidden="true">·</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MapPin size={12} aria-hidden="true" />
            <span>{location}</span>
          </span>
        </>
      )}
      {ip && (
        <>
          <span aria-hidden="true">·</span>
          <span>{ip}</span>
        </>
      )}
      {relativeLast && (
        <>
          <span aria-hidden="true">·</span>
          <span title={lastTooltip || undefined} style={{ color: 'var(--text-secondary)' }}>
            {relativeLast}
          </span>
        </>
      )}
      {shortFirst && (
        <>
          <span aria-hidden="true">·</span>
          <span title={firstTooltip || undefined}>
            {firstLabel} {shortFirst}
          </span>
        </>
      )}
    </div>
  );
}

export default function ActiveSessionsTab({ onRefreshAll, onError }: ActiveSessionsTabProps) {
  const [ownerSessions, setOwnerSessions] = useState<OwnerSessionItem[]>([]);
  const [publicSessions, setPublicSessions] = useState<SharedSessionItem[]>([]);
  const [recipientSessions, setRecipientSessions] = useState<SharedSessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const lastSessionsRef = useRef({ owner: '', public: '', recipient: '' });
  const lastSyncAtRef = useRef(0);

  const [confirmState, setConfirmState] = useState<
    | { kind: 'revoke_owner'; session: OwnerSessionItem }
    | { kind: 'revoke_other_owners' }
    | { kind: 'revoke_shared'; session: SharedSessionItem }
    | { kind: 'block_shared'; session: SharedSessionItem }
    | null
  >(null);
  const [blockReason, setBlockReason] = useState('');

  const fetchSessions = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [ownerRes, sharedRes] = await Promise.all([
        apiFetch<{ sessions: OwnerSessionItem[] }>('/api/sharing/owner-sessions', { silent: true }),
        apiFetch<{ sessions: SharedSessionItem[] }>('/api/sharing/sessions?status=active', { silent: true }),
      ]);
      const nextOwner = ownerRes.sessions || [];
      const activeShared = (sharedRes.sessions || []).filter((s) => s.status === 'active');
      const nextPublic = activeShared
        .filter((s) => s.accessMethod === 'public_link')
        .sort((a, b) => getTimestampMs(b.lastActiveAt) - getTimestampMs(a.lastActiveAt));
      const nextRecipient = activeShared
        .filter((s) => s.accessMethod === 'private_recipient')
        .sort((a, b) => getTimestampMs(b.lastActiveAt) - getTimestampMs(a.lastActiveAt));

      const ownerJson = JSON.stringify(nextOwner);
      if (ownerJson !== lastSessionsRef.current.owner) {
        lastSessionsRef.current.owner = ownerJson;
        setOwnerSessions(nextOwner);
      }
      const pubJson = JSON.stringify(nextPublic);
      if (pubJson !== lastSessionsRef.current.public) {
        lastSessionsRef.current.public = pubJson;
        setPublicSessions(nextPublic);
      }
      const recJson = JSON.stringify(nextRecipient);
      if (recJson !== lastSessionsRef.current.recipient) {
        lastSessionsRef.current.recipient = recJson;
        setRecipientSessions(nextRecipient);
      }
    } catch (err) {
      if (!silent) {
        onError(err instanceof Error ? err.message : 'Failed to load active sessions.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    void fetchSessions(false);

    const silentSync = () => {
      const now = Date.now();
      if (now - lastSyncAtRef.current < 1500) return;
      lastSyncAtRef.current = now;
      void fetchSessions(true);
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        silentSync();
      }
    };

    const upsertSession = (incoming: SharedSessionItem) => {
      if (!incoming?._id) return;
      setNowMs(Date.now());
      if (incoming.status !== 'active') {
        setPublicSessions((prev) => prev.filter((s) => s._id !== incoming._id));
        setRecipientSessions((prev) => prev.filter((s) => s._id !== incoming._id));
        return;
      }
      if (incoming.accessMethod === 'public_link') {
        setPublicSessions((prev) => {
          const idx = prev.findIndex((s) => s._id === incoming._id);
          const next = idx === -1 ? [incoming, ...prev] : prev.map((s) => (s._id === incoming._id ? incoming : s));
          lastSessionsRef.current.public = JSON.stringify(next);
          return next;
        });
      } else if (incoming.accessMethod === 'private_recipient') {
        setRecipientSessions((prev) => {
          const idx = prev.findIndex((s) => s._id === incoming._id);
          const next = idx === -1 ? [incoming, ...prev] : prev.map((s) => (s._id === incoming._id ? incoming : s));
          lastSessionsRef.current.recipient = JSON.stringify(next);
          return next;
        });
      }
    };

    const removeSession = (sessionId: string) => {
      if (!sessionId) return;
      setPublicSessions((prev) => {
        const next = prev.filter((s) => s._id !== sessionId);
        lastSessionsRef.current.public = JSON.stringify(next);
        return next;
      });
      setRecipientSessions((prev) => {
        const next = prev.filter((s) => s._id !== sessionId);
        lastSessionsRef.current.recipient = JSON.stringify(next);
        return next;
      });
    };

    let cancelled = false;
    let fallbackPollId: number | null = null;
    let reconnectTimerId: number | null = null;
    let reconnectAttempt = 0;
    let streamController: AbortController | null = null;

    const startFallbackPolling = () => {
      if (fallbackPollId !== null) return;
      fallbackPollId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          setNowMs(Date.now());
          void fetchSessions(true);
        }
      }, 30_000);
    };

    const stopFallbackPolling = () => {
      if (fallbackPollId !== null) {
        window.clearInterval(fallbackPollId);
        fallbackPollId = null;
      }
    };

    const handleStreamEvent = (eventName: string, rawData: string) => {
      if (!rawData) return;
      try {
        if (eventName === 'shared_session_upserted') {
          const payload = JSON.parse(rawData) as { session?: SharedSessionItem };
          if (payload.session) upsertSession(payload.session);
        } else if (eventName === 'shared_session_removed') {
          const payload = JSON.parse(rawData) as { sessionId?: string };
          if (payload.sessionId) removeSession(payload.sessionId);
        } else if (eventName === 'owner_sessions_changed') {
          void apiFetch<{ sessions: OwnerSessionItem[] }>('/api/sharing/owner-sessions', { silent: true })
            .then((res) => {
              const nextOwner = res.sessions || [];
              lastSessionsRef.current.owner = JSON.stringify(nextOwner);
              setOwnerSessions(nextOwner);
            })
            .catch(() => {});
        }
      } catch {}
    };

    const connectStream = async () => {
      if (cancelled) return;
      streamController?.abort();
      const controller = new AbortController();
      streamController = controller;

      const sessionToken = getSessionToken();
      const passwordUpdatedAt = getPasswordUpdatedAt();

      try {
        const res = await fetch(`${BASE_URL}/api/sharing/sessions/stream`, {
          method: 'GET',
          headers: {
            Accept: 'text/event-stream',
            'x-requested-with': 'XMLHttpRequest',
            ...(sessionToken && { 'x-session-token': sessionToken }),
            ...(passwordUpdatedAt && { 'x-password-updated-at': passwordUpdatedAt }),
          },
          credentials: 'include',
          signal: controller.signal,
        });

        if (!res.ok || !res.body) {
          throw new Error(`Stream failed with status ${res.status}`);
        }

        reconnectAttempt = 0;
        stopFallbackPolling();

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!cancelled) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let boundary = buffer.indexOf('\n\n');
          while (boundary !== -1) {
            const rawBlock = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf('\n\n');

            if (!rawBlock.trim() || rawBlock.startsWith(':')) continue;
            let eventName = 'message';
            const dataLines: string[] = [];
            for (const line of rawBlock.split('\n')) {
              if (line.startsWith('event:')) {
                eventName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length > 0) {
              handleStreamEvent(eventName, dataLines.join('\n'));
            }
          }
        }
      } catch {
        if (cancelled || controller.signal.aborted) return;
        startFallbackPolling();
      }

      if (!cancelled && !controller.signal.aborted) {
        const delayMs = Math.min(30_000, 2000 * Math.pow(2, reconnectAttempt));
        reconnectAttempt += 1;
        reconnectTimerId = window.setTimeout(() => {
          void connectStream();
        }, delayMs);
      }
    };

    void connectStream();

    window.addEventListener('tasksmanagerSharingChanged', silentSync);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      cancelled = true;
      streamController?.abort();
      if (reconnectTimerId !== null) window.clearTimeout(reconnectTimerId);
      stopFallbackPolling();
      window.removeEventListener('tasksmanagerSharingChanged', silentSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchSessions]);

  // Schedule a single timer for the next live-to-inactive badge transition instead of polling.
  useEffect(() => {
    const allShared = [...publicSessions, ...recipientSessions];
    let nextDelay = Infinity;
    for (const s of allShared) {
      const last = getTimestampMs(s.lastActiveAt);
      if (!last) continue;
      const remaining = last + PRESENCE_ACTIVE_THRESHOLD_MS - nowMs;
      if (remaining > 0 && remaining < nextDelay) {
        nextDelay = remaining;
      }
    }
    if (!Number.isFinite(nextDelay)) return;
    const timer = window.setTimeout(() => {
      setNowMs(Date.now());
    }, Math.max(250, nextDelay + 250));
    return () => window.clearTimeout(timer);
  }, [publicSessions, recipientSessions, nowMs]);

  useEffect(() => {
    if (confirmState?.kind !== 'block_shared') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setConfirmState(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [confirmState, busy]);

  const handleConfirm = async () => {
    if (!confirmState || busy) return;
    setBusy(true);
    try {
      if (confirmState.kind === 'revoke_owner') {
        await apiFetch(`/api/sharing/owner-sessions/${confirmState.session._id}/revoke`, {
          method: 'POST',
        });
        showSuccessToast('Owner session revoked');
      } else if (confirmState.kind === 'revoke_other_owners') {
        const res = await apiFetch<{ revokedCount: number }>('/api/sharing/owner-sessions/revoke-others', {
          method: 'POST',
        });
        showSuccessToast(`Signed out ${res.revokedCount} other session(s)`);
      } else if (confirmState.kind === 'revoke_shared') {
        await apiFetch(`/api/sharing/sessions/${confirmState.session._id}/revoke`, {
          method: 'POST',
          body: { reason: 'Session revoked by owner' },
        });
        showSuccessToast('Session terminated');
      } else if (confirmState.kind === 'block_shared') {
        const s = confirmState.session;
        const isPublic = s.accessMethod === 'public_link';
        const scopeType = isPublic
          ? s.temporaryLinkId
            ? 'temporary_link'
            : 'public_link'
          : 'private_recipient';
        const linkId = isPublic
          ? s.temporaryLinkId || 'public'
          : s.recipientId || s.email || s._id;
        const identityType = isPublic ? 'visitor_hash' : 'recipient_email';
        const identityValue = isPublic ? s.visitorIdHash || s._id : s.email || s._id;
        const identityDisplay = isPublic
          ? `Public Visitor (${formatBrowserOs(s.browser, s.os)})`
          : s.email || 'Recipient';

        await apiFetch('/api/sharing/restrictions/block', {
          method: 'POST',
          body: {
            scopeType,
            linkId,
            linkLabel: isPublic
              ? s.temporaryLinkId
                ? 'Temporary Link'
                : 'Permanent Public Link'
              : s.email || 'Private Recipient',
            identityType,
            identityValue,
            identityDisplay,
            reason: blockReason.trim() || 'Blocked by workspace owner',
          },
        });
        showSuccessToast(`Access blocked for ${identityDisplay}`);
      }

      setConfirmState(null);
      setBlockReason('');
      await fetchSessions();
      await onRefreshAll();
      broadcastSharingMutation();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const otherOwnerCount = ownerSessions.filter((s) => !s.isCurrent).length;

  // Keep visitor numbers tied to when each session first opened while ordering by latest activity.
  const publicVisitorNumberById = useMemo(() => {
    const chronological = [...publicSessions].sort(
      (a, b) =>
        getTimestampMs(a.firstLoginAt || a.createdAt) -
        getTimestampMs(b.firstLoginAt || b.createdAt)
    );
    return new Map(chronological.map((s, idx) => [s._id, idx + 1]));
  }, [publicSessions]);

  const sortedPublicSessions = useMemo(
    () => sortSessionsByActivity(publicSessions, nowMs),
    [publicSessions, nowMs]
  );

  const sortedRecipientSessions = useMemo(
    () => sortSessionsByActivity(recipientSessions, nowMs),
    [recipientSessions, nowMs]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 className="share-subsection-title" style={{ margin: 0 }}>
            Active Sessions
          </h2>
          <p className="share-subsection-desc" style={{ margin: '2px 0 0' }}>
            Open and recent sessions across your logins, public visitors, and invited people.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-ghost"
          onClick={() => void fetchSessions()}
          disabled={loading}
          style={{ fontSize: 12.5, padding: '7px 12px', gap: 6 }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* 1. Owner Login Sessions */}
      <section className="share-section-card" aria-labelledby="owner-sessions-heading">
        <div className="share-section-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="share-section-icon" data-active="true">
              <Shield size={17} />
            </div>
            <div>
              <h3 id="owner-sessions-heading" className="share-subsection-title" style={{ fontSize: 14.5 }}>
                Sushant Gupta&apos;s Login Sessions ({ownerSessions.length})
              </h3>
              <p className="share-subsection-desc">
                Your signed-in browsers. Logging out other sessions keeps this browser signed in.
              </p>
            </div>
          </div>
          {otherOwnerCount > 0 && (
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => setConfirmState({ kind: 'revoke_other_owners' })}
              style={{ fontSize: 12, color: 'var(--high)', gap: 6 }}
            >
              <LogOut size={13} />
              Log out all other sessions
            </button>
          )}
        </div>

        {loading && ownerSessions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>Loading owner sessions...</div>
        ) : ownerSessions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>No active owner sessions found.</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {ownerSessions.map((s) => {
              const ip = formatIp(s.ipAddress);
              return (
                <div
                  key={s._id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: `1px solid ${s.isCurrent ? 'var(--accent)' : 'var(--border-subtle)'}`,
                    background: s.isCurrent ? 'rgba(0, 255, 157, 0.04)' : 'var(--bg-elevated)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <OsIcon os={s.os} />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {formatBrowserOs(s.browser, s.os)}
                      </span>
                      {s.isCurrent && (
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: 999,
                            background: 'rgba(0, 255, 157, 0.14)',
                            color: 'var(--accent)',
                          }}
                        >
                          Current Session
                        </span>
                      )}
                    </div>
                    <SessionMetaLine
                      device={s.device}
                      ip={ip}
                      location={s.location}
                      firstLabel="Signed in"
                      firstRaw={s.loginAt}
                      lastRaw={s.lastActiveAt}
                      firstTooltip={s.loginAtIST}
                      lastTooltip={s.lastActiveAtIST}
                      nowMs={nowMs}
                    />
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirmState({ kind: 'revoke_owner', session: s })}
                      style={{ fontSize: 12, color: 'var(--high)', padding: '6px 10px' }}
                    >
                      Revoke
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Public Visitor Sessions */}
      <section className="share-section-card" aria-labelledby="public-sessions-heading">
        <div className="share-section-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="share-section-icon" data-active={publicSessions.length > 0 ? 'true' : 'false'}>
              <Globe size={17} />
            </div>
            <div>
              <h3 id="public-sessions-heading" className="share-subsection-title" style={{ fontSize: 14.5 }}>
                Public Visitor Sessions ({publicSessions.length})
              </h3>
              <p className="share-subsection-desc">
                Browsers viewing your public or temporary links.
              </p>
            </div>
          </div>
        </div>

        {sortedPublicSessions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
            No public visitors right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sortedPublicSessions.map((s, idx) => {
              const ip = formatIp(s.ipAddress);
              const visitorNumber = publicVisitorNumberById.get(s._id) ?? idx + 1;
              const visitorLabel =
                sortedPublicSessions.length > 1
                  ? `Visitor ${visitorNumber}`
                  : 'Visitor';
              const isLive = isSessionCurrentlyLive(s.lastActiveAt, nowMs);
              return (
                <div
                  key={s._id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <OsIcon os={s.os} />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {visitorLabel}
                      </span>
                      {isLive && <ShareStatusBadge status="active" />}
                      {s.temporaryLinkId && (
                        <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                          Temporary Link
                        </span>
                      )}
                    </div>
                    <SessionMetaLine
                      browserOs={formatBrowserOs(s.browser, s.os)}
                      device={s.device}
                      ip={ip}
                      location={s.location}
                      firstLabel="Opened"
                      firstRaw={s.firstLoginAt || s.createdAt}
                      lastRaw={s.lastActiveAt}
                      firstTooltip={s.firstLoginAtIST || s.createdAtIST}
                      lastTooltip={s.lastActiveAtIST}
                      nowMs={nowMs}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirmState({ kind: 'revoke_shared', session: s })}
                      style={{ fontSize: 12, padding: '6px 10px' }}
                    >
                      Revoke Session
                    </button>
                    {s.visitorIdHash && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setBlockReason('');
                          setConfirmState({ kind: 'block_shared', session: s });
                        }}
                        style={{ fontSize: 12, color: 'var(--high)', padding: '6px 10px', gap: 5 }}
                      >
                        <Ban size={12} />
                        Block
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Private Recipient Sessions */}
      <section className="share-section-card" aria-labelledby="recipient-sessions-heading">
        <div className="share-section-head" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="share-section-icon" data-active={recipientSessions.length > 0 ? 'true' : 'false'}>
              <Users size={17} />
            </div>
            <div>
              <h3 id="recipient-sessions-heading" className="share-subsection-title" style={{ fontSize: 14.5 }}>
                Private Recipient Sessions ({recipientSessions.length})
              </h3>
              <p className="share-subsection-desc">
                Invited people currently signed in with their email and PIN.
              </p>
            </div>
          </div>
        </div>

        {sortedRecipientSessions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
            No invited people signed in right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sortedRecipientSessions.map((s) => {
              const ip = formatIp(s.ipAddress);
              const isLive = isSessionCurrentlyLive(s.lastActiveAt, nowMs);
              return (
                <div
                  key={s._id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    padding: '12px 14px',
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-elevated)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <OsIcon os={s.os} />
                      <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                        {s.email || 'Verified Recipient'}
                      </span>
                      {isLive && <ShareStatusBadge status="active" />}
                    </div>
                    <SessionMetaLine
                      browserOs={formatBrowserOs(s.browser, s.os)}
                      device={s.device}
                      ip={ip}
                      location={s.location}
                      firstLabel="Signed in"
                      firstRaw={s.firstLoginAt || s.createdAt}
                      lastRaw={s.lastActiveAt}
                      firstTooltip={s.firstLoginAtIST || s.createdAtIST}
                      lastTooltip={s.lastActiveAtIST}
                      nowMs={nowMs}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setConfirmState({ kind: 'revoke_shared', session: s })}
                      style={{ fontSize: 12, padding: '6px 10px' }}
                    >
                      Revoke Session
                    </button>
                    {s.email && (
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={() => {
                          setBlockReason('');
                          setConfirmState({ kind: 'block_shared', session: s });
                        }}
                        style={{ fontSize: 12, color: 'var(--high)', padding: '6px 10px', gap: 5 }}
                      >
                        <Ban size={12} />
                        Block
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {confirmState?.kind === 'block_shared' && (
        <div className="share-modal-overlay" style={{ zIndex: 1300 }}>
          <div
            className="share-modal-box"
            role="dialog"
            aria-modal="true"
            aria-labelledby="block-access-title"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 430, width: 'min(430px, calc(100vw - 24px))', padding: 0, overflow: 'hidden' }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '16px 20px 12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    background: 'rgba(239, 68, 68, 0.12)',
                    color: 'var(--high)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Ban size={16} />
                </div>
                <h3 id="block-access-title" style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  Block access on this link?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => !busy && setConfirmState(null)}
                disabled={busy}
                aria-label="Close dialog"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: 7,
                  border: 'none',
                  background: 'transparent',
                  color: 'var(--text-muted)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: busy ? 'not-allowed' : 'pointer',
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: '4px 20px 18px' }}>
              <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: 'var(--text-secondary)' }}>
                They will be signed out and blocked from opening this link until you unblock them. Other links will keep working.
              </p>
              <label
                htmlFor="block-reason-input"
                style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginTop: 14, color: 'var(--text-secondary)' }}
              >
                Reason (optional)
              </label>
              <input
                id="block-reason-input"
                type="text"
                className="input"
                maxLength={200}
                placeholder="e.g. Repeated unwanted attempts"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                style={{ width: '100%', marginTop: 6 }}
              />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, padding: '12px 20px', borderTop: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)' }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmState(null)}
                disabled={busy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleConfirm()}
                disabled={busy}
              >
                {busy ? 'Blocking...' : 'Block access'}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmState && confirmState.kind !== 'block_shared' && (
        <ShareConfirmDialog
          open
          title={
            confirmState.kind === 'revoke_other_owners'
              ? 'Log out other sessions?'
              : 'Revoke this session?'
          }
          description={
            confirmState.kind === 'revoke_other_owners'
              ? 'Other sessions will be signed out. This session will stay active.'
              : confirmState.kind === 'revoke_owner'
              ? 'That browser will be signed out and will need your passcode to sign back in.'
              : 'This ends only this session. The visitor can reopen the link if their access is still active.'
          }
          confirmLabel={
            confirmState.kind === 'revoke_other_owners' ? 'Log out others' : 'Revoke session'
          }
          variant="danger"
          loading={busy}
          onConfirm={() => void handleConfirm()}
          onCancel={() => !busy && setConfirmState(null)}
        />
      )}
    </div>
  );
}
