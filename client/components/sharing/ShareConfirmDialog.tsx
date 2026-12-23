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
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, loading, onCancel]);

  if (!shouldRender || typeof document === 'undefined') return null;

  const isDanger = variant === 'danger';

  return createPortal(
    <div
      className="share-modal-overlay"
      data-closing={isClosing ? 'true' : 'false'}
      style={{ zIndex: 1300 }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="share-modal-box"
        data-closing={isClosing ? 'true' : 'false'}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="share-confirm-title"
        aria-describedby="share-confirm-desc"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 440,
          width: 'min(440px, calc(100vw - 24px))',
          margin: 'auto',
          padding: 0,
          overflow: 'hidden',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-lg)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 18px',
            borderBottom: '1px solid var(--border)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <AlertTriangle
              size={17}
              style={{ color: isDanger ? 'var(--high)' : 'var(--medium)', flexShrink: 0 }}
            />
            <h3
              id="share-confirm-title"
              style={{ margin: 0, fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            aria-label="Close confirmation dialog"
            style={{
              width: 30,
              height: 30,
              borderRadius: 'var(--radius-md)',
              border: '1px solid var(--border)',
              background: 'var(--bg-elevated)',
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

        <div style={{ padding: '16px 20px' }}>
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 'var(--radius-lg)',
              background: isDanger ? 'var(--high-bg)' : 'rgba(245, 158, 11, 0.1)',
              border: `1px solid ${
                isDanger ? 'rgba(239, 68, 68, 0.35)' : 'rgba(245, 158, 11, 0.35)'
              }`,
            }}
          >
            <p
              id="share-confirm-desc"
              style={{
                margin: 0,
                fontSize: 13,
                lineHeight: 1.5,
                color: 'var(--text-secondary)',
              }}
            >
              {description}
            </p>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '12px 20px',
            borderTop: '1px solid var(--border)',
            background: 'var(--bg-surface)',
          }}
        >
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
            disabled={loading}
          >
            Cancel
          </button>
          <button
            type="button"
            className={isDanger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
            disabled={loading}
            style={
              isDanger
                ? { fontWeight: 800, minHeight: 38, padding: '7px 16px' }
                : {
                    background: 'var(--accent)',
                    color: '#000000',
                    fontWeight: 800,
                    minHeight: 38,
                    padding: '7px 16px',
                  }
            }
          >
            {loading ? 'Processing...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
