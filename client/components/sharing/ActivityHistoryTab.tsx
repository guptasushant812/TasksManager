'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  formatAuditActorLabel,
  formatAuditEventLabel,
  formatAuditOutcomeBadge,
  formatDeviceHeadline,
  formatDisplayIp,
} from '@/lib/sharingUtils';
import { showSuccessToast } from '@/lib/toast';
import {
  AuditEvent,
  AuditPagination,
  RecipientItem,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import AuditEventDetailsModal from './AuditEventDetailsModal';
import ShareConfirmDialog from './ShareConfirmDialog';
import ShareStatusBadge from './ShareStatusBadge';

interface ActivityHistoryTabProps {
  recipients: RecipientItem[];
  temporaryLinks: TemporaryShareLinkItem[];
  onError: (msg: string) => void;
}

const EVENT_TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All Event Types' },
  { value: 'recipient_added', label: 'Access granted to recipient' },
  { value: 'pin_verified', label: 'Recipient signed in' },
  { value: 'pin_failed', label: 'Failed PIN verification' },
  { value: 'pin_locked', label: 'Access temporarily locked' },
  { value: 'pin_regenerated', label: 'Access PIN changed' },
  { value: 'recipient_revoked', label: 'Recipient access revoked' },
  { value: 'recipient_restored', label: 'Recipient access restored' },
  { value: 'recipient_hidden', label: 'Recipient hidden from list' },
  { value: 'public_link_enabled', label: 'Public sharing enabled' },
  { value: 'public_link_disabled', label: 'Public sharing paused' },
  { value: 'public_link_token_regenerated', label: 'Public link regenerated' },
  { value: 'public_link_visited', label: 'Public link opened' },
  { value: 'temporary_link_created', label: 'Temporary link created' },
  { value: 'temporary_link_regenerated', label: 'Temporary link regenerated' },
  { value: 'temporary_link_restored', label: 'Temporary link unrevoked' },
  { value: 'temporary_link_updated', label: 'Temporary link updated' },
  { value: 'temporary_link_revoked', label: 'Temporary link revoked' },
  { value: 'temporary_link_visited', label: 'Temporary link opened' },
  { value: 'session_created', label: 'Browser session started' },
  { value: 'session_replaced', label: 'Previous session replaced' },
  { value: 'session_revoked', label: 'Browser session signed out' },
  { value: 'session_expired', label: 'Browser session expired' },
  { value: 'manual_logout', label: 'Viewer signed out' },
  { value: 'history_cleared', label: 'History cleared from view' },
];

export default function ActivityHistoryTab({
  recipients,
  temporaryLinks,
  onError,
}: ActivityHistoryTabProps) {
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [pagination, setPagination] = useState<AuditPagination>({
    page: 1,
    limit: 20,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [clearing, setClearing] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [selectedEvent, setSelectedEvent] = useState<AuditEvent | null>(null);

  const [search, setSearch] = useState('');
  const [recipientId, setRecipientId] = useState('');
  const [eventType, setEventType] = useState('');
  const [outcome, setOutcome] = useState<'all' | 'success' | 'failure' | 'blocked'>('all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sessionIdFilter, setSessionIdFilter] = useState('');
  const [page, setPage] = useState(1);

  const loadAudits = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: '20',
      });
      if (search.trim()) params.set('search', search.trim());
      if (recipientId) params.set('recipientId', recipientId);
      if (eventType) params.set('eventType', eventType);
      if (outcome !== 'all') params.set('outcome', outcome);
      if (startDate) params.set('startDate', startDate);
      if (endDate) params.set('endDate', endDate);
      if (sessionIdFilter.trim()) params.set('sessionId', sessionIdFilter.trim());

      const res = await apiFetch<{ logs: AuditEvent[]; pagination: AuditPagination }>(
        `/api/sharing/audit-logs?${params.toString()}`
      );
      setAudits(Array.isArray(res.logs) ? res.logs : []);
      if (res.pagination) {
        setPagination(res.pagination);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load activity history.');
    } finally {
      setLoading(false);
    }
  }, [page, search, recipientId, eventType, outcome, startDate, endDate, sessionIdFilter, onError]);

  useEffect(() => {
    loadAudits();
  }, [loadAudits]);

  const handleClearVisibleHistory = async () => {
    setClearing(true);
    try {
      await apiFetch('/api/sharing/history/clear', {
        method: 'POST',
        body: {
          scope: 'all',
          terminateSharedSessions: false,
        },
      });
      setConfirmClear(false);
      setPage(1);
      await loadAudits();
      showSuccessToast('Activity history cleared. Active sessions remain signed in.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to clear activity history.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="share-subsection-header">
        <div className="share-subsection-copy">
          <h2 className="share-subsection-title">Activity History</h2>
          <p className="share-subsection-desc">
            Timeline of link visits, sign-ins, blocked attempts, and access changes.
          </p>
        </div>

        <div className="share-row-actions">
          <button
            type="button"
            onClick={loadAudits}
            disabled={loading || clearing}
            className="btn btn-ghost share-compact-btn"
          >
            <RefreshCw size={13} strokeWidth={1.75} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          {audits.length > 0 && (
            <button
              type="button"
              disabled={clearing}
              onClick={() => setConfirmClear(true)}
              className="btn btn-ghost share-compact-btn"
            >
              <Trash2 size={13} strokeWidth={1.75} aria-hidden="true" />
              <span>Clear History</span>
            </button>
          )}
        </div>
      </div>

      <div className="share-filter-bar">
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <label htmlFor="activity-history-search" className="sr-only">
            Search activity history
          </label>
          <Search
            size={14}
            strokeWidth={1.75}
            aria-hidden="true"
            style={{
              position: 'absolute',
              left: 11,
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--text-muted)',
            }}
          />
          <input
            id="activity-history-search"
            name="activityHistorySearch"
            type="text"
            aria-label="Search activity history"
            className="input"
            placeholder="Search activity, email, or details..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            style={{ width: '100%', paddingLeft: 34 }}
          />
        </div>

        <label htmlFor="activity-history-outcome" className="sr-only">
          Filter by outcome
        </label>
        <select
          id="activity-history-outcome"
          name="activityHistoryOutcome"
          className="input share-select"
          value={outcome}
          onChange={(e) => {
            setPage(1);
            setOutcome(e.target.value as 'all' | 'success' | 'failure' | 'blocked');
          }}
          style={{ minWidth: 160 }}
        >
          <option value="all">All Outcomes</option>
          <option value="success">Success</option>
          <option value="failure">Failed</option>
          <option value="blocked">Blocked / Denied</option>
        </select>
      </div>

      {loading && audits.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="skeleton" style={{ width: '100%', height: 64, borderRadius: 10 }} />
          <div className="skeleton" style={{ width: '100%', height: 64, borderRadius: 10 }} />
          <div className="skeleton" style={{ width: '100%', height: 64, borderRadius: 10 }} />
        </div>
      ) : audits.length === 0 ? (
        <div className="share-empty-state">
          <div className="share-empty-icon" aria-hidden="true">
            <History size={16} strokeWidth={1.75} />
          </div>
          <div className="share-empty-copy">
            <p className="share-empty-title">No matching activity found</p>
            <p className="share-empty-desc">
              Link visits, sign-in attempts, and access changes will appear here.
            </p>
          </div>
        </div>
      ) : (
        <div className="share-list-surface">
          {audits.map((audit) => {
            const outcomeInfo = formatAuditOutcomeBadge(audit.outcome);
            const browserOs = formatDeviceHeadline({
              browser: audit.browser,
              os: audit.os,
              device: audit.device,
            });
            const ip = formatDisplayIp(audit.ipAddress);

            return (
              <div key={audit._id} className="share-list-row">
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="share-row-primary-text">
                      {formatAuditEventLabel(audit.eventType)}
                    </span>
                    <ShareStatusBadge status={outcomeInfo.badgeKey} />
                  </div>

                  {audit.details && (
                    <div
                      style={{
                        fontSize: 12.5,
                        color: 'var(--text-secondary)',
                        marginTop: 3,
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {audit.details}
                    </div>
                  )}

                  <div className="share-row-meta">
                    <span>{audit.timestampIST || 'Information unavailable'}</span>
                    <span>Actor: {formatAuditActorLabel(audit.actorType)}</span>
                    {(audit.recipientName || audit.recipientEmail) && (
                      <span>
                        Person: {audit.recipientName || audit.recipientEmail}
                      </span>
                    )}
                    <span>
                      {browserOs === 'Unknown browser on Unknown OS'
                        ? 'Browser unavailable'
                        : browserOs}
                    </span>
                    <span>Network: {ip === 'Unavailable' ? 'Unavailable' : ip}</span>
                  </div>
                </div>

                <div className="share-row-actions">
                  <button
                    type="button"
                    onClick={() => setSelectedEvent(audit)}
                    className="btn btn-ghost share-compact-btn"
                  >
                    <Eye size={13} strokeWidth={1.75} aria-hidden="true" />
                    <span>Details</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {pagination.totalPages > 1 && (
        <div className="share-pagination-bar">
          <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
            Page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong> (
            {pagination.total} events)
          </span>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn btn-ghost"
              style={{ fontSize: 12, gap: 4 }}
            >
              <ChevronLeft size={14} />
              Previous
            </button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages || loading}
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
              className="btn btn-ghost"
              style={{ fontSize: 12, gap: 4 }}
            >
              Next
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      )}

      <AuditEventDetailsModal
        open={selectedEvent !== null}
        event={selectedEvent}
        temporaryLinks={temporaryLinks}
        onClose={() => setSelectedEvent(null)}
      />

      <ShareConfirmDialog
        open={confirmClear}
        title="Clear Activity History?"
        description="This removes these events from your view without signing anyone out or turning off any sharing links."
        confirmLabel="Clear History"
        variant="amber"
        loading={clearing}
        onConfirm={handleClearVisibleHistory}
        onCancel={() => !clearing && setConfirmClear(false)}
      />
    </div>
  );
}
