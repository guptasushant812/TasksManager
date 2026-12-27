'use client';
import { Globe, Laptop, Link2, Plus, Users } from 'lucide-react';

interface SharingOverviewBarProps {
  loading: boolean;
  publicEnabled: boolean;
  activeTempLinksCount: number;
  activeRecipientsCount: number;
  connectedSessionsCount: number;
  onOpenCreateShare: () => void;
}

export default function SharingOverviewBar({
  loading,
  publicEnabled,
  activeTempLinksCount,
  activeRecipientsCount,
  connectedSessionsCount,
  onOpenCreateShare,
}: SharingOverviewBarProps) {
  return (
    <div className="share-overview-bar">
      <div className="share-overview-copy">
        <h1 className="share-overview-title">Share &amp; Access</h1>
        <p className="share-overview-subtitle">
          Control who can view your read-only task board, monitor active sessions, and manage security.
        </p>

        {loading ? (
          <div aria-hidden="true" className="share-overview-pills">
            <div className="skeleton" style={{ width: 112, height: 26, borderRadius: 999 }} />
            <div className="skeleton" style={{ width: 126, height: 26, borderRadius: 999 }} />
            <div className="skeleton" style={{ width: 138, height: 26, borderRadius: 999 }} />
          </div>
        ) : (
          <div className="share-overview-pills">
            <span
              className="share-overview-pill"
              data-active={publicEnabled ? 'true' : 'false'}
            >
              <Globe size={12} />
              Public Sharing: {publicEnabled ? 'Active' : 'Off'}
            </span>
            <span className="share-overview-pill">
              <Link2 size={12} />
              {activeTempLinksCount} Active Temp {activeTempLinksCount === 1 ? 'Link' : 'Links'}
            </span>
            <span className="share-overview-pill">
              <Users size={12} />
              {activeRecipientsCount} Active {activeRecipientsCount === 1 ? 'Person' : 'People'}
            </span>
            {connectedSessionsCount > 0 && (
              <span className="share-overview-pill" data-active="true">
                <Laptop size={12} />
                {connectedSessionsCount} Active {connectedSessionsCount === 1 ? 'Session' : 'Sessions'}
              </span>
            )}
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={onOpenCreateShare}
        className="btn btn-primary share-create-cta"
      >
        <Plus size={16} />
        <span>Create Share</span>
      </button>
    </div>
  );
}
