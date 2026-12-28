'use client';
import { useCallback, useState } from 'react';
import { Activity, Laptop, Shield, ShieldAlert, X } from 'lucide-react';
import Header from '@/components/layout/Header';
import { useTaskContext } from '@/context/TaskContext';
import { useSharingData } from '@/hooks/useSharingData';
import { apiFetch } from '@/lib/api';
import { showSuccessToast } from '@/lib/toast';
import {
  RecipientItem,
  ShareCreationMethod,
  SharingWorkspaceTab,
  TemporaryShareLinkItem,
} from '@/types/sharing';
import SharingOverviewBar from '@/components/sharing/SharingOverviewBar';
import CreateShareModal from '@/components/sharing/CreateShareModal';
import AccessManagementTab from '@/components/sharing/AccessManagementTab';
import ActiveSessionsTab from '@/components/sharing/ActiveSessionsTab';
import SecurityTab from '@/components/sharing/SecurityTab';
import ActivityHistoryTab from '@/components/sharing/ActivityHistoryTab';
import ShareConfirmDialog from '@/components/sharing/ShareConfirmDialog';
import RecipientDetailsModal from '@/components/sharing/RecipientDetailsModal';
import TemporaryLinkDetailsModal from '@/components/sharing/TemporaryLinkDetailsModal';

export default function SharingPage() {
  const { filters, handleTaskCreated } = useTaskContext();
  const {
    loading,
    error,
    existingMatch,
    publicLink,
    stats,
    recipients,
    temporaryLinks,
    refreshAfterMutation,
    handlePublicUpdated,
    clearError,
    reportError,
  } = useSharingData();

  const [activeTab, setActiveTab] = useState<SharingWorkspaceTab>('access');
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createInitialMethod, setCreateInitialMethod] =
    useState<ShareCreationMethod>('private_recipient');
  const [createLockedMethod, setCreateLockedMethod] = useState(false);

  const [detailsRecipient, setDetailsRecipient] = useState<RecipientItem | null>(null);
  const [detailsTempLink, setDetailsTempLink] = useState<TemporaryShareLinkItem | null>(null);
  const [revokeConfirm, setRevokeConfirm] = useState<
    | { type: 'recipient'; item: RecipientItem }
    | { type: 'temporary_link'; item: TemporaryShareLinkItem }
    | null
  >(null);
  const [revokeBusy, setRevokeBusy] = useState(false);

  const openCreateShare = useCallback(
    (method: ShareCreationMethod = 'private_recipient', locked = false) => {
      setCreateInitialMethod(method);
      setCreateLockedMethod(locked);
      setCreateModalOpen(true);
    },
    []
  );

  const handleConfirmRevoke = async () => {
    if (!revokeConfirm) return;
    setRevokeBusy(true);
    clearError();
    try {
      const endpoint =
        revokeConfirm.type === 'recipient'
          ? `/api/sharing/recipients/${revokeConfirm.item._id}/revoke`
          : `/api/sharing/temporary-links/${revokeConfirm.item._id}/revoke`;

      await apiFetch(endpoint, {
        method: 'POST',
        body: { reason: 'Revoked by owner' },
      });
      const revokedType =
        revokeConfirm.type === 'recipient' ? 'Recipient access revoked' : 'Temporary link revoked';
      setRevokeConfirm(null);
      await refreshAfterMutation();
      showSuccessToast(revokedType);
    } catch (err) {
      reportError(err instanceof Error ? err.message : 'Failed to revoke access.');
    } finally {
      setRevokeBusy(false);
    }
  };

  const handleFeedback = useCallback(
    (type: 'success' | 'error', msg: string) => {
      if (type === 'success') {
        showSuccessToast(msg);
        return;
      }
      reportError(msg);
    },
    [reportError]
  );

  const publicEnabled = Boolean(publicLink?.isEnabled && !publicLink?.revokedAt);
  const activeRecipientsCount = recipients.filter(
    (r) => r.effectiveStatus === 'active' || r.effectiveStatus === 'expiring_soon'
  ).length;
  const activeTempLinksCount = temporaryLinks.filter((l) => l.effectiveStatus === 'active').length;
  const connectedSessionsCount =
    (stats?.activeSessions ?? 0) + (stats?.activePublicSessions ?? 0);

  return (
    <div className="page-layout">
      <Header filters={filters} onTaskCreated={handleTaskCreated} />

      <div className="page-scroll scroll-area">
      <main className="page-content share-workspace">
        <SharingOverviewBar
          loading={loading}
          publicEnabled={publicEnabled}
          activeTempLinksCount={activeTempLinksCount}
          activeRecipientsCount={activeRecipientsCount}
          connectedSessionsCount={connectedSessionsCount}
          onOpenCreateShare={() => openCreateShare('private_recipient')}
        />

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
                      clearError();
                      setCreateModalOpen(false);
                    }}
                    className="btn btn-ghost"
                    style={{ fontSize: 12, padding: '4px 10px' }}
                  >
                    Open Existing Recipient
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearError}
                  aria-label="Dismiss error"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'inherit',
                    cursor: 'pointer',
                  }}
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div
              role="status"
              aria-label="Loading sharing workspace"
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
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
                  <div className="skeleton" style={{ width: 95, height: 18, borderRadius: 4 }} />
                  <div className="skeleton" style={{ width: 140, height: 18, borderRadius: 4 }} />
                  <div className="skeleton" style={{ width: 130, height: 18, borderRadius: 4 }} />
                </div>
                <div
                  style={{
                    padding: 'clamp(14px, 2.5vw, 22px)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  <div className="skeleton" style={{ width: '100%', height: 96, borderRadius: 10 }} />
                  <div className="skeleton" style={{ width: '100%', height: 72, borderRadius: 10 }} />
                  <div className="skeleton" style={{ width: '100%', height: 72, borderRadius: 10 }} />
                </div>
              </div>
            </div>
          ) : (
            <section
              aria-label="Sharing workspace"
              style={{
                background: 'var(--bg-surface)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-lg)',
                overflow: 'hidden',
              }}
            >
              <div className="share-tabs-header">
                <div
                  role="tablist"
                  aria-label="Sharing sections"
                  className="share-tablist"
                  onKeyDown={(e) => {
                    const tabs: SharingWorkspaceTab[] = ['access', 'sessions', 'security', 'activity'];
                    const idx = tabs.indexOf(activeTab);
                    let nextTab: SharingWorkspaceTab | null = null;
                    if (e.key === 'ArrowRight') nextTab = tabs[(idx + 1) % tabs.length];
                    else if (e.key === 'ArrowLeft') nextTab = tabs[(idx - 1 + tabs.length) % tabs.length];
                    else if (e.key === 'Home') nextTab = tabs[0];
                    else if (e.key === 'End') nextTab = tabs[tabs.length - 1];
                    if (nextTab) {
                      e.preventDefault();
                      setActiveTab(nextTab);
                      document.getElementById(`share-tab-${nextTab}`)?.focus();
                    }
                  }}
                >
                  {[
                    {
                      id: 'access' as const,
                      label: 'Sharing & Access',
                      icon: <Shield size={15} />,
                      count: activeRecipientsCount + activeTempLinksCount + (publicEnabled ? 1 : 0),
                    },
                    {
                      id: 'sessions' as const,
                      label: 'Active Sessions',
                      icon: <Laptop size={15} />,
                      count: connectedSessionsCount,
                    },
                    {
                      id: 'security' as const,
                      label: 'Security',
                      icon: <ShieldAlert size={15} />,
                      count: null,
                    },
                    {
                      id: 'activity' as const,
                      label: 'Activity History',
                      icon: <Activity size={15} />,
                      count: null,
                    },
                  ].map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        id={`share-tab-${tab.id}`}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        aria-controls={`share-panel-${tab.id}`}
                        tabIndex={active ? 0 : -1}
                        onClick={() => setActiveTab(tab.id)}
                        className="share-tab-btn"
                        data-active={active ? 'true' : 'false'}
                      >
                        {tab.icon}
                        <span>{tab.label}</span>
                        {tab.count !== null && (
                          <span className="share-tab-count">{tab.count}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                key={activeTab}
                id={`share-panel-${activeTab}`}
                role="tabpanel"
                aria-labelledby={`share-tab-${activeTab}`}
                tabIndex={0}
                className="share-tab-panel"
                style={{ padding: 'clamp(14px, 2.5vw, 22px)' }}
              >
                {activeTab === 'access' && (
                  <AccessManagementTab
                    publicLink={publicLink}
                    publicEnabled={publicEnabled}
                    recipients={recipients}
                    temporaryLinks={temporaryLinks}
                    onPublicUpdated={handlePublicUpdated}
                    onRefreshAll={refreshAfterMutation}
                    onError={(msg) => reportError(msg)}
                    onOpenCreateShare={(method) => openCreateShare(method, true)}
                    onOpenRecipientDetails={setDetailsRecipient}
                    onOpenTempLinkDetails={setDetailsTempLink}
                    onRequestRevokeRecipient={(item) =>
                      setRevokeConfirm({ type: 'recipient', item })
                    }
                    onRequestRevokeTempLink={(item) =>
                      setRevokeConfirm({ type: 'temporary_link', item })
                    }
                  />
                )}

                {activeTab === 'sessions' && (
                  <ActiveSessionsTab
                    onRefreshAll={refreshAfterMutation}
                    onError={(msg) => reportError(msg)}
                  />
                )}

                {activeTab === 'security' && (
                  <SecurityTab onError={(msg) => reportError(msg)} />
                )}

                {activeTab === 'activity' && (
                  <ActivityHistoryTab
                    recipients={recipients}
                    temporaryLinks={temporaryLinks}
                    onError={(msg) => reportError(msg)}
                  />
                )}
              </div>
            </section>
          )}

          <CreateShareModal
            open={createModalOpen}
            initialMethod={createInitialMethod}
            lockedMethod={createLockedMethod}
            publicLink={publicLink}
            recipients={recipients}
            onClose={() => setCreateModalOpen(false)}
            onCreated={refreshAfterMutation}
            onError={(msg, match) => reportError(msg, match)}
          />

          <ShareConfirmDialog
            open={revokeConfirm !== null}
            title={
              revokeConfirm?.type === 'recipient'
                ? 'Revoke access for this person?'
                : 'Revoke this temporary link?'
            }
            description={
              revokeConfirm?.type === 'recipient'
                ? 'They will be signed out and will lose access to this link.'
                : 'Anyone using this link will lose access right away.'
            }
            confirmLabel={revokeConfirm?.type === 'recipient' ? 'Revoke access' : 'Revoke link'}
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
    </div>
  );
}
