'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Calendar,
  Check,
  Copy,
  EyeOff,
  Link2,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import {
  copyToClipboard,
  getDefaultCustomISTInput,
  istInputToUtcIso,
} from '@/lib/sharingUtils';
import {
  DurationUnit,
  RecipientAccessType,
  TemporaryLinkHistoryResponse,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import AuditTimelineList from './AuditTimelineList';
import ValidityPicker from './ValidityPicker';

interface TemporaryLinkDetailsModalProps {
  open: boolean;
  link: TemporaryShareLinkItem | null;
  publicEnabled: boolean;
  onClose: () => void;
  onUpdated: () => Promise<void> | void;
  onFeedback: (type: 'success' | 'error', message: string) => void;
}

export default function TemporaryLinkDetailsModal({
  open,
  link,
  publicEnabled,
  onClose,
  onUpdated,
  onFeedback,
}: TemporaryLinkDetailsModalProps) {
  const { shouldRender, isClosing } = useAnimatedPresence(open && Boolean(link), 180);
  const dialogRef = useRef<HTMLDivElement>(null);
  const lastLinkRef = useRef<TemporaryShareLinkItem | null>(link);
  if (link) lastLinkRef.current = link;
  const activeLink = link || lastLinkRef.current;

  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<TemporaryLinkHistoryResponse | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editMode, setEditMode] = useState<RecipientAccessType>('duration');
  const [durationValue, setDurationValue] = useState(7);
  const [durationUnit, setDurationUnit] = useState<DurationUnit>('days');
  const [customDateTime, setCustomDateTime] = useState(getDefaultCustomISTInput);
  const [confirmAction, setConfirmAction] = useState<
    'revoke' | 'restore' | 'regenerate' | 'hide' | 'clear_history' | null
  >(null);
  useDialogFocus(open && Boolean(link), dialogRef, !confirmAction);

  const loadHistory = useCallback(async () => {
    if (!link) return;
    setLoading(true);
    try {
      const data = await apiFetch<TemporaryLinkHistoryResponse>(
        `/api/sharing/temporary-links/${link._id}/history`
      );
      setHistory(data);
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Failed to load temporary link details.');
    } finally {
      setLoading(false);
    }
  }, [link, onFeedback]);

  useEffect(() => {
    if (open && link) {
      setEditOpen(false);
      setEditMode('duration');
      setDurationValue(link.durationValue && link.durationValue > 0 ? link.durationValue : 7);
      setDurationUnit(
        link.durationUnit && link.durationUnit !== 'custom' ? link.durationUnit : 'days'
      );
      loadHistory();
    } else {
      setHistory(null);
    }
  }, [open, link, loadHistory]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmAction) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, confirmAction, onClose]);

  if (!shouldRender || !activeLink || typeof document === 'undefined') return null;

  const displayLink = history?.link || activeLink;
  const isActive = displayLink.effectiveStatus === 'active';
  const isEligible =
    displayLink.effectiveStatus === 'active' || displayLink.effectiveStatus === 'scheduled';
  const displayStatus =
    !publicEnabled && isEligible ? 'paused' : displayLink.effectiveStatus;

  const handleCopy = async () => {
    if (!displayLink.shareUrl || !publicEnabled) return;
    if (await copyToClipboard(displayLink.shareUrl)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      onFeedback('error', 'Failed to copy URL.');
    }
  };

  const handleSaveExpiration = async () => {
    let payload: Record<string, unknown>;
    if (editMode === 'custom_date') {
      const utcIso = istInputToUtcIso(customDateTime);
      if (!utcIso || new Date(utcIso).getTime() <= Date.now()) {
        onFeedback('error', 'Please select a future date and time in IST.');
        return;
      }
      payload = { customExpiresAt: utcIso };
    } else {
      payload = {
        durationUnit,
        durationValue: Math.max(1, Math.floor(Number(durationValue) || 1)),
      };
    }

    setBusyAction('edit');
    try {
      await apiFetch(`/api/sharing/temporary-links/${displayLink._id}`, {
        method: 'PATCH',
        body: payload,
      });
      setEditOpen(false);
      await loadHistory();
      await onUpdated();
    } catch (err) {
      onFeedback('error', err instanceof Error ? err.message : 'Failed to update expiration.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmed = async () => {
    if (!confirmAction) return;
    setBusyAction(confirmAction);
    try {
      if (confirmAction === 'revoke') {
        await apiFetch(`/api/sharing/temporary-links/${displayLink._id}/revoke`, {
          method: 'POST',
          body: { reason: 'Revoked by owner' },
        });
        await loadHistory();
        await onUpdated();
      } else if (confirmAction === 'restore') {
        await apiFetch(`/api/sharing/temporary-links/${displayLink._id}/restore`, {
          method: 'POST',
        });
        await loadHistory();
        await onUpdated();
        onFeedback('success', 'Temporary link unrevoked');
      } else if (confirmAction === 'regenerate') {
        await apiFetch(`/api/sharing/temporary-links/${displayLink._id}/regenerate`, {
          method: 'POST',
        });
        await loadHistory();
        await onUpdated();
        onFeedback('success', 'Temporary link regenerated');
      } else if (confirmAction === 'hide') {
        await apiFetch(`/api/sharing/temporary-links/${displayLink._id}/hide`, {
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
            scope: 'temporary_link',
            targetId: displayLink._id,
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
        aria-labelledby="temp-link-details-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 700,
          width: 'min(700px, calc(100vw - 24px))',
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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost"
              style={{ height: 30, padding: '0 10px', fontSize: 12.5, gap: 5 }}
            >
              <ArrowLeft size={13} />
              Back
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
              <Link2 size={16} style={{ color: 'var(--accent)' }} />
              <h3
                id="temp-link-details-title"
                style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text-primary)' }}
              >
                Temporary Link Details
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close temporary link details"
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
              gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))',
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
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Status</div>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)', textTransform: 'capitalize' }}>
                {displayStatus}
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
                {displayLink.createdAtIST || displayLink.startsAtIST || '—'}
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
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Expires</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {displayLink.expiresAtIST || '—'}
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
              <div className="share-kv-key" style={{ marginBottom: 4 }}>Visits</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {displayLink.visitCount}
              </div>
            </div>
          </div>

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
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {isActive && publicEnabled && displayLink.shareUrl && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="btn btn-ghost"
                  style={{ fontSize: 12, gap: 5 }}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                  {copied ? 'Copied URL' : 'Copy URL'}
                </button>
              )}

              {isActive && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setEditOpen((prev) => !prev)}
                  className="btn btn-ghost"
                  style={{ fontSize: 12, gap: 5 }}
                >
                  <Calendar size={13} />
                  Edit Expiration
                </button>
              )}

              {isActive && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction('regenerate')}
                  className="btn btn-ghost"
                  style={{ fontSize: 12, gap: 5 }}
                >
                  <RefreshCw size={13} />
                  Regenerate Link
                </button>
              )}

              {isActive && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction('revoke')}
                  className="btn btn-ghost"
                  style={{ fontSize: 12, color: 'var(--high)', borderColor: 'rgba(239, 68, 68, 0.35)' }}
                >
                  Revoke Link
                </button>
              )}

              {displayLink.effectiveStatus === 'revoked' && !displayLink.isExpired && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction('restore')}
                  className="btn btn-ghost"
                  style={{ fontSize: 12, gap: 5 }}
                >
                  <RotateCcw size={13} />
                  Unrevoke Link
                </button>
              )}

              {!isEligible && (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction('hide')}
                  className="btn btn-ghost"
                  style={{ fontSize: 12, gap: 5, color: 'var(--text-muted)' }}
                >
                  <EyeOff size={13} />
                  Hide from List
                </button>
              )}
            </div>

            {editOpen && isActive && (
              <div
                style={{
                  paddingTop: 10,
                  borderTop: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <ValidityPicker
                  mode={editMode}
                  onModeChange={(m) => setEditMode(m === 'custom_date' ? 'custom_date' : 'duration')}
                  durationValue={durationValue}
                  onDurationValueChange={setDurationValue}
                  durationUnit={durationUnit}
                  onDurationUnitChange={setDurationUnit}
                  customDate={customDateTime}
                  onCustomDateChange={setCustomDateTime}
                  durationLabel="Relative Duration"
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={handleSaveExpiration}
                    className="btn share-primary-btn"
                  >
                    {busyAction === 'edit' ? 'Saving...' : 'Save Expiration'}
                  </button>
                </div>
              </div>
            )}
          </div>

          <AuditTimelineList
            audits={history?.audits || []}
            loading={loading}
            emptyText="No activity events recorded for this link."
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

      <ShareConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'revoke'
            ? 'Revoke Temporary Link?'
            : confirmAction === 'restore'
            ? 'Unrevoke Temporary Link?'
            : confirmAction === 'regenerate'
            ? 'Regenerate Temporary Link?'
            : confirmAction === 'hide'
            ? 'Hide Temporary Link from View?'
            : 'Clear Link Activity History?'
        }
        description={
          confirmAction === 'revoke'
            ? 'This temporary link will stop working immediately and all active visitor sessions using it will be signed out.'
            : confirmAction === 'restore'
            ? 'This restores the revoked temporary link using its exact same URL without generating a new link.'
            : confirmAction === 'regenerate'
            ? 'A new URL will be created for this temporary link, the old URL will stop working immediately, and all active visitor sessions using it will be signed out.'
            : confirmAction === 'hide'
            ? 'This removes the link from the active list while preserving its audit history in the database.'
            : 'Older activity events for this link will be hidden from view and active visitor sessions on this link will be signed out.'
        }
        confirmLabel={
          confirmAction === 'revoke'
            ? 'Revoke Link'
            : confirmAction === 'restore'
            ? 'Unrevoke Link'
            : confirmAction === 'regenerate'
            ? 'Regenerate Link'
            : confirmAction === 'hide'
            ? 'Hide Link'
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
