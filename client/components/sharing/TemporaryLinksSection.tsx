'use client';
import { useState } from 'react';
import { Calendar, Check, Clock, Copy, Eye } from 'lucide-react';
import { copyToClipboard } from '@/lib/sharingUtils';
import { TemporaryShareLinkItem } from '@/types/sharing';
import ShareStatusBadge from './ShareStatusBadge';

interface TemporaryLinksSectionProps {
  links: TemporaryShareLinkItem[];
  publicEnabled: boolean;
  onOpenDetails: (link: TemporaryShareLinkItem) => void;
  onRequestRevoke: (link: TemporaryShareLinkItem) => void;
}

export default function TemporaryLinksSection({
  links,
  publicEnabled,
  onOpenDetails,
  onRequestRevoke,
}: TemporaryLinksSectionProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (links.length === 0) {
    return (
      <div
        style={{
          padding: '32px 16px',
          textAlign: 'center',
          borderRadius: 'var(--radius-md)',
          border: '1px dashed var(--border)',
          color: 'var(--text-secondary)',
          fontSize: 13.5,
        }}
      >
        No temporary links created yet. Use Public Access above to create one.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {links.map((link) => {
        const isActive = link.effectiveStatus === 'active';

        return (
          <div
            key={link._id}
            className="share-interactive-card"
            style={{
              padding: '14px 16px',
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 260px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
                  Created {link.createdAtIST || link.startsAtIST || '—'}
                </span>
                <ShareStatusBadge status={link.effectiveStatus} />
              </div>
              <div
                style={{
                  display: 'flex',
                  gap: 14,
                  flexWrap: 'wrap',
                  marginTop: 6,
                  fontSize: 11.5,
                  color: 'var(--text-muted)',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Clock size={12} />
                  Expires:{' '}
                  <strong style={{ color: 'var(--text-primary)' }}>
                    {link.expiresAtIST || '—'}
                  </strong>
                </span>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Calendar size={12} />
                  Last access: {link.lastAccessedAtIST || 'Never'}
                </span>
                <span>
                  Visits: <strong style={{ color: 'var(--text-primary)' }}>{link.visitCount}</strong>
                </span>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {isActive && publicEnabled && link.shareUrl && (
                <button
                  type="button"
                  onClick={async () => {
                    if (link.shareUrl && (await copyToClipboard(link.shareUrl))) {
                      setCopiedId(link._id);
                      setTimeout(() => setCopiedId(null), 2000);
                    }
                  }}
                  className="btn btn-ghost"
                  style={{ fontSize: 12.5, gap: 5 }}
                >
                  {copiedId === link._id ? <Check size={13} /> : <Copy size={13} />}
                  {copiedId === link._id ? 'Copied' : 'Copy URL'}
                </button>
              )}

              <button
                type="button"
                onClick={() => onOpenDetails(link)}
                className="btn btn-ghost"
                style={{ fontSize: 12.5, gap: 5 }}
              >
                <Eye size={13} />
                View Details
              </button>

              {isActive && (
                <button
                  type="button"
                  onClick={() => onRequestRevoke(link)}
                  className="btn btn-ghost"
                  style={{
                    fontSize: 12.5,
                    color: 'var(--high)',
                    borderColor: 'rgba(239, 68, 68, 0.35)',
                  }}
                >
                  Revoke Link
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
