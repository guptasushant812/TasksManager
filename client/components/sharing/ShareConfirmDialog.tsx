'use client';
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';
import { useDialogFocus } from '@/hooks/useDialogFocus';

interface ShareConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  variant?: 'amber' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function ShareConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  variant = 'amber',
  loading = false,
  onConfirm,
  onCancel,
}: ShareConfirmDialogProps) {
  const { shouldRender, isClosing } = useAnimatedPresence(open, 180);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(open, dialogRef);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, loading, onCancel]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const isDanger = variant === 'danger';

  return createPortal(
    <div
      className="share-modal-overlay"
      data-closing={isClosing ? 'true' : 'false'}
      onClick={() => {
        if (!loading) onCancel();
      }}
      style={{ zIndex: 1300 }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="share-modal-box share-confirm-box"
        data-closing={isClosing ? 'true' : 'false'}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="share-confirm-title"
        aria-describedby="share-confirm-desc"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 456,
          width: 'min(456px, calc(100vw - 24px))',
          margin: 'auto',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        <div className="share-confirm-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              className="share-confirm-icon"
              style={{
                background: isDanger ? 'rgba(239, 68, 68, 0.12)' : 'rgba(245, 158, 11, 0.14)',
                color: isDanger ? 'var(--high)' : 'var(--medium)',
                border: isDanger ? '1px solid rgba(239, 68, 68, 0.24)' : '1px solid rgba(245, 158, 11, 0.24)',
              }}
            >
              <AlertTriangle size={16} aria-hidden="true" />
            </div>
            <h3
              id="share-confirm-title"
              style={{ margin: 0, fontSize: 16, fontWeight: 700, lineHeight: 1.3, color: 'var(--text-primary)' }}
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            className="share-confirm-close-btn"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close dialog"
            style={{
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.45 : 1,
            }}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="share-confirm-body">
          <p
            id="share-confirm-desc"
            style={{
              margin: 0,
              fontSize: 13.5,
              lineHeight: 1.6,
              color: 'var(--text-secondary)',
            }}
          >
            {description}
          </p>
        </div>

        <div className="share-confirm-footer">
          <button
            type="button"
            className="btn btn-ghost share-confirm-btn"
            onClick={onCancel}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`btn share-confirm-btn ${isDanger ? 'btn-danger' : 'share-btn-amber'}`}
            onClick={onConfirm}
            disabled={loading}
            style={{ cursor: loading ? 'wait' : undefined }}
          >
            {loading ? 'Please wait...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
