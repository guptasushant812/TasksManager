'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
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

function isSessionCurrentlyLive(lastRaw?: string | null, nowMs: number = Date.now()): boolean {
  if (!lastRaw) return false;
  const t = new Date(lastRaw).getTime();
  if (Number.isNaN(t)) return false;
  return nowMs - t <= 25_000;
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
        .sort((a, b) => {
          const ta = new Date(a.firstLoginAt || a.createdAt).getTime();
          const tb = new Date(b.firstLoginAt || b.createdAt).getTime();
          return ta - tb;
        });
      const nextRecipient = activeShared
        .filter((s) => s.accessMethod === 'private_recipient')
        .sort((a, b) => {
          const ta = new Date(a.firstLoginAt || a.createdAt).getTime();
          const tb = new Date(b.firstLoginAt || b.createdAt).getTime();
          return ta - tb;
        });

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
      if (document.visibilityState === 'visible') silentSync();
    };

    window.addEventListener('tasksmanagerSharingChanged', silentSync);
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', handleVisibility);

    const tickId = window.setInterval(() => {
      setNowMs(Date.now());
      if (document.visibilityState === 'visible') {
        void fetchSessions(true);
      }
    }, 15_000);

    return () => {
      window.clearInterval(tickId);
      window.removeEventListener('tasksmanagerSharingChanged', silentSync);
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [fetchSessions]);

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

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 className="share-subsection-title" style={{ margin: 0 }}>
            Active Sessions
          </h2>
          <p className="share-subsection-desc" style={{ margin: '2px 0 0' }}>
            Live browser sessions grouped by owner logins, public visitors, and private recipients.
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
                Owner Login Sessions ({ownerSessions.length})
              </h3>
              <p className="share-subsection-desc">
                Authenticated workspace owner sessions. Your current session is always preserved when logging out others.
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
                Active anonymous sessions on public or temporary sharing links.
              </p>
            </div>
          </div>
        </div>

        {publicSessions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
            No active public visitor sessions right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {publicSessions.map((s, idx) => {
              const ip = formatIp(s.ipAddress);
              const visitorLabel =
                publicSessions.length > 1 ? `Public Visitor ${idx + 1}` : 'Public Visitor';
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
                Verified email recipients currently viewing the private status portal.
              </p>
            </div>
          </div>
        </div>

        {recipientSessions.length === 0 ? (
          <div style={{ padding: 16, fontSize: 13, color: 'var(--text-muted)' }}>
            No active private recipient sessions right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {recipientSessions.map((s) => {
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
        <div className="app-dialog-overlay" onClick={() => !busy && setConfirmState(null)}>
          <div className="app-dialog-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 440 }}>
            <div className="app-dialog-accent-bar app-dialog-accent-danger" />
            <div className="app-dialog-header">
              <h3 className="app-dialog-title">Block Access on This Link?</h3>
            </div>
            <div className="app-dialog-body">
              <p className="app-dialog-desc">
                This will immediately terminate active sessions for this identity on this link and block future access until you unblock them. Other sharing links are unaffected.
              </p>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginTop: 10, color: 'var(--text-secondary)' }}>
                Reason (optional)
              </label>
              <input
                type="text"
                className="input"
                placeholder="e.g. Repeated unauthorized attempts"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                style={{ width: '100%', marginTop: 6 }}
              />
            </div>
            <div className="app-dialog-footer">
              <button type="button" className="app-dialog-btn-cancel" onClick={() => setConfirmState(null)} disabled={busy}>
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action"
                style={{ background: 'var(--high)', color: '#fff' }}
                onClick={() => void handleConfirm()}
                disabled={busy}
              >
                {busy ? 'Blocking…' : 'Block Access'}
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
              ? 'Log Out All Other Owner Sessions?'
              : 'Revoke Session?'
          }
          description={
            confirmState.kind === 'revoke_other_owners'
              ? 'All other authenticated owner sessions will be signed out immediately. Your current session will remain active.'
              : confirmState.kind === 'revoke_owner'
              ? 'That browser session will be signed out immediately and must enter the master passcode again.'
              : 'This terminates only this session. The user can reopen the link if their permissions remain valid.'
          }
          confirmLabel={
            confirmState.kind === 'revoke_other_owners' ? 'Log Out Others' : 'Revoke Session'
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
