'use client';
import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ChevronLeft,
  ChevronRight,
  Eye,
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
      showSuccessToast('Activity history cleared from view. Active sessions remain connected.');
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to clear activity history.');
    } finally {
      setClearing(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="share-devices-toolbar">
        <div>
          <h2 className="share-subsection-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <Activity size={15} />
            Activity History
          </h2>
          <p className="share-subsection-desc">
            Readable log of access grants, sign-ins, failed attempts, and revocations.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={loadAudits}
            disabled={loading || clearing}
            className="btn btn-ghost"
            style={{ fontSize: 12, gap: 5 }}
          >
            <RefreshCw size={13} />
            Refresh
          </button>

          {audits.length > 0 && (
            <button
              type="button"
              disabled={clearing}
              onClick={() => setConfirmClear(true)}
              className="btn btn-ghost"
              style={{ fontSize: 12, gap: 5, color: 'var(--text-secondary)' }}
            >
              <Trash2 size={13} />
              Clear History
            </button>
          )}
        </div>
      </div>

      <div className="share-audit-filters-grid">
        <div style={{ position: 'relative' }}>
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
            aria-label="Search activity history"
            className="input"
            placeholder="Search name, email, or details..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            style={{ width: '100%', paddingLeft: 32 }}
          />
        </div>

        <select
          aria-label="Filter by person"
          className="input"
          value={recipientId}
          onChange={(e) => {
            setPage(1);
            setRecipientId(e.target.value);
          }}
        >
          <option value="">All People</option>
          {recipients.map((r) => (
            <option key={r._id} value={r._id}>
              {r.name} ({r.email})
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by event type"
          className="input"
          value={eventType}
          onChange={(e) => {
            setPage(1);
            setEventType(e.target.value);
          }}
        >
          {EVENT_TYPE_OPTIONS.map((opt) => (
            <option key={opt.value || 'all'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by outcome"
          className="input"
          value={outcome}
          onChange={(e) => {
            setPage(1);
            setOutcome(e.target.value as 'all' | 'success' | 'failure' | 'blocked');
          }}
        >
          <option value="all">All Outcomes</option>
          <option value="success">Success</option>
          <option value="failure">Failed</option>
          <option value="blocked">Denied</option>
        </select>

        <div className="share-audit-date-field">
          <label htmlFor="audit-from-date" className="share-sr-only">
            From date
          </label>
          <input
            id="audit-from-date"
            type="date"
            aria-label="Filter from date"
            title="From date"
            className="input"
            value={startDate}
            onChange={(e) => {
              setPage(1);
              setStartDate(e.target.value);
            }}
          />
        </div>

        <div className="share-audit-date-field">
          <label htmlFor="audit-to-date" className="share-sr-only">
            To date
          </label>
          <input
            id="audit-to-date"
            type="date"
            aria-label="Filter to date"
            title="To date"
            className="input"
            value={endDate}
            onChange={(e) => {
              setPage(1);
              setEndDate(e.target.value);
            }}
          />
        </div>

        <input
          type="text"
          aria-label="Filter by session ID"
          className="input"
          placeholder="Session ID (optional)"
          value={sessionIdFilter}
          onChange={(e) => {
            setPage(1);
            setSessionIdFilter(e.target.value);
          }}
        />
      </div>

      {loading && audits.length === 0 ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="skeleton" style={{ width: '100%', height: 68, borderRadius: 10 }} />
          <div className="skeleton" style={{ width: '100%', height: 68, borderRadius: 10 }} />
          <div className="skeleton" style={{ width: '100%', height: 68, borderRadius: 10 }} />
        </div>
      ) : audits.length === 0 ? (
        <div className="share-empty-box">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            No matching activity events found.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {audits.map((audit) => {
            const outcomeInfo = formatAuditOutcomeBadge(audit.outcome);
            const browserOs = formatDeviceHeadline({
              browser: audit.browser,
              os: audit.os,
              device: audit.device,
            });
            const ip = formatDisplayIp(audit.ipAddress);

            return (
              <div key={audit._id} className="share-interactive-card share-row-card">
                <div style={{ minWidth: 0, flex: '1 1 260px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: 'var(--text-primary)' }}>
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
                    className="btn btn-ghost"
                    style={{ fontSize: 12, gap: 5 }}
                  >
                    <Eye size={13} />
                    Details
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
        title="Clear Visible Activity History?"
        description="This hides older activity events from your view while preserving all underlying audit records in the database. Active browser sessions, recipients, and sharing links will not be signed out or revoked."
        confirmLabel="Clear History"
        variant="amber"
        loading={clearing}
        onConfirm={handleClearVisibleHistory}
        onCancel={() => !clearing && setConfirmClear(false)}
      />
    </div>
  );
}
