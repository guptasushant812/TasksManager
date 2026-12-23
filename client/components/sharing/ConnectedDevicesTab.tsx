'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Globe,
  Info,
  Laptop,
  LogOut,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDisplayIp, formatSessionStatusLabel } from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import {
  RecipientItem,
  SharedSessionItem,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import ShareStatusBadge from './ShareStatusBadge';

interface ConnectedDevicesTabProps {
  recipients: RecipientItem[];
  temporaryLinks: TemporaryShareLinkItem[];
  onRefreshAll: () => Promise<void>;
  onError: (msg: string) => void;
}

type SessionFilter = 'all' | 'private_recipient' | 'public_link';

function getDeviceIcon(device?: string) {
  const d = (device || '').toLowerCase();
  if (d === 'mobile') return Smartphone;
  if (d === 'tablet') return Tablet;
  if (d === 'desktop') return Monitor;
  return Laptop;
}

function formatBrowserAndOs(session: SharedSessionItem): string {
  const hasBrowser = Boolean(session.browser && session.browser !== 'Unknown Browser');
  const hasOs = Boolean(session.os && session.os !== 'Unknown OS');

  if (!hasBrowser && !hasOs) return 'Information unavailable';

  const browserText = hasBrowser
    ? `${session.browser}${session.browserVersion ? ` ${session.browserVersion}` : ''}`
    : 'Browser unavailable';
  const osText = hasOs
    ? `${session.os}${session.osVersion ? ` ${session.osVersion}` : ''}`
    : 'OS unavailable';

  return `${browserText} on ${osText}`;
}

export default function ConnectedDevicesTab({
  recipients,
  temporaryLinks,
  onRefreshAll,
  onError,
}: ConnectedDevicesTabProps) {
  const [sessions, setSessions] = useState<SharedSessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<SessionFilter>('all');
  const [busy, setBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'single'; session: SharedSessionItem }
    | { type: 'all' }
    | null
  >(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ sessions: SharedSessionItem[] }>('/api/sharing/sessions');
      setSessions(Array.isArray(res.sessions) ? res.sessions : []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load connected sessions.');
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const recipientNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of recipients) {
      map.set(r._id, r.name);
      map.set(r.email.toLowerCase(), r.name);
    }
    return map;
  }, [recipients]);

  const tempLinkLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of temporaryLinks) {
      map.set(l._id, l.label || `Temporary Link (${l.expiresAtIST || 'Scheduled'})`);
    }
    return map;
  }, [temporaryLinks]);

  const privateSessions = useMemo(
    () => sessions.filter((s) => s.accessMethod === 'private_recipient'),
    [sessions]
  );
  const publicSessions = useMemo(
    () => sessions.filter((s) => s.accessMethod === 'public_link'),
    [sessions]
  );

  const handleConfirmRevoke = async () => {
    if (!confirmAction || busy) return;
    setBusy(true);
    try {
      if (confirmAction.type === 'single') {
        await apiFetch(`/api/sharing/sessions/${confirmAction.session._id}/revoke`, {
          method: 'POST',
        });
        setConfirmAction(null);
        await Promise.all([loadSessions(), onRefreshAll()]);
        showSuccessToast('Browser session signed out');
      } else {
        const activeSessions = sessions.filter((s) => s.status === 'active');
        const results = await Promise.allSettled(
          activeSessions.map((s) =>
            apiFetch(`/api/sharing/sessions/${s._id}/revoke`, { method: 'POST' })
          )
        );
        const succeeded = results.filter((r) => r.status === 'fulfilled').length;
        const failed = results.length - succeeded;

        setConfirmAction(null);
        await Promise.all([loadSessions(), onRefreshAll()]);

        if (failed > 0) {
          onError(
            `Signed out ${succeeded} of ${results.length} sessions. ${failed} could not be revoked.`
          );
        } else {
          showSuccessToast(
            succeeded === 1
              ? 'Signed out 1 active session'
              : `Signed out ${succeeded} active sessions`
          );
        }
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to sign out session.');
    } finally {
      setBusy(false);
    }
  };

  const renderSessionCard = (session: SharedSessionItem) => {
    const Icon = getDeviceIcon(session.device);
    const isPrivate = session.accessMethod === 'private_recipient';
    const matchedRecipientName =
      (session.recipientId && recipientNameMap.get(session.recipientId)) ||
      (session.email && recipientNameMap.get(session.email.toLowerCase())) ||
      null;
    const matchedTempLinkLabel =
      session.temporaryLinkId ? tempLinkLabelMap.get(session.temporaryLinkId) : null;

    const ownerTitle = isPrivate
      ? matchedRecipientName
        ? `${matchedRecipientName} (${session.email || 'Private Recipient'})`
        : session.email || 'Private Recipient'
      : matchedTempLinkLabel || 'Public Link Visitor';

    const displayStatus = formatSessionStatusLabel(session.status, session.revokedReason);
    const displayIp = formatDisplayIp(session.ipAddress);
    const firstAccessed =
      session.firstLoginAtIST || session.createdAtIST || 'Information unavailable';
    const lastActive = session.lastActiveAtIST || 'Information unavailable';
    const expiresLabel = session.expiresAtIST || 'Information unavailable';

    return (
      <div key={session._id} className="share-interactive-card share-row-card">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12, minWidth: 0, flex: '1 1 280px' }}>
          <div className="share-section-icon" data-active={session.status === 'active' ? 'true' : 'false'}>
            <Icon size={17} />
          </div>

          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                {formatBrowserAndOs(session)}
              </span>
              <ShareStatusBadge status={displayStatus} />
              <span className="share-session-type-pill">
                {isPrivate ? <UserCheck size={11} /> : <Globe size={11} />}
                {isPrivate ? 'Private Recipient' : 'Public Link'}
              </span>
            </div>

            <div
              style={{
                fontSize: 12.5,
                color: 'var(--text-secondary)',
                marginTop: 3,
                overflowWrap: 'anywhere',
              }}
            >
              {ownerTitle}
            </div>

            <div className="share-row-meta">
              <span>
                First accessed:{' '}
                <strong style={{ color: 'var(--text-primary)' }}>{firstAccessed}</strong>
              </span>
              <span>
                Last active: <strong style={{ color: 'var(--text-primary)' }}>{lastActive}</strong>
              </span>
              <span>Expires: {expiresLabel}</span>
              <span>
                Network: {displayIp === 'Unavailable' ? 'Information unavailable' : displayIp}
              </span>
            </div>
          </div>
        </div>

        {session.status === 'active' && (
          <div className="share-row-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmAction({ type: 'single', session })}
              className="btn btn-ghost"
              style={{
                fontSize: 12.5,
                color: 'var(--high)',
                borderColor: 'rgba(239, 68, 68, 0.35)',
                gap: 5,
              }}
            >
              <LogOut size={13} />
              Sign Out Session
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="share-devices-notice" role="note">
        <Info size={15} style={{ color: 'var(--accent)', flexShrink: 0, marginTop: 1 }} />
        <div>
          Each entry below represents a <strong>browser session</strong>, not necessarily a separate
          physical device. Signing out a session ends only that browser login—it does not revoke a
          recipient&apos;s Access PIN or turn off Public Sharing.
        </div>
      </div>

      <div className="share-devices-toolbar">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'all', label: `All (${sessions.length})` },
              { id: 'private_recipient', label: `Private Recipients (${privateSessions.length})` },
              { id: 'public_link', label: `Public Links (${publicSessions.length})` },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className="btn btn-ghost"
              style={{
                fontSize: 12,
                padding: '5px 10px',
                borderColor: filter === opt.id ? 'var(--accent)' : 'var(--border)',
                color: filter === opt.id ? 'var(--accent)' : 'var(--text-secondary)',
                background: filter === opt.id ? 'var(--accent-subtle)' : 'transparent',
              }}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={loadSessions}
            disabled={loading || busy}
            className="btn btn-ghost"
            style={{ fontSize: 12, gap: 5 }}
          >
            <RefreshCw size={13} />
            Refresh
          </button>

          {sessions.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmAction({ type: 'all' })}
              className="btn btn-ghost"
              style={{
                fontSize: 12,
                color: 'var(--high)',
                borderColor: 'rgba(239, 68, 68, 0.35)',
                gap: 5,
              }}
            >
              <LogOut size={13} />
              Sign Out All Sessions
            </button>
          )}
        </div>
      </div>

      {loading && sessions.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="skeleton" style={{ width: '100%', height: 78, borderRadius: 10 }} />
          <div className="skeleton" style={{ width: '100%', height: 78, borderRadius: 10 }} />
        </div>
      ) : sessions.length === 0 ? (
        <div className="share-empty-box">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No active browser sessions right now.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {(filter === 'all' || filter === 'private_recipient') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="share-subsection-header">
                <div>
                  <h2 className="share-subsection-title">Private Recipient Sessions</h2>
                  <p className="share-subsection-desc">
                    Only one active session is allowed per private recipient at a time.
                  </p>
                </div>
                <span className="share-tab-count">{privateSessions.length}</span>
              </div>
              {privateSessions.length === 0 ? (
                <div className="share-empty-box">
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                    No active private recipient sessions.
                  </p>
                </div>
              ) : (
                privateSessions.map(renderSessionCard)
              )}
            </div>
          )}

          {(filter === 'all' || filter === 'public_link') && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="share-subsection-header">
                <div>
                  <h2 className="share-subsection-title">Public Link Sessions</h2>
                  <p className="share-subsection-desc">
                    Independent visitor sessions opened via permanent or temporary public links.
                  </p>
                </div>
                <span className="share-tab-count">{publicSessions.length}</span>
              </div>
              {publicSessions.length === 0 ? (
                <div className="share-empty-box">
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                    No active public link sessions.
                  </p>
                </div>
              ) : (
                publicSessions.map(renderSessionCard)
              )}
            </div>
          )}
        </div>
      )}

      <ShareConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.type === 'all'
            ? 'Sign Out All Active Sessions?'
            : 'Sign Out Browser Session?'
        }
        description={
          confirmAction?.type === 'all'
            ? `This will immediately sign out all ${sessions.length} active shared session(s). Recipients will need to sign in again with their Access PIN, and public visitors will lose access until they reopen an active link.`
            : 'This browser session will be signed out immediately and will no longer be able to view shared tasks. It does not revoke the recipient’s Access PIN or disable your Public Link.'
        }
        confirmLabel={
          confirmAction?.type === 'all' ? 'Sign Out All Sessions' : 'Sign Out Session'
        }
        variant="danger"
        loading={busy}
        onConfirm={handleConfirmRevoke}
        onCancel={() => !busy && setConfirmAction(null)}
      />
    </div>
  );
}
