'use client';
import { useState } from 'react';
import { Check, Copy, Globe, RefreshCw } from 'lucide-react';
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
          ? 'Public Sharing enabled. Eligible links are active.'
          : 'Public Sharing paused. Public and temporary links are disabled.'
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
      showSuccessToast('Public link regenerated. Previous URL is now invalid.');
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
                ? 'Anyone with this permanent link can view your read-only board. Turning Public Sharing off pauses both this link and all Temporary Links.'
                : 'Public Sharing is turned off. Both the permanent Public Link and all Temporary Links are paused. Private email recipients remain unaffected.'}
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
          <div className="share-url-row" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              type="text"
              readOnly
              aria-label="Permanent public sharing URL"
              className="input"
              value={resolvedShareUrl}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              style={{ flex: '1 1 240px', fontFamily: 'monospace', fontSize: 12.5 }}
            />
            <button
              type="button"
              disabled={!resolvedShareUrl || busy}
              onClick={async () => {
                if (resolvedShareUrl && (await copyToClipboard(resolvedShareUrl))) {
                  setCopied(true);
                  showSuccessToast('Public link copied to clipboard');
                  setTimeout(() => setCopied(false), 2000);
                }
              }}
              className="btn btn-primary"
              style={{
                background: 'var(--accent)',
                color: '#000000',
                fontWeight: 800,
                gap: 6,
              }}
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy Link'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmAction('regenerate')}
              className="btn btn-ghost"
              style={{ gap: 5 }}
            >
              <RefreshCw size={13} />
              Regenerate Link
            </button>
          </div>
          {publicLink.lastRegeneratedAtIST && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
              Last regenerated: {publicLink.lastRegeneratedAtIST}
            </div>
          )}
        </div>
      )}

      <ShareConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction === 'disable'
            ? 'Turn Off Public Sharing?'
            : 'Regenerate Permanent Public Link?'
        }
        description={
          confirmAction === 'disable'
            ? 'Turning off Public Sharing pauses both the permanent Public Link and all Temporary Links, and signs out active public visitors. Re-enabling later restores only eligible, unexpired, non-revoked links. Private email recipients are unaffected.'
            : 'The current permanent Public Link will stop working immediately and active visitors using it will be signed out.'
        }
        confirmLabel={confirmAction === 'disable' ? 'Turn Off Public Sharing' : 'Regenerate Link'}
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
