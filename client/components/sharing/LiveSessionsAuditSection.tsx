'use client';
import { useCallback, useEffect, useState } from 'react';
import { Laptop, LogOut, RefreshCw, Search } from 'lucide-react';
import { apiFetch } from '@/lib/api';
import { formatDisplayIp } from '@/lib/sharingUtils';
import { AuditEvent, SharedSessionItem } from '@/types/sharing';
import AuditTimelineList from './AuditTimelineList';
import ShareConfirmDialog from './ShareConfirmDialog';

interface LiveSessionsAuditSectionProps {
  onRefreshAll: () => Promise<void>;
  onError: (msg: string) => void;
}

export default function LiveSessionsAuditSection({
  onRefreshAll,
  onError,
}: LiveSessionsAuditSectionProps) {
  const [sessions, setSessions] = useState<SharedSessionItem[]>([]);
  const [audits, setAudits] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const [search, setSearch] = useState('');
  const [outcome, setOutcome] = useState<'all' | 'success' | 'failure' | 'blocked'>('all');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '50' });
      if (search.trim()) params.set('q', search.trim());
      if (outcome !== 'all') params.set('outcome', outcome);

      const [sessRes, auditRes] = await Promise.all([
        apiFetch<{ sessions: SharedSessionItem[] }>('/api/sharing/sessions'),
        apiFetch<{ logs: AuditEvent[] }>(`/api/sharing/audit-logs?${params.toString()}`),
      ]);
      setSessions(sessRes.sessions || []);
      setAudits(auditRes.logs || []);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load live sessions and audit logs.');
    } finally {
      setLoading(false);
    }
  }, [search, outcome, onError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRevokeSession = async (sessionId: string) => {
    setBusyId(sessionId);
    try {
      await apiFetch(`/api/sharing/sessions/${sessionId}/revoke`, { method: 'POST' });
      await Promise.all([loadData(), onRefreshAll()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to log out device.');
    } finally {
      setBusyId(null);
    }
  };

  const handleClearAllAudit = async () => {
    setBusyId('clear');
    try {
      await apiFetch('/api/sharing/history/clear', {
        method: 'POST',
        body: { scope: 'all', terminateSharedSessions: true },
      });
      setConfirmClear(false);
      await Promise.all([loadData(), onRefreshAll()]);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to clear audit view.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            marginBottom: 10,
            flexWrap: 'wrap',
          }}
        >
          <span className="label" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, margin: 0 }}>
            <Laptop size={14} />
            Live Active Sessions ({sessions.length})
          </span>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="btn btn-ghost"
            style={{ padding: '4px 10px', fontSize: 12, gap: 5 }}
          >
            <RefreshCw size={12} />
            Refresh
          </button>
        </div>

        {loading && sessions.length === 0 ? (
          <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 10 }}>
            Loading active sessions...
          </div>
        ) : sessions.length === 0 ? (
          <div
            style={{
              fontSize: 12.5,
              color: 'var(--text-muted)',
              padding: 12,
              borderRadius: 'var(--radius-md)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
            }}
          >
            No active shared sessions right now.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {sessions.map((session) => (
              <div
                key={session._id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: 12,
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                      {session.email || 'Public Link Visitor'}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '1px 8px',
                        borderRadius: 999,
                        color: 'var(--accent)',
                        background: 'var(--accent-subtle)',
                        border: '1px solid rgba(16, 185, 129, 0.3)',
                      }}
                    >
                      {session.accessMethod === 'private_recipient' ? 'Private PIN' : 'Public Link'}
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 3 }}>
                    {session.device} · {session.browser} ({session.os}) · IP: {formatDisplayIp(session.ipAddress)}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                    Started: {session.createdAtIST || '—'} · Last active: {session.lastActiveAtIST || '—'}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busyId !== null}
                  onClick={() => handleRevokeSession(session._id)}
                  className="btn btn-ghost"
                  style={{
                    padding: '5px 10px',
                    fontSize: 12,
                    color: 'var(--high)',
                    borderColor: 'rgba(239, 68, 68, 0.35)',
                    gap: 5,
                    flexShrink: 0,
                  }}
                >
                  <LogOut size={12} />
                  Logout Device
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            marginBottom: 12,
            flexWrap: 'wrap',
          }}
        >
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
              className="input"
              placeholder="Search by email, name, or event details..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ width: '100%', paddingLeft: 32 }}
            />
          </div>
          <select
            aria-label="Filter audit events by outcome"
            className="input"
            value={outcome}
            onChange={(e) => setOutcome(e.target.value as 'all' | 'success' | 'failure' | 'blocked')}
            style={{ width: 'auto', minWidth: 140 }}
          >
            <option value="all">All Outcomes</option>
            <option value="success">Success</option>
            <option value="failure">Failure</option>
            <option value="blocked">Blocked</option>
          </select>
        </div>

        <AuditTimelineList
          audits={audits}
          loading={loading}
          emptyText="No matching audit events found."
          busy={busyId !== null}
          onClearHistory={() => setConfirmClear(true)}
        />
      </div>

      <ShareConfirmDialog
        open={confirmClear}
        title="Clear Visible Audit History?"
        description="This hides older activity events from view and signs out active shared sessions while preserving immutable database audit records."
        confirmLabel="Clear History"
        variant="amber"
        loading={busyId === 'clear'}
        onConfirm={handleClearAllAudit}
        onCancel={() => busyId !== 'clear' && setConfirmClear(false)}
      />
    </div>
  );
}
