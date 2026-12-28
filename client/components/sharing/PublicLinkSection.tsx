'use client';
import { useState } from 'react';
import { Check, Copy, ExternalLink, Globe, RefreshCw } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import { PublicLinkConfig } from '@/types/sharing';
import ShareConfirmDialog from './ShareConfirmDialog';
import ShareStatusBadge from './ShareStatusBadge';

interface PublicLinkSectionProps {
  publicLink: PublicLinkConfig | null;
  onPublicUpdated: (updated: PublicLinkConfig) => void;
  onRefreshAll: () => Promise<void>;
  onError: (msg: string) => void;
}

export default function PublicLinkSection({
  publicLink,
  onPublicUpdated,
  onRefreshAll,
  onError,
}: PublicLinkSectionProps) {
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'disable' | 'regenerate' | null>(null);

  const publicEnabled = Boolean(publicLink?.isEnabled && !publicLink?.revokedAt);
  const resolvedShareUrl = (() => {
    const raw = publicLink?.shareUrl || '';
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    if (typeof window !== 'undefined' && raw.startsWith('/')) {
      return `${window.location.origin}${raw}`;
    }
    return raw;
  })();

  const updatePublicState = async (enable: boolean) => {
    if (!publicLink || busy) return;
    setBusy(true);
    try {
      const updated = await apiFetch<PublicLinkConfig>('/api/sharing/public', {
        method: 'PUT',
        body: { isEnabled: enable, mode: 'lifetime' },
      });
      onPublicUpdated(updated);
      setConfirmAction(null);
      await onRefreshAll();
      showSuccessToast(
        updated.isEnabled
          ? 'Public sharing turned on.'
          : 'Public sharing turned off.'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update Public Sharing.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerate = async () => {
    setBusy(true);
    try {
      const updated = await apiFetch<PublicLinkConfig>('/api/sharing/public/regenerate', {
        method: 'POST',
      });
      onPublicUpdated(updated);
      setConfirmAction(null);
      await onRefreshAll();
      showSuccessToast('New public link created. The old link no longer works.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to regenerate public link.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="public-link-heading" className="share-section-card">
      <div className="share-section-head">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 11, minWidth: 0 }}>
          <div className="share-section-icon" data-active={publicEnabled ? 'true' : 'false'}>
            <Globe size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <h2 id="public-link-heading" className="share-subsection-title">
                Public Link
              </h2>
              <ShareStatusBadge status={publicEnabled ? 'active' : 'disabled'} />
            </div>
            <p className="share-subsection-desc">
              {publicEnabled
                ? 'Anyone with this link can view your read-only board. Turning this off pauses both this link and all temporary links.'
                : 'Public sharing is off. Public and temporary links are paused, while people invited by email can still view.'}
            </p>
          </div>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={publicEnabled}
          aria-label={publicEnabled ? 'Turn off Public Sharing' : 'Turn on Public Sharing'}
          disabled={busy || !publicLink}
          onClick={() => {
            if (publicEnabled) {
              setConfirmAction('disable');
            } else {
              void updatePublicState(true);
            }
          }}
          className="share-toggle-switch"
          data-checked={publicEnabled ? 'true' : 'false'}
        >
          <span className="share-toggle-thumb" />
        </button>
      </div>

      {publicEnabled && publicLink && (
        <div className="share-card-enter share-public-url-panel">
          <div
            className="share-url-row"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div className="share-url-input-group">
              <input
                id="public-sharing-url"
                name="publicSharingUrl"
                type="text"
                readOnly
                aria-label="Permanent public sharing URL"
                value={resolvedShareUrl}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 30,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: 'var(--accent)',
                  fontFamily: 'monospace',
                  fontSize: 12.5,
                }}
              />
              <a
                href={resolvedShareUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Open public link in new tab"
                title="Open link"
                className="share-url-preview-link"
              >
                <ExternalLink size={14} />
              </a>
              <button
                type="button"
                disabled={!resolvedShareUrl || busy}
                onClick={async () => {
                  if (resolvedShareUrl && (await copyToClipboard(resolvedShareUrl))) {
                    setCopied(true);
                    showSuccessToast('Link copied');
                    setTimeout(() => setCopied(false), 2000);
                  }
                }}
                className="btn btn-primary"
                style={{
                  background: 'var(--accent)',
                  color: '#000000',
                  fontWeight: 700,
                  fontSize: 12.5,
                  minHeight: 30,
                  padding: '0 12px',
                  gap: 5,
                  borderRadius: 6,
                }}
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="share-public-meta-actions">
              {publicLink.lastRegeneratedAtIST && (
                <span
                  title={`Last regenerated: ${publicLink.lastRegeneratedAtIST}`}
                  style={{ fontSize: 12, color: 'var(--text-muted)' }}
                >
                  Updated {publicLink.lastRegeneratedAtIST.replace(/:\d{2}\s+(AM|PM)\s+IST$/i, ' $1')}
                </span>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmAction('regenerate')}
                className="btn btn-ghost"
                style={{
                  fontSize: 12.5,
                  minHeight: 34,
                  padding: '0 12px',
                  gap: 5,
                }}
              >
                <RefreshCw size={12} />
                Regenerate
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'disable'
            ? 'Turn off public sharing?'
            : 'Create a new public link?'
        }
        description={
          confirmAction === 'disable'
            ? 'Public and temporary links will pause, and current public visitors will be signed out. People invited by email can still view.'
            : 'The current link will stop working, and anyone using it will lose access.'
        }
        confirmLabel={confirmAction === 'disable' ? 'Turn off' : 'Create new link'}
        variant={confirmAction === 'disable' ? 'danger' : 'amber'}
        loading={busy}
        onConfirm={() => {
          if (confirmAction === 'disable') {
            void updatePublicState(false);
          } else if (confirmAction === 'regenerate') {
            void handleRegenerate();
          }
        }}
        onCancel={() => !busy && setConfirmAction(null)}
      />
    </section>
  );
}
