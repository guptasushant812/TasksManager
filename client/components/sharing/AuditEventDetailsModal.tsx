'use client';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Activity, X } from 'lucide-react';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import {
  formatAuditActorLabel,
  formatAuditEventLabel,
  formatAuditOutcomeBadge,
  formatDeviceHeadline,
  formatDisplayIp,
} from '@/lib/sharingUtils';
import { AuditEvent, TemporaryShareLinkItem } from '@/types/sharing';

interface AuditEventDetailsModalProps {
  open: boolean;
  event: AuditEvent | null;
  temporaryLinks: TemporaryShareLinkItem[];
  onClose: () => void;
}

export default function AuditEventDetailsModal({
  open,
  event,
  temporaryLinks,
  onClose,
}: AuditEventDetailsModalProps) {
  const { shouldRender, isClosing } = useAnimatedPresence(open && Boolean(event), 180);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(open && Boolean(event), dialogRef);
  const lastEventRef = useRef<AuditEvent | null>(event);
  if (event) lastEventRef.current = event;
  const activeEvent = event || lastEventRef.current;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!shouldRender || !activeEvent || typeof document === 'undefined') return null;

  const outcome = formatAuditOutcomeBadge(activeEvent.outcome);
  const matchedLink = activeEvent.temporaryLinkId
    ? temporaryLinks.find((l) => l._id === activeEvent.temporaryLinkId)
    : null;

  const relatedLinkLabel = activeEvent.temporaryLinkId
    ? matchedLink?.label || `Temporary Link (${matchedLink?.expiresAtIST || 'Recorded'})`
    : activeEvent.accessMethod === 'public_link'
    ? 'Workspace Public Link'
    : 'Not applicable';

  const personLabel =
    activeEvent.recipientName && activeEvent.recipientEmail
      ? `${activeEvent.recipientName} (${activeEvent.recipientEmail})`
      : activeEvent.recipientEmail || activeEvent.recipientName || 'Not applicable';

  const browserOsLabel = formatDeviceHeadline({
    browser: activeEvent.browser,
    os: activeEvent.os,
    device: activeEvent.device,
  });

  const displayIp = formatDisplayIp(activeEvent.ipAddress);
  const hasStateChange = Boolean(
    activeEvent.previousState || activeEvent.newState || activeEvent.reason
  );

  return createPortal(
    <div
      className="share-modal-overlay"
      data-closing={isClosing ? 'true' : 'false'}
      style={{ zIndex: 1250 }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="share-modal-box"
        data-closing={isClosing ? 'true' : 'false'}
        role="dialog"
        aria-modal="true"
        aria-labelledby="audit-event-details-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 560,
          width: 'min(560px, calc(100vw - 24px))',
          maxHeight: '88dvh',
          display: 'flex',
          flexDirection: 'column',
          margin: 'auto',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        <div
          className="share-modal-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            borderBottom: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
            flexShrink: 0,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <Activity size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            <h3
              id="audit-event-details-title"
              style={{ margin: 0, fontSize: 15.5, fontWeight: 700, color: 'var(--text-primary)' }}
            >
              {formatAuditEventLabel(activeEvent.eventType)}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close event details"
            className="share-modal-close-btn"
          >
            <X size={15} />
          </button>
        </div>

        <div
          className="share-modal-body ai-modal-content-scroll"
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
          }}
        >
          {activeEvent.details && (
            <div className="share-conditional-panel">
              <span className="label" style={{ display: 'block' }}>
                Summary
              </span>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.5 }}>
                {activeEvent.details}
              </p>
            </div>
          )}

          <div className="share-audit-detail-grid">
            <div className="share-audit-detail-cell">
              <span className="label">Outcome</span>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)' }}>
                {outcome.label}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Timestamp (IST)</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {activeEvent.timestampIST || 'Information unavailable'}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Actor</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {formatAuditActorLabel(activeEvent.actorType)}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Recipient</span>
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  overflowWrap: 'anywhere',
                }}
              >
                {personLabel}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Related Sharing Link</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {relatedLinkLabel}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Session Reference</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {activeEvent.sessionId ? 'Session recorded' : 'No session associated'}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Browser &amp; OS</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {browserOsLabel === 'Unknown browser on Unknown OS'
                  ? 'Information unavailable'
                  : browserOsLabel}
              </span>
            </div>

            <div className="share-audit-detail-cell">
              <span className="label">Network (Masked IP)</span>
              <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
                {displayIp === 'Unavailable' ? 'Information unavailable' : displayIp}
              </span>
            </div>
          </div>

          {hasStateChange && (
            <details className="share-conditional-panel">
              <summary style={{ cursor: 'pointer', fontSize: 12.5, fontWeight: 700, color: 'var(--text-secondary)' }}>
                State Change Details
              </summary>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8, fontSize: 12 }}>
                {activeEvent.reason && (
                  <div>
                    <strong>Reason:</strong> {activeEvent.reason}
                  </div>
                )}
                {activeEvent.previousState && (
                  <div>
                    <strong>Previous:</strong> {JSON.stringify(activeEvent.previousState)}
                  </div>
                )}
                {activeEvent.newState && (
                  <div>
                    <strong>New:</strong> {JSON.stringify(activeEvent.newState)}
                  </div>
                )}
              </div>
            </details>
          )}
        </div>

        <div
          className="share-modal-footer"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            borderTop: '1px solid var(--border)',
            background: 'var(--bg-elevated)',
            flexShrink: 0,
          }}
        >
          <button type="button" onClick={onClose} className="btn btn-ghost">
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
