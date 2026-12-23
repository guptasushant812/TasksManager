'use client';
import { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Copy,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldOff,
} from 'lucide-react';
import { copyToClipboard } from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import { RecipientItem } from '@/types/sharing';
import ShareActionMenu, { ShareActionMenuItem } from './ShareActionMenu';
import ShareStatusBadge from './ShareStatusBadge';

interface RecipientsPanelProps {
  recipients: RecipientItem[];
  onAddPerson: () => void;
  onOpenDetails: (recipient: RecipientItem) => void;
  onEditAccess: (recipient: RecipientItem, mode: 'edit' | 'restore') => void;
  onRequestResetPin: (recipient: RecipientItem) => void;
  onRequestRevoke: (recipient: RecipientItem) => void;
  onRequestHide: (recipient: RecipientItem) => void;
}

type FilterKind = 'all' | 'active' | 'inactive';

export default function RecipientsPanel({
  recipients,
  onAddPerson,
  onOpenDetails,
  onEditAccess,
  onRequestResetPin,
  onRequestRevoke,
  onRequestHide,
}: RecipientsPanelProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recipients.filter((r) => {
      const isInactive = r.effectiveStatus === 'expired' || r.effectiveStatus === 'revoked';
      if (filter === 'active' && isInactive) return false;
      if (filter === 'inactive' && !isInactive) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || r.email.toLowerCase().includes(q);
    });
  }, [recipients, search, filter]);

  return (
    <section aria-labelledby="people-access-heading" className="share-access-subsection">
      <div className="share-subsection-header">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <h2 id="people-access-heading" className="share-subsection-title">
              People with Access
            </h2>
            <span className="share-tab-count">{recipients.length}</span>
          </div>
          <p className="share-subsection-desc">
            Specific people who sign in with their email and a reusable 4-digit Access PIN.
          </p>
        </div>

        <button
          type="button"
          onClick={onAddPerson}
          className="btn btn-ghost"
          style={{ fontSize: 12.5, gap: 5, flexShrink: 0 }}
        >
          <Plus size={14} />
          Add Person
        </button>
      </div>

      {recipients.length > 0 && (
        <div className="share-filter-bar">
          <div style={{ position: 'relative', flex: '1 1 220px' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
              }}
            />
            <input
              type="text"
              aria-label="Search people with access"
              className="input"
              placeholder="Search by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%', paddingLeft: 32 }}
            />
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'active', label: 'Active' },
                { id: 'inactive', label: 'Expired / Revoked' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className="btn btn-ghost"
                style={{
                  fontSize: 12,
                  padding: '5px 10px',
                  borderColor: filter === opt.id ? 'var(--accent)' : 'var(--border)',
                  color: filter === opt.id ? 'var(--accent)' : 'var(--text-secondary)',
                  background: filter === opt.id ? 'var(--accent-subtle)' : 'transparent',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {recipients.length === 0 ? (
        <div className="share-empty-box">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No people have been granted private access yet.
          </p>
          <button
            type="button"
            onClick={onAddPerson}
            className="btn btn-ghost"
            style={{ marginTop: 10, fontSize: 12.5, gap: 5 }}
          >
            <Plus size={14} />
            Add Person
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="share-empty-box">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No recipients match your current search or filter.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((rec) => {
            const isEligible =
              rec.effectiveStatus === 'active' ||
              rec.effectiveStatus === 'expiring_soon' ||
              rec.effectiveStatus === 'scheduled';
            const canHide =
              rec.effectiveStatus === 'revoked' || rec.effectiveStatus === 'expired';
            const initials = rec.name
              .split(' ')
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() || '')
              .join('');

            const menuItems: ShareActionMenuItem[] = [
              {
                id: 'details',
                label: 'View Details & Devices',
                icon: <Eye size={14} />,
                onSelect: () => onOpenDetails(rec),
              },
              ...(isEligible
                ? [
                    {
                      id: 'edit',
                      label: 'Edit Access Window',
                      icon: <Calendar size={14} />,
                      onSelect: () => onEditAccess(rec, 'edit'),
                    },
                    {
                      id: 'reset-pin',
                      label: 'Reset Access PIN',
                      icon: <RefreshCw size={14} />,
                      onSelect: () => onRequestResetPin(rec),
                    },
                    {
                      id: 'revoke',
                      label: 'Revoke Access',
                      icon: <ShieldOff size={14} />,
                      variant: 'danger' as const,
                      onSelect: () => onRequestRevoke(rec),
                    },
                  ]
                : [
                    {
                      id: 'restore',
                      label: 'Restore Access',
                      icon: <RotateCcw size={14} />,
                      variant: 'accent' as const,
                      onSelect: () => onEditAccess(rec, 'restore'),
                    },
                  ]),
              ...(canHide
                ? [
                    {
                      id: 'hide',
                      label: 'Hide from List',
                      icon: <EyeOff size={14} />,
                      onSelect: () => onRequestHide(rec),
                    },
                  ]
                : []),
            ];

            return (
              <div key={rec._id} className="share-interactive-card share-row-card">
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: '1 1 260px' }}>
                  <div className="share-avatar-circle">{initials || '?'}</div>

                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: 'var(--text-primary)' }}>
                        {rec.name}
                      </span>
                      <ShareStatusBadge status={rec.effectiveStatus} />
                      {rec.activeSessionCount > 0 && (
                        <span className="share-connected-dot">
                          <span className="share-connected-pulse" />
                          Connected
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 12.5,
                        color: 'var(--text-secondary)',
                        marginTop: 2,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {rec.email}
                    </div>
                    <div className="share-row-meta">
                      <span>
                        Expires:{' '}
                        <strong style={{ color: 'var(--text-primary)' }}>
                          {rec.expiresAtIST || 'Lifetime'}
                        </strong>
                      </span>
                      <span>Last active: {rec.lastAccessedAtIST || 'Never'}</span>
                    </div>
                  </div>
                </div>

                <div className="share-row-actions">
                  {isEligible && (rec.accessUrl || rec.portalToken) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const url =
                          rec.accessUrl ||
                          (typeof window !== 'undefined' && rec.portalToken
                            ? `${window.location.origin}/status/${rec.portalToken}`
                            : '');
                        if (url && (await copyToClipboard(url))) {
                          setCopiedId(rec._id);
                          showSuccessToast('Portal link copied to clipboard');
                          setTimeout(() => setCopiedId(null), 2000);
                        }
                      }}
                      className="btn btn-ghost"
                      style={{ fontSize: 12.5, gap: 5 }}
                    >
                      {copiedId === rec._id ? <Check size={13} /> : <Copy size={13} />}
                      {copiedId === rec._id ? 'Copied' : 'Copy Link'}
                    </button>
                  )}

                  <ShareActionMenu label={`Actions for ${rec.name}`} items={menuItems} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
