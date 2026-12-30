'use client';
import { useState } from 'react';
import { Calendar, Check, Clock, Copy, Eye, EyeOff, Plus, RefreshCw, RotateCcw, ShieldOff } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { copyToClipboard } from '@/lib/sharingUtils';
import { showErrorToast, showSuccessToast } from '@/lib/toast';
import { TemporaryShareLinkItem } from '@/types/sharing';
import ShareActionMenu, { ShareActionMenuItem } from './ShareActionMenu';
import ShareStatusBadge from './ShareStatusBadge';

interface TemporaryLinksPanelProps {
  links: TemporaryShareLinkItem[];
  publicEnabled: boolean;
  onCreateTempLink: () => void;
  onOpenDetails: (link: TemporaryShareLinkItem) => void;
  onRequestRevoke: (link: TemporaryShareLinkItem) => void;
  onRequestRegenerate?: (link: TemporaryShareLinkItem) => void;
  onRequestRestore?: (link: TemporaryShareLinkItem) => void;
  onRequestHide: (link: TemporaryShareLinkItem) => void;
  onLinkRepaired?: () => void;
}

export default function TemporaryLinksPanel({
  links,
  publicEnabled,
  onCreateTempLink,
  onOpenDetails,
  onRequestRevoke,
  onRequestRegenerate,
  onRequestRestore,
  onRequestHide,
  onLinkRepaired,
}: TemporaryLinksPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [repairingId, setRepairingId] = useState<string | null>(null);

  return (
    <section aria-labelledby="temp-links-heading" className="share-access-subsection">
      <div className="share-subsection-header">
        <div className="share-subsection-copy">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 id="temp-links-heading" className="share-subsection-title">
              Temporary Links
            </h2>
            <span className="share-tab-count">{links.length}</span>
          </div>
          <p className="share-subsection-desc">
            Shareable links that stop working automatically at the time you choose.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateTempLink}
          className="btn btn-ghost share-compact-btn"
        >
          <Plus size={14} strokeWidth={1.75} aria-hidden="true" />
          <span>Create Temporary Link</span>
        </button>
      </div>

      {!publicEnabled && links.length > 0 && (
        <div className="share-paused-banner" role="status">
          Public sharing is off, so these temporary links are paused until you turn it back on.
        </div>
      )}

      {links.length === 0 ? (
        <div className="share-empty-state">
          <div className="share-empty-icon" aria-hidden="true">
            <Clock size={16} strokeWidth={1.75} />
          </div>
          <div className="share-empty-copy">
            <p className="share-empty-title">No temporary links yet</p>
            <p className="share-empty-desc">
              Create a time-limited link for reviews or short-term sharing.
            </p>
          </div>
        </div>
      ) : (
        <div className="share-list-surface">
          {links.map((link) => {
            const isEligible =
              link.effectiveStatus === 'active' || link.effectiveStatus === 'scheduled';
            const displayStatus =
              !publicEnabled && isEligible ? 'paused' : link.effectiveStatus;
            const hasValidShareUrl =
              Boolean(link.shareUrl) && !/\/status\/(null|undefined)$/i.test(link.shareUrl || '');
            const canCopy = link.effectiveStatus === 'active' && publicEnabled;
            const canRestore = link.effectiveStatus === 'revoked' && !link.isExpired;
            const canHide =
              link.effectiveStatus === 'expired' || link.effectiveStatus === 'revoked';

            const menuItems: ShareActionMenuItem[] = [
              {
                id: 'details',
                label: 'View Details & Activity',
                icon: <Eye size={14} strokeWidth={1.75} />,
                onSelect: () => onOpenDetails(link),
              },
              ...(isEligible
                ? [
                    {
                      id: 'edit',
                      label: 'Edit Expiration',
                      icon: <Calendar size={14} strokeWidth={1.75} />,
                      onSelect: () => onOpenDetails(link),
                    },
                    ...(onRequestRegenerate
                      ? [
                          {
                            id: 'regenerate',
                            label: 'Regenerate Link',
                            icon: <RefreshCw size={14} strokeWidth={1.75} />,
                            onSelect: () => onRequestRegenerate(link),
                          },
                        ]
                      : []),
                    {
                      id: 'revoke',
                      label: 'Revoke Link',
                      icon: <ShieldOff size={14} strokeWidth={1.75} />,
                      variant: 'danger' as const,
                      onSelect: () => onRequestRevoke(link),
                    },
                  ]
                : []),
              ...(canRestore && onRequestRestore
                ? [
                    {
                      id: 'restore',
                      label: 'Unrevoke Link',
                      icon: <RotateCcw size={14} strokeWidth={1.75} />,
                      onSelect: () => onRequestRestore(link),
                    },
                  ]
                : []),
              ...(canHide
                ? [
                    {
                      id: 'hide',
                      label: 'Hide from List',
                      icon: <EyeOff size={14} strokeWidth={1.75} />,
                      onSelect: () => onRequestHide(link),
                    },
                  ]
                : []),
            ];

            return (
              <div key={link._id} className="share-list-row">
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="share-row-primary-text">
                      {link.label || `Temporary Link (${link.createdAtIST || link.startsAtIST || '—'})`}
                    </span>
                    <ShareStatusBadge status={displayStatus} />
                  </div>
                  <div className="share-row-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} strokeWidth={1.75} aria-hidden="true" />
                      Expires{' '}
                      <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                        {link.expiresAtIST || '—'}
                      </strong>
                    </span>
                    <span>
                      Visits:{' '}
                      <strong style={{ color: 'var(--text-primary)', fontWeight: 600 }}>
                        {link.visitCount}
                      </strong>
                    </span>
                    <span>Last access: {link.lastAccessedAtIST || 'Never'}</span>
                  </div>
                </div>

                <div className="share-row-actions">
                  {canCopy && (
                    <button
                      type="button"
                      disabled={repairingId === link._id}
                      onClick={async () => {
                        if (hasValidShareUrl && link.shareUrl) {
                          if (await copyToClipboard(link.shareUrl)) {
                            setCopiedId(link._id);
                            showSuccessToast('Temporary link copied to clipboard');
                            setTimeout(() => setCopiedId(null), 2000);
                          }
                          return;
                        }

                        setRepairingId(link._id);
                        try {
                          const res = await apiFetch<{ link: TemporaryShareLinkItem; repaired: boolean }>(
                            `/api/sharing/temporary-links/${link._id}/repair`,
                            { method: 'POST' }
                          );
                          const nextUrl = res.link?.shareUrl;
                          if (nextUrl && (await copyToClipboard(nextUrl))) {
                            setCopiedId(link._id);
                            showSuccessToast(
                              res.repaired
                                ? 'Previous link was broken and has been regenerated. New link copied to clipboard.'
                                : 'Temporary link copied to clipboard'
                            );
                            setTimeout(() => setCopiedId(null), 2000);
                          }
                          onLinkRepaired?.();
                        } catch (err) {
                          showErrorToast(
                            err instanceof Error ? err.message : 'Could not regenerate broken link.'
                          );
                        } finally {
                          setRepairingId(null);
                        }
                      }}
                      className="btn btn-ghost share-compact-btn"
                    >
                      {copiedId === link._id ? <Check size={13} strokeWidth={2} aria-hidden="true" /> : <Copy size={13} strokeWidth={1.75} aria-hidden="true" />}
                      <span>
                        {repairingId === link._id
                          ? 'Repairing…'
                          : copiedId === link._id
                            ? 'Copied'
                            : 'Copy Link'}
                      </span>
                    </button>
                  )}

                  <ShareActionMenu
                    label={`Actions for ${link.label || 'temporary link'}`}
                    items={menuItems}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
