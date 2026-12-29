'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  Clock,
  Copy,
  EyeOff,
  Laptop,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { copyToClipboard, formatDisplayIp } from '@/lib/sharingUtils';
import {
  AuditEvent,
  EmailDeliveryResult,
  RecipientItem,
  SharedSessionItem,
} from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import RecipientAccessModal from './RecipientAccessModal';
import AuditTimelineList from './AuditTimelineList';

interface RecipientDetailsModalProps {
  open: boolean;
  recipient: RecipientItem | null;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

interface RecipientHistoryResponse {
  recipient: RecipientItem;
  sessions: SharedSessionItem[];
  audits: AuditEvent[];
}

function formatSessionStatus(status: string): string {
  if (status === 'active') return 'Active';
  if (status === 'logged_out') return 'Logged out';
  if (status === 'expired') return 'Expired';
  if (status === 'revoked') return 'Revoked';
  return status;
}

export default function RecipientDetailsModal({
  open,
  recipient,
  onClose,
  onUpdated,
  onFeedback,
}: RecipientDetailsModalProps) {
  const { shouldRender, isClosing } = useAnimatedPresence(open && Boolean(recipient), 180);
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastRecipientRef = useRef<RecipientItem | null>(recipient);
  if (recipient) lastRecipientRef.current = recipient;
  const activeRecipient = recipient || lastRecipientRef.current;

  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<RecipientHistoryResponse | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedPin, setCopiedPin] = useState(false);
  const [newPinBanner, setNewPinBanner] = useState<{
    pin: string;
    emailDelivery?: EmailDeliveryResult;
  } | null>(null);
  const [accessModalMode, setAccessModalMode] = useState<'extend' | 'edit' | 'restore' | null>(null);
  const [confirmAction, setConfirmAction] = useState<
    'regenerate' | 'revoke' | 'hide' | 'clear_history' | null
  >(null);
  useDialogFocus(open && Boolean(recipient), dialogRef, !confirmAction && !accessModalMode);

  const onFeedbackRef = useRef(onFeedback);
  useEffect(() => {
    onFeedbackRef.current = onFeedback;
  }, [onFeedback]);

  const recipientId = recipient?._id ?? null;

  const loadHistory = useCallback(async () => {
    if (!recipientId) return;
    setLoading(true);
    try {
      const data = await apiFetch<RecipientHistoryResponse>(
        `/api/sharing/recipients/${recipientId}/history`
      );
      setHistory(data);
    } catch (err) {
      onFeedbackRef.current('error', err instanceof Error ? err.message : 'Failed to load recipient details.');
    } finally {
      setLoading(false);
    }
  }, [recipientId]);

  useEffect(() => {
    if (open && recipientId) {
      setNewPinBanner(null);
      setCopiedUrl(false);
      setCopiedPin(false);
      setAccessModalMode(null);
      setConfirmAction(null);
      loadHistory();
    } else {
      setHistory(null);
    }
  }, [open, recipientId, loadHistory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmAction && !accessModalMode) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmAction, accessModalMode, onClose]);

  if (!shouldRender || !activeRecipient || typeof document === 'undefined') return null;

  const displayRecipient = history?.recipient || activeRecipient;
  const activeSessions = (history?.sessions || []).filter((s) => s.status === 'active');
  const isRevokedOrExpired =
    displayRecipient.effectiveStatus === 'revoked' ||
    displayRecipient.effectiveStatus === 'expired';

  const handleCopyAccessUrl = async () => {
    if (isRevokedOrExpired) return;
    const url =
      displayRecipient.accessUrl ||
      (typeof window !== 'undefined' && displayRecipient.portalToken
        ? `${window.location.origin}/status/${displayRecipient.portalToken}`
        : '');
    if (!url) {
      onFeedback('error', 'Access URL is unavailable for this recipient.');
      return;
    }
    if (await copyToClipboard(url)) {
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } else {
      onFeedback('error', 'Could not copy access URL.');
    }
  };

  const handleCopyPin = async (pin: string) => {
    if (await copyToClipboard(pin)) {
      setCopiedPin(true);
      setTimeout(() => setCopiedPin(false), 2000);
    } else {
      onFeedback('error', 'Failed to copy Access PIN.');
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setBusyAction(sessionId);
    try {
      await apiFetch(`/api/sharing/sessions/${sessionId}/revoke`, { method: 'POST' });
      await loadHistory();
      await onUpdated();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Failed to logout device.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevokeAllSessions = async () => {
    setBusyAction('all-sessions');
    try {
      await apiFetch(`/api/sharing/recipients/${displayRecipient._id}/revoke-sessions`, {
        method: 'POST',
      });
      await loadHistory();
      await onUpdated();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Failed to logout all devices.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmed = async () => {
    if (!confirmAction) return;
    setBusyAction(confirmAction);
    try {
      if (confirmAction === 'regenerate') {
        const res = await apiFetch<{
          pin: string;
          generatedPin: string;
          emailDelivery: EmailDeliveryResult;
        }>(`/api/sharing/recipients/${displayRecipient._id}/regenerate-pin`, { method: 'POST' });
        setNewPinBanner({
          pin: res.generatedPin || res.pin,
          emailDelivery: res.emailDelivery,
        });
        await loadHistory();
        await onUpdated();
      } else if (confirmAction === 'revoke') {
        await apiFetch(`/api/sharing/recipients/${displayRecipient._id}/revoke`, {
          method: 'POST',
          body: { reason: 'Revoked by owner' },
        });
        await loadHistory();
        await onUpdated();
      } else if (confirmAction === 'hide') {
        await apiFetch(`/api/sharing/recipients/${displayRecipient._id}/hide`, {
          method: 'POST',
        });
        setConfirmAction(null);
        await onUpdated();
        onClose();
        return;
      } else if (confirmAction === 'clear_history') {
        await apiFetch('/api/sharing/history/clear', {
          method: 'POST',
          body: {
            scope: 'recipient',
            targetId: displayRecipient._id,
            terminateSharedSessions: false,
          },
        });
        await loadHistory();
        await onUpdated();
      }
      setConfirmAction(null);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyAction(null);
    }
  };

  return createPortal(
    <div className="share-modal-overlay" data-closing={isClosing ? 'true' : 'false'} style={{ zIndex: 1200 }}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="share-modal-box"
        data-closing={isClosing ? 'true' : 'false'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="recipient-details-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 740,
          width: 'min(740px, calc(100vw - 24px))',
          maxHeight: '88dvh',
          display: 'flex',
          flexDirection: 'column',
          margin: 'auto',
          padding: 0,
          overflow: 'hidden',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        <div
          className="share-modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
            background: 'var(--bg-elevated)',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost"
              style={{ height: 30, padding: '0 10px', fontSize: 12.5, gap: 5, flexShrink: 0 }}
            >
              <ArrowLeft size={13} />
              Back
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, minWidth: 0 }}>
              <Shield size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
              <h3
                id="recipient-details-title"
                style={{
                  margin: 0,
                  fontSize: 15.5,
                  fontWeight: 700,
                  color: 'var(--text-primary)',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {displayRecipient.name}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close recipient details"
            style={{
              width: 30,
              height: 30,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--bg-surface)',
              color: 'var(--text-secondary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={15} />
          </button>
        </div>

        <div
          className="share-modal-body ai-modal-content-scroll scroll-area"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(175px, 100%), 1fr))',
              gap: 10,
            }}
          >
            <div
              style={{
                padding: 10,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Email</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)', overflowWrap: 'anywhere' }}>
                {displayRecipient.email}
              </div>
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Status</div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', textTransform: 'capitalize' }}>
                {displayRecipient.effectiveStatus.replace('_', ' ')}
              </div>
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Created</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {displayRecipient.createdAtIST || displayRecipient.pinCreatedAtIST || '—'}
              </div>
            </div>
            <div
              style={{
                padding: 10,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Expiration</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {displayRecipient.expiresAtIST || 'Lifetime'}
              </div>
            </div>
          </div>

          {newPinBanner && (
            <div
              style={{
                padding: 12,
                borderRadius: 'var(--radius-lg)',
                background: 'var(--accent-subtle)',
                border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <div style={{ fontWeight: 700, fontSize: 13, color: 'var(--accent)' }}>
                New 4-Digit Access PIN
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <span
                  style={{
                    padding: '6px 14px',
                    borderRadius: 8,
                    background: 'var(--bg-surface)',
                    border: '1px solid var(--border)',
                    fontFamily: 'monospace',
                    fontSize: 18,
                    fontWeight: 800,
                    letterSpacing: '0.25em',
                    color: 'var(--text-primary)',
                  }}
                >
                  {newPinBanner.pin}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyPin(newPinBanner.pin)}
                  className="btn btn-ghost"
                  style={{ fontSize: 12 }}
                >
                  {copiedPin ? <Check size={13} /> : <Copy size={13} />}
                  {copiedPin ? 'Copied' : 'Copy PIN'}
                </button>
              </div>
              {newPinBanner.emailDelivery && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  {newPinBanner.emailDelivery.status === 'sent' ? (
                    <>
                      <Mail size={13} style={{ color: 'var(--accent)' }} />
                      <span>Updated Access PIN emailed to {displayRecipient.email}.</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert size={13} style={{ color: 'var(--medium)' }} />
                      <span>
                        Email delivery {newPinBanner.emailDelivery.status}: share the new PIN manually.
                      </span>
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <span className="label" style={{ margin: 0 }}>
              Access & PIN Management
            </span>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {!isRevokedOrExpired && (
                <>
                  <button
                    type="button"
                    onClick={handleCopyAccessUrl}
                    className="btn btn-ghost"
                    style={{
                      fontSize: 12,
                      gap: 5,
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    {copiedUrl ? <Check size={13} /> : <Copy size={13} />}
                    {copiedUrl ? 'Copied URL' : 'Copy Access URL'}
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('regenerate')}
                    className="btn btn-ghost"
                    style={{
                      fontSize: 12,
                      gap: 5,
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <RefreshCw size={13} />
                    Regenerate PIN
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setAccessModalMode('edit')}
                    className="btn btn-ghost"
                    style={{
                      fontSize: 12,
                      gap: 5,
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <Calendar size={13} />
                    Manage Access
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('revoke')}
                    className="btn btn-ghost"
                    style={{
                      fontSize: 12,
                      gap: 5,
                      color: 'var(--high)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    Revoke Access
                  </button>
                </>
              )}

              {isRevokedOrExpired && (
                <>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setAccessModalMode('restore')}
                    className="btn btn-ghost"
                    style={{
                      fontSize: 12,
                      gap: 5,
                      color: 'var(--accent)',
                      border: '1px solid color-mix(in srgb, var(--accent) 35%, transparent)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--accent-subtle)',
                    }}
                  >
                    <RotateCcw size={13} />
                    Restore Access
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => setConfirmAction('hide')}
                    className="btn btn-ghost"
                    style={{
                      fontSize: 12,
                      gap: 5,
                      color: 'var(--text-muted)',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-surface)',
                    }}
                  >
                    <EyeOff size={13} />
                    Hide from List
                  </button>
                </>
              )}
            </div>
          </div>

          <div>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                marginBottom: 8,
                flexWrap: 'wrap',
              }}
            >
              <span className="label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, margin: 0 }}>
                <Laptop size={13} />
                Device Sessions ({history?.sessions.length ?? 0})
              </span>
              {history && history.sessions.length > 0 && (
                <button
                  type="button"
                  disabled={busyAction !== null || activeSessions.length === 0}
                  onClick={handleRevokeAllSessions}
                  title={
                    activeSessions.length === 0
                      ? 'No active device sessions to log out'
                      : 'Log out all active device sessions'
                  }
                  className="btn btn-ghost"
                  style={{
                    padding: '4px 10px',
                    fontSize: 11.5,
                    color: activeSessions.length > 0 ? 'var(--high)' : 'var(--text-muted)',
                    borderColor:
                      activeSessions.length > 0 ? 'rgba(239, 68, 68, 0.35)' : 'var(--border)',
                    background: activeSessions.length > 0 ? 'var(--high-bg)' : 'var(--bg-elevated)',
                    opacity: activeSessions.length > 0 ? 1 : 0.55,
                    cursor: activeSessions.length > 0 && busyAction === null ? 'pointer' : 'not-allowed',
                    gap: 5,
                  }}
                >
                  <LogOut size={12} />
                  Logout All Devices
                </button>
              )}
            </div>

            {loading ? (
              <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 10 }}>
                Loading sessions...
              </div>
            ) : !history || history.sessions.length === 0 ? (
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-muted)',
                  padding: 12,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                }}
              >
                No device sessions recorded yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {history.sessions.map((session) => (
                  <div
                    key={session._id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: 10,
                      borderRadius: 'var(--radius-md)',
                      background: 'var(--bg-elevated)',
                      border: '1px solid var(--border)',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                        {session.device} · {session.browser} ({session.os})
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                        IP: {formatDisplayIp(session.ipAddress)} · Login: {session.createdAtIST || '—'} · Last active:{' '}
                        {session.lastActiveAtIST || '—'} · Status:{' '}
                        <strong
                          style={{
                            color:
                              session.status === 'active'
                                ? 'var(--accent)'
                                : 'var(--text-secondary)',
                          }}
                        >
                          {formatSessionStatus(session.status)}
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null || session.status !== 'active'}
                      onClick={() => handleRevokeSession(session._id)}
                      title={
                        session.status === 'active'
                          ? 'Log out this device session'
                          : `Session is already ${formatSessionStatus(session.status).toLowerCase()}`
                      }
                      className="btn btn-ghost"
                      style={{
                        padding: '5px 10px',
                        fontSize: 12,
                        color: session.status === 'active' ? 'var(--high)' : 'var(--text-muted)',
                        borderColor:
                          session.status === 'active' ? 'rgba(239, 68, 68, 0.35)' : 'var(--border)',
                        opacity: session.status === 'active' ? 1 : 0.5,
                        cursor:
                          session.status === 'active' && busyAction === null
                            ? 'pointer'
                            : 'not-allowed',
                        gap: 5,
                        flexShrink: 0,
                      }}
                    >
                      <LogOut size={12} />
                      Logout Device
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <AuditTimelineList
            audits={history?.audits || []}
            loading={loading}
            emptyText="No activity events to show."
            busy={busyAction !== null}
            onClearHistory={() => setConfirmAction('clear_history')}
          />
        </div>

        <div
          className="share-modal-footer"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            flexShrink: 0,
            borderTop: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
          }}
        >
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
      </div>

      <RecipientAccessModal
        open={accessModalMode !== null}
        mode={accessModalMode || 'extend'}
        recipient={displayRecipient}
        onClose={() => setAccessModalMode(null)}
        onSuccess={async () => {
          await loadHistory();
          await onUpdated();
        }}
        onError={(msg) => onFeedback('error', msg)}
      />

      <ShareConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'regenerate'
            ? 'Regenerate Access PIN?'
            : confirmAction === 'revoke'
            ? 'Revoke Recipient Access?'
            : confirmAction === 'hide'
            ? 'Hide Recipient from Active View?'
            : 'Clear Recipient Activity History?'
        }
        description={
          confirmAction === 'regenerate'
            ? 'A new 4-digit Access PIN will be generated, the previous PIN will stop working immediately, and active sessions for this recipient will be signed out.'
            : confirmAction === 'revoke'
            ? 'This recipient will be blocked immediately and all active device sessions will be signed out. Historical records are preserved.'
            : confirmAction === 'hide'
            ? 'This removes the recipient from the active list while preserving their historical records. Re-adding the same email later will restore their record.'
            : 'Older activity events will be hidden from view and active shared sessions for this recipient will be signed out, without revoking their Access PIN permission.'
        }
        confirmLabel={
          confirmAction === 'regenerate'
            ? 'Regenerate PIN'
            : confirmAction === 'revoke'
            ? 'Revoke Access'
            : confirmAction === 'hide'
            ? 'Hide Recipient'
            : 'Clear History'
        }
        variant={confirmAction === 'revoke' ? 'danger' : 'amber'}
        loading={busyAction !== null}
        onConfirm={handleConfirmed}
        onCancel={() => !busyAction && setConfirmAction(null)}
      />
    </div>,
    document.body
  );
}
