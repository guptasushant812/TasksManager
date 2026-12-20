'use client';
import { useCallback, useEffect, useState } from 'react';
import { Activity, Link2, Plus, Users, X } from 'lucide-react';
import Header from '@/components/layout/Header';
import { useTaskContext } from '@/context/TaskContext';
import { apiFetch } from '@/lib/api';
import { showSuccessToast } from '@/lib/toast';
import {
  getCachedSharingState,
  invalidateSharingCache,
  setCachedSharingState,
  updateCachedPublicLink,
} from '@/lib/sharingCache';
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
  const [loading, setLoading] = useState(() => !getCachedSharingState());
  const [error, setError] = useState<string | null>(null);
  const [existingMatch, setExistingMatch] = useState<RecipientItem | null>(null);

  const [publicLink, setPublicLink] = useState<PublicLinkConfig | null>(() => getCachedSharingState()?.publicLink ?? null);
  const [stats, setStats] = useState<SharingStats | null>(() => getCachedSharingState()?.stats ?? null);
  const [recipients, setRecipients] = useState<RecipientItem[]>(() => getCachedSharingState()?.recipients ?? []);
  const [temporaryLinks, setTemporaryLinks] = useState<TemporaryShareLinkItem[]>(() => getCachedSharingState()?.temporaryLinks ?? []);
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

  const loadAll = useCallback(async (invalidate = false) => {
    if (invalidate) {
      invalidateSharingCache();
    }
    try {
      const [configRes, recRes, tempRes] = await Promise.all([
        apiFetch<SharingConfigResponse>('/api/sharing/config'),
        apiFetch<RecipientItem[]>('/api/sharing/recipients'),
        apiFetch<TemporaryShareLinkItem[]>('/api/sharing/temporary-links'),
      ]);
      if (!configRes || typeof configRes !== 'object' || !configRes.publicLink || !configRes.stats) {
        throw new Error('Received an invalid sharing configuration response.');
      }
      if (!Array.isArray(recRes) || !Array.isArray(tempRes)) {
        throw new Error('Received an invalid sharing access list response.');
      }
      setPublicLink(configRes.publicLink);
      setStats(configRes.stats);
      setRecipients(recRes);
      setTemporaryLinks(tempRes);
      setCachedSharingState({
        publicLink: configRes.publicLink,
        stats: configRes.stats,
        recipients: recRes,
        temporaryLinks: tempRes,
      });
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

  const refreshAfterMutation = useCallback(async () => {
    await loadAll(true);
  }, [loadAll]);

  const handlePublicUpdated = useCallback((updated: PublicLinkConfig) => {
    setPublicLink(updated);
    updateCachedPublicLink(updated);
  }, []);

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
      const revokedType = revokeConfirm.type === 'recipient' ? 'Recipient access revoked' : 'Temporary link revoked';
      setRevokeConfirm(null);
      await loadAll(true);
      showSuccessToast(revokedType);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke access.');
    } finally {
      setRevokeBusy(false);
    }
  };

  const handleFeedback = useCallback((type: 'success' | 'error', msg: string) => {
    if (type === 'success') {
      showSuccessToast(msg);
      return;
    }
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

          {loading ? (
            <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div className="skeleton" style={{ width: 92, height: 26, borderRadius: 999 }} />
              <div className="skeleton" style={{ width: 132, height: 26, borderRadius: 999 }} />
              <div className="skeleton" style={{ width: 128, height: 26, borderRadius: 999 }} />
            </div>
          ) : (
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
          className="share-card-enter"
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
        <div
          role="status"
          aria-label="Loading sharing configuration"
          style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
              gap: 12,
            }}
          >
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-lg)',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div className="skeleton" style={{ width: '58%', height: 12, borderRadius: 4 }} />
                <div className="skeleton" style={{ width: '42%', height: 22, borderRadius: 6 }} />
              </div>
            ))}
          </div>

          <div
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-lg)',
              padding: 'clamp(16px, 2.5vw, 22px)',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
                <div className="skeleton" style={{ width: 160, height: 18, borderRadius: 6 }} />
                <div className="skeleton" style={{ width: 'min(340px, 85%)', height: 13, borderRadius: 4 }} />
              </div>
              <div className="skeleton" style={{ width: 48, height: 26, borderRadius: 999, flexShrink: 0 }} />
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))',
                gap: 14,
              }}
            >
              {[0, 1].map((panel) => (
                <div
                  key={panel}
                  style={{
                    padding: 16,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div className="skeleton" style={{ width: 150, height: 14, borderRadius: 4 }} />
                  <div className="skeleton" style={{ width: '85%', height: 12, borderRadius: 4 }} />
                  <div className="skeleton" style={{ width: '100%', height: 38, borderRadius: 8 }} />
                </div>
              ))}
            </div>
          </div>

          <div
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
                gap: 16,
                padding: '14px clamp(14px, 2.5vw, 22px)',
                borderBottom: '1px solid var(--border)',
                background: 'var(--bg-elevated)',
              }}
            >
              <div className="skeleton" style={{ width: 130, height: 18, borderRadius: 4 }} />
              <div className="skeleton" style={{ width: 130, height: 18, borderRadius: 4 }} />
              <div className="skeleton" style={{ width: 150, height: 18, borderRadius: 4 }} />
            </div>
            <div style={{ padding: 'clamp(14px, 2.5vw, 22px)', display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="skeleton" style={{ width: '100%', height: 56, borderRadius: 8 }} />
              <div className="skeleton" style={{ width: '100%', height: 56, borderRadius: 8 }} />
            </div>
          </div>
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
                className="share-interactive-card"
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
            onPublicUpdated={handlePublicUpdated}
            onRefreshAll={refreshAfterMutation}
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
                        transition: 'color 0.18s ease, border-color 0.18s ease',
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

            <div key={activeTab} className="share-tab-panel" style={{ padding: 'clamp(14px, 2.5vw, 22px)' }}>
              {activeTab === 'recipients' ? (
                <RecipientsSection
                  recipients={recipients}
                  showAddForm={showAddRecipient}
                  onCloseAddForm={() => setShowAddRecipient(false)}
                  onRefreshAll={refreshAfterMutation}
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
                  onRefreshAll={refreshAfterMutation}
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
        onUpdated={refreshAfterMutation}
        onFeedback={handleFeedback}
      />

      <TemporaryLinkDetailsModal
        open={detailsTempLink !== null}
        link={detailsTempLink}
        publicEnabled={publicEnabled}
        onClose={() => setDetailsTempLink(null)}
        onUpdated={refreshAfterMutation}
        onFeedback={handleFeedback}
      />
        </div>
      </main>
    </div>
  );
}
