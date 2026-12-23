'use client';
import { useState } from 'react';
import { Calendar, Check, Clock, Copy, Eye, EyeOff, Plus, ShieldOff } from 'lucide-react';
import { copyToClipboard } from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import { TemporaryShareLinkItem } from '@/types/sharing';
import ShareActionMenu, { ShareActionMenuItem } from './ShareActionMenu';
import ShareStatusBadge from './ShareStatusBadge';

interface TemporaryLinksPanelProps {
  links: TemporaryShareLinkItem[];
  publicEnabled: boolean;
  onCreateTempLink: () => void;
  onOpenDetails: (link: TemporaryShareLinkItem) => void;
  onRequestRevoke: (link: TemporaryShareLinkItem) => void;
  onRequestHide: (link: TemporaryShareLinkItem) => void;
}

export default function TemporaryLinksPanel({
  links,
  publicEnabled,
  onCreateTempLink,
  onOpenDetails,
  onRequestRevoke,
  onRequestHide,
}: TemporaryLinksPanelProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  return (
    <section aria-labelledby="temp-links-heading" className="share-access-subsection">
      <div className="share-subsection-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 id="temp-links-heading" className="share-subsection-title">
              Temporary Links
            </h2>
            <span className="share-tab-count">{links.length}</span>
          </div>
          <p className="share-subsection-desc">
            Time-limited public links that expire automatically on schedule.
          </p>
        </div>

        <button
          type="button"
          onClick={onCreateTempLink}
          className="btn btn-ghost"
          style={{ fontSize: 12.5, gap: 5, flexShrink: 0 }}
        >
          <Plus size={14} />
          New Temporary Link
        </button>
      </div>

      {!publicEnabled && links.length > 0 && (
        <div className="share-paused-banner" role="status">
          Public Sharing is turned off — all Temporary Links below are paused until Public Sharing is re-enabled.
        </div>
      )}

      {links.length === 0 ? (
        <div className="share-empty-box">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No temporary links created yet.
          </p>
          <button
            type="button"
            onClick={onCreateTempLink}
            className="btn btn-ghost"
            style={{ marginTop: 10, fontSize: 12.5, gap: 5 }}
          >
            <Plus size={14} />
            Create Temporary Link
          </button>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {links.map((link) => {
            const isEligible =
              link.effectiveStatus === 'active' || link.effectiveStatus === 'scheduled';
            const displayStatus =
              !publicEnabled && isEligible ? 'paused' : link.effectiveStatus;
            const canCopy = link.effectiveStatus === 'active' && publicEnabled && Boolean(link.shareUrl);
            const canHide =
              link.effectiveStatus === 'expired' || link.effectiveStatus === 'revoked';

            const menuItems: ShareActionMenuItem[] = [
              {
                id: 'details',
                label: 'View Details & Activity',
                icon: <Eye size={14} />,
                onSelect: () => onOpenDetails(link),
              },
              ...(isEligible
                ? [
                    {
                      id: 'edit',
                      label: 'Edit Expiration',
                      icon: <Calendar size={14} />,
                      onSelect: () => onOpenDetails(link),
                    },
                    {
                      id: 'revoke',
                      label: 'Revoke Link',
                      icon: <ShieldOff size={14} />,
                      variant: 'danger' as const,
                      onSelect: () => onRequestRevoke(link),
                    },
                  ]
                : []),
              ...(canHide
                ? [
                    {
                      id: 'hide',
                      label: 'Hide from List',
                      icon: <EyeOff size={14} />,
                      onSelect: () => onRequestHide(link),
                    },
                  ]
                : []),
            ];

            return (
              <div key={link._id} className="share-interactive-card share-row-card">
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                      {link.label || `Temporary Link (${link.createdAtIST || link.startsAtIST || '—'})`}
                    </span>
                    <ShareStatusBadge status={displayStatus} />
                  </div>
                  <div className="share-row-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} />
                      Expires:{' '}
                      <strong style={{ color: 'var(--text-primary)' }}>
                        {link.expiresAtIST || '—'}
                      </strong>
                    </span>
                    <span>
                      Visits: <strong style={{ color: 'var(--text-primary)' }}>{link.visitCount}</strong>
                    </span>
                    <span>Last access: {link.lastAccessedAtIST || 'Never'}</span>
                  </div>
                </div>

                <div className="share-row-actions">
                  {canCopy && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (link.shareUrl && (await copyToClipboard(link.shareUrl))) {
                          setCopiedId(link._id);
                          showSuccessToast('Temporary link copied to clipboard');
                          setTimeout(() => setCopiedId(null), 2000);
                        }
                      }}
                      className="btn btn-ghost"
                      style={{ fontSize: 12.5, gap: 5 }}
                    >
                      {copiedId === link._id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === link._id ? 'Copied' : 'Copy Link'}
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
