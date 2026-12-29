'use client';
import { Activity, Trash2 } from 'lucide-react';
import { AuditEvent } from '@/types/sharing';
import { formatAuditEventLabel, formatDisplayIp } from '@/lib/sharingUtils';

interface AuditTimelineListProps {
  audits: AuditEvent[];
  loading: boolean;
  emptyText?: string;
  busy?: boolean;
  onClearHistory?: () => void;
}

export default function AuditTimelineList({
  audits,
  loading,
  emptyText = 'No activity events recorded yet.',
  busy = false,
  onClearHistory,
}: AuditTimelineListProps) {
  return (
    <div>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
          flexWrap: 'wrap',
        }}
      >
        <span
          className="label"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, margin: 0 }}
        >
          <Activity size={13} />
          Activity History ({audits.length})
        </span>

        {onClearHistory && audits.length > 0 && (
          <button
            type="button"
            disabled={busy}
            onClick={onClearHistory}
            className="btn btn-ghost"
            style={{
              padding: '4px 10px',
              fontSize: 11.5,
              gap: 5,
              color: 'var(--text-secondary)',
            }}
          >
            <Trash2 size={12} />
            Clear History
          </button>
        )}
      </div>

      {loading ? (
        <div style={{ fontSize: 13, color: 'var(--text-muted)', padding: 10 }}>
          Loading activity...
        </div>
      ) : audits.length === 0 ? (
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
          {emptyText}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {audits.map((audit) => (
            <div
              key={audit._id}
              style={{
                padding: 10,
                borderRadius: 'var(--radius-md)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {formatAuditEventLabel(audit.eventType)}
                </span>
                <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {audit.timestampIST || '—'}
                </span>
              </div>
              {audit.details && (
                <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                  {audit.details}
                </div>
              )}
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                {audit.device} ({audit.browser}) · IP: {formatDisplayIp(audit.ipAddress)}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
