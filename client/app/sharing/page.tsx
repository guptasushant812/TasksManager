'use client';
import { useCallback, useEffect, useState } from 'react';
import { Activity, Link2, Plus, Users, X } from 'lucide-react';
import Header from '@/components/layout/Header';
import { useTaskContext } from '@/context/TaskContext';
import { apiFetch } from '@/lib/api';
import {
  PublicLinkConfig,
  RecipientItem,
  SharingConfigResponse,
  SharingStats,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import ShareConfirmDialog from '@/components/sharing/ShareConfirmDialog';
import PublicAccessSection from '@/components/sharing/PublicAccessSection';
import RecipientsSection from '@/components/sharing/RecipientsSection';
import TemporaryLinksSection from '@/components/sharing/TemporaryLinksSection';
import LiveSessionsAuditSection from '@/components/sharing/LiveSessionsAuditSection';
import RecipientDetailsModal from '@/components/sharing/RecipientDetailsModal';
import TemporaryLinkDetailsModal from '@/components/sharing/TemporaryLinkDetailsModal';

export default function SharingPage() {
  const { filters, handleTaskCreated } = useTaskContext();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [existingMatch, setExistingMatch] = useState<RecipientItem | null>(null);

  const [publicLink, setPublicLink] = useState<PublicLinkConfig | null>(null);
  const [stats, setStats] = useState<SharingStats | null>(null);
  const [recipients, setRecipients] = useState<RecipientItem[]>([]);
  const [temporaryLinks, setTemporaryLinks] = useState<TemporaryShareLinkItem[]>([]);
  const [activeTab, setActiveTab] = useState<'recipients' | 'temporary_links' | 'sessions_audit'>('recipients');
  const [showAddRecipient, setShowAddRecipient] = useState(false);

  const [detailsRecipient, setDetailsRecipient] = useState<RecipientItem | null>(null);
  const [detailsTempLink, setDetailsTempLink] = useState<TemporaryShareLinkItem | null>(null);
  const [revokeConfirm, setRevokeConfirm] = useState<
    | { type: 'recipient'; item: RecipientItem }
    | { type: 'temporary_link'; item: TemporaryShareLinkItem }
    | null
  >(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [configRes, recRes, tempRes] = await Promise.all([
        apiFetch<SharingConfigResponse>('/api/sharing/config'),
        apiFetch<RecipientItem[]>('/api/sharing/recipients'),
        apiFetch<TemporaryShareLinkItem[]>('/api/sharing/temporary-links'),
      ]);
      setPublicLink(configRes.publicLink);
      setStats(configRes.stats);
      setRecipients(recRes);
      setTemporaryLinks(tempRes);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sharing settings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleConfirmRevoke = async () => {
    if (!revokeConfirm) return;
    setRevokeBusy(true);
    setError(null);
    try {
      const endpoint =
        revokeConfirm.type === 'recipient'
          ? `/api/sharing/recipients/${revokeConfirm.item._id}/revoke`
          : `/api/sharing/temporary-links/${revokeConfirm.item._id}/revoke`;

      await apiFetch(endpoint, {
        method: 'POST',
        body: { reason: 'Revoked by owner' },
      });
      setRevokeConfirm(null);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke access.');
    } finally {
      setRevokeBusy(false);
    }
  };

  const handleFeedback = useCallback((_type: 'success' | 'error', msg: string) => {
    setError(msg);
  }, []);

  const handleError = useCallback((msg: string) => {
    setError(msg);
  }, []);

  const publicEnabled = Boolean(publicLink?.isEnabled && !publicLink?.revokedAt);
  const activeRecipientsCount = recipients.filter(
    (r) => r.effectiveStatus === 'active' || r.effectiveStatus === 'expiring_soon'
  ).length;
  const activeTempLinksCount = temporaryLinks.filter((l) => l.effectiveStatus === 'active').length;

  return (
    <div className="page-layout">
      <Header filters={filters} onTaskCreated={handleTaskCreated} />

      <main className="page-content">
        <div className="page-header" style={{ marginBottom: 16 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 900, letterSpacing: '-0.02em', margin: 0 }}>
              Share & Access Management
            </h1>
            <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: 13 }}>
              Manage public links and private email recipient access independently.
            </p>
          </div>

          {!loading && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: publicEnabled ? 'var(--accent-subtle)' : 'var(--bg-surface)',
                  border: `1px solid ${publicEnabled ? 'rgba(16, 185, 129, 0.3)' : 'var(--border)'}`,
                  color: publicEnabled ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                Public: {publicEnabled ? 'Active' : 'Off'}
              </span>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {activeRecipientsCount} Active {activeRecipientsCount === 1 ? 'Recipient' : 'Recipients'}
              </span>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 999,
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  color: 'var(--text-secondary)',
                }}
              >
                {activeTempLinksCount} Active Temp {activeTempLinksCount === 1 ? 'Link' : 'Links'}
              </span>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '10px 14px',
            borderRadius: 'var(--radius-md)',
            background: 'var(--high-bg)',
            border: '1px solid rgba(239, 68, 68, 0.35)',
            color: 'var(--high)',
            fontSize: 13,
            flexWrap: 'wrap',
          }}
        >
          <span>{error}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {existingMatch && (
              <button
                type="button"
                onClick={() => {
                  setDetailsRecipient(existingMatch);
                  setExistingMatch(null);
                  setError(null);
                  setShowAddRecipient(false);
                }}
                className="btn btn-ghost"
                style={{ fontSize: 12, padding: '4px 10px' }}
              >
                Open Existing Recipient
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setError(null);
                setExistingMatch(null);
              }}
              aria-label="Dismiss error"
              style={{ background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer' }}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div style={{ padding: 48, textAlign: 'center', color: 'var(--text-muted)', fontSize: 14 }}>
          Loading sharing configuration...
        </div>
      ) : (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 12,
              marginBottom: 20,
            }}
          >
            {[
              {
                label: 'Public Access',
                value: publicEnabled ? 'Enabled' : 'Disabled',
                accent: publicEnabled ? 'var(--accent)' : 'var(--text-muted)',
              },
              {
                label: 'Active Recipients',
                value: `${activeRecipientsCount} / ${recipients.length}`,
                accent: 'var(--text-primary)',
              },
              {
                label: 'Temporary Links',
                value: `${activeTempLinksCount} / ${temporaryLinks.length}`,
                accent: 'var(--text-primary)',
              },
              {
                label: 'Live Sessions',
                value: String((stats?.activeSessions ?? 0) + (stats?.activePublicSessions ?? 0)),
                accent: (stats?.activeSessions ?? 0) + (stats?.activePublicSessions ?? 0) > 0 ? 'var(--accent)' : 'var(--text-primary)',
              },
            ].map((card) => (
              <div
                key={card.label}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                }}
              >
                <div style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>
                  {card.label}
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, color: card.accent, marginTop: 4 }}>
                  {card.value}
                </div>
              </div>
            ))}
          </div>

          <PublicAccessSection
            publicLink={publicLink}
            onPublicUpdated={setPublicLink}
            onRefreshAll={loadAll}
            onError={(msg) => setError(msg)}
          />

          <section
            aria-label="Shared access"
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                padding: '0 clamp(14px, 2.5vw, 22px)',
                borderBottom: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
              }}
            >
              <div role="tablist" aria-label="Shared access sections" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {[
                  { id: 'recipients' as const, label: 'Email Recipients', icon: <Users size={15} />, count: recipients.length },
                  { id: 'temporary_links' as const, label: 'Temporary Links', icon: <Link2 size={15} />, count: temporaryLinks.length },
                  {
                    id: 'sessions_audit' as const,
                    label: 'Live Sessions & Audit',
                    icon: <Activity size={15} />,
                    count: (stats?.activeSessions ?? 0) + (stats?.activePublicSessions ?? 0),
                  },
                ].map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 7,
                        padding: '13px 12px',
                        border: 'none',
                        borderBottom: `2px solid ${active ? 'var(--accent)' : 'transparent'}`,
                        background: 'transparent',
                        color: active ? 'var(--accent)' : 'var(--text-secondary)',
                        fontSize: 13.5,
                        fontWeight: active ? 700 : 500,
                        cursor: 'pointer',
                      }}
                    >
                      {tab.icon}
                      <span>{tab.label}</span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '1px 7px',
                          borderRadius: 999,
                          background: 'var(--bg-surface)',
                          color: 'var(--text-secondary)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeTab === 'recipients' && (
                <button
                  type="button"
                  onClick={() => setShowAddRecipient((prev) => !prev)}
                  className={showAddRecipient ? 'btn btn-ghost' : 'btn btn-primary'}
                  style={
                    showAddRecipient
                      ? { marginBlock: 8, fontSize: 12.5, gap: 5 }
                      : {
                          marginBlock: 8,
                          background: 'var(--accent)',
                          color: '#000000',
                          fontWeight: 800,
                          fontSize: 12.5,
                          gap: 5,
                        }
                  }
                >
                  {showAddRecipient ? <X size={14} /> : <Plus size={14} />}
                  {showAddRecipient ? 'Cancel' : 'Add Recipient'}
                </button>
              )}
            </div>

            <div style={{ padding: 'clamp(14px, 2.5vw, 22px)' }}>
              {activeTab === 'recipients' ? (
                <RecipientsSection
                  recipients={recipients}
                  showAddForm={showAddRecipient}
                  onCloseAddForm={() => setShowAddRecipient(false)}
                  onRefreshAll={loadAll}
                  onOpenDetails={setDetailsRecipient}
                  onRequestRevoke={(item) => setRevokeConfirm({ type: 'recipient', item })}
                  onError={(msg, match) => {
                    setError(msg);
                    setExistingMatch(match || null);
                  }}
                />
              ) : activeTab === 'temporary_links' ? (
                <TemporaryLinksSection
                  links={temporaryLinks}
                  publicEnabled={publicEnabled}
                  onOpenDetails={setDetailsTempLink}
                  onRequestRevoke={(item) => setRevokeConfirm({ type: 'temporary_link', item })}
                />
              ) : (
                <LiveSessionsAuditSection
                  onRefreshAll={loadAll}
                  onError={handleError}
                />
              )}
            </div>
          </section>
        </>
      )}

      <ShareConfirmDialog
        open={revokeConfirm !== null}
        title={
          revokeConfirm?.type === 'recipient'
            ? `Revoke Access for ${revokeConfirm.item.name}?`
            : 'Revoke Temporary Link?'
        }
        description={
          revokeConfirm?.type === 'recipient'
            ? 'This recipient will lose access immediately and all their active sessions will be signed out. Historical records are preserved.'
            : 'This temporary link will stop working immediately and cannot be reactivated.'
        }
        confirmLabel="Revoke Access"
        variant="danger"
        loading={revokeBusy}
        onConfirm={handleConfirmRevoke}
        onCancel={() => !revokeBusy && setRevokeConfirm(null)}
      />

      <RecipientDetailsModal
        open={detailsRecipient !== null}
        recipient={detailsRecipient}
        onClose={() => setDetailsRecipient(null)}
        onUpdated={loadAll}
        onFeedback={handleFeedback}
      />

      <TemporaryLinkDetailsModal
        open={detailsTempLink !== null}
        link={detailsTempLink}
        publicEnabled={publicEnabled}
        onClose={() => setDetailsTempLink(null)}
        onUpdated={loadAll}
        onFeedback={handleFeedback}
      />
        </div>
      </main>
    </div>
  );
}
