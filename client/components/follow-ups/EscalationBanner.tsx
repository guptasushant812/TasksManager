'use client';
import { useState, useEffect, useCallback } from 'react';
import { useEscalation } from '@/hooks/useEscalation';
import {
  CheckCircle2,
  AlertTriangle,
  Send,
  Settings2,
  X,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Clock,
  MailCheck,
  MailWarning,
} from 'lucide-react';
import { useTasks } from '@/hooks/useTasks';
import { apiFetch } from '@/lib/api';
import { TaskEscalationHistoryResponse } from '@/types/escalation';
import EscalationConfigModal from './EscalationConfigModal';

interface EscalationBannerProps {
  taskId: string;
  activeFollowUpCount: number;
  taskStatus: string;
  onOpenConfig?: () => void;
  followUpsLoading?: boolean;
}

export default function EscalationBanner({
  taskId,
  activeFollowUpCount,
  taskStatus,
  onOpenConfig,
  followUpsLoading = false,
}: EscalationBannerProps) {
  const { settings, loading } = useEscalation();
  const { escalateTask } = useTasks();
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [pendingRetry, setPendingRetry] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [historyData, setHistoryData] = useState<TaskEscalationHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const fetchHistory = useCallback(async () => {
    if (!taskId) return;
    setHistoryLoading(true);
    try {
      const data = await apiFetch<TaskEscalationHistoryResponse>(
        `/api/escalations/tasks/${taskId}/history`,
        { silent: true }
      );
      setHistoryData(data);
    } catch {
      // Non-blocking: banner still renders threshold state from settings
    } finally {
      setHistoryLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!loading && !followUpsLoading && settings?.enabled && taskId) {
      void fetchHistory();
    }
  }, [loading, followUpsLoading, settings?.enabled, taskId, activeFollowUpCount, taskStatus, fetchHistory]);

  if (loading || !settings || !settings.enabled) return null;

  const threshold = settings.threshold;
  const isThresholdReached = activeFollowUpCount >= threshold;
  const escalationStatus = historyData?.escalationStatus || 'none';
  const hasHistory = (historyData?.history?.length || 0) > 0;
  const isCompleted = taskStatus === 'Completed';
  const isFailed = !isCompleted && escalationStatus === 'failed';
  const isSent = !isCompleted && escalationStatus === 'escalated';
  const isResolved = isCompleted && (isThresholdReached || hasHistory);

  const toRecipientCount = settings.toRecipients?.length || 0;

  async function handleConfirmEscalate() {
    setShowConfirmModal(false);
    setEscalating(true);
    setErrorMessage('');
    try {
      await escalateTask(taskId, pendingRetry);
      setSuccessMessage('Escalation email delivered to configured recipients.');
      setTimeout(() => setSuccessMessage(''), 4500);
      await fetchHistory();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not deliver escalation email.');
      setTimeout(() => setErrorMessage(''), 6000);
      await fetchHistory();
    } finally {
      setEscalating(false);
      setPendingRetry(false);
    }
  }

  const handleOpenSettings = () => {
    if (onOpenConfig) {
      onOpenConfig();
    } else {
      setShowConfigModal(true);
    }
  };

  const openConfirm = (retry: boolean) => {
    setPendingRetry(retry);
    setShowConfirmModal(true);
  };

  const toneColor = isResolved
    ? 'var(--completed)'
    : isFailed || isThresholdReached
    ? 'var(--high)'
    : 'var(--text-secondary)';

  const toneBg = 'var(--bg-surface)';

  const toneBorder = 'var(--border)';

  return (
    <div>
      {isThresholdReached || hasHistory ? (
        <div
          className="animate-slide-up"
          style={{
            background: toneBg,
            border: `1px solid ${toneBorder}`,
            borderRadius: 'var(--radius-md)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <div
              style={{
                background: isResolved ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: toneColor,
                padding: 7,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {isResolved ? (
                <CheckCircle2 style={{ width: 16, height: 16 }} />
              ) : isSent ? (
                <MailCheck style={{ width: 16, height: 16 }} />
              ) : isFailed ? (
                <MailWarning style={{ width: 16, height: 16 }} />
              ) : (
                <AlertTriangle style={{ width: 16, height: 16 }} />
              )}
            </div>

            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 700, fontSize: 13, color: toneColor }}>
                  {isResolved
                    ? `Escalation Resolved (${activeFollowUpCount}/${threshold} follow-ups)`
                    : isFailed
                    ? `Escalation Delivery Failed (${activeFollowUpCount}/${threshold})`
                    : isSent
                    ? `Escalated to Management (${activeFollowUpCount}/${threshold})`
                    : `Escalation Threshold Reached (${activeFollowUpCount}/${threshold})`}
                </span>
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="fu-escalation-rules-btn"
                  aria-label="Configure escalation rules"
                >
                  <Settings2 style={{ width: 12, height: 12 }} />
                  Rules
                </button>
              </div>

              <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '4px 0 0', lineHeight: 1.5 }}>
                {isResolved
                  ? 'Task is completed. Escalation alert is resolved.'
                  : isFailed
                  ? historyData?.lastEscalationError ||
                    'Automatic or manual email delivery failed. Check SMTP settings or retry.'
                  : isSent
                  ? `Notice sent${historyData?.escalatedAtIST ? ` on ${historyData.escalatedAtIST}` : ''}${
                      toRecipientCount > 0 ? ` to ${toRecipientCount} primary recipient${toRecipientCount > 1 ? 's' : ''}` : ''
                    }.`
                  : `High communication volume reached.${
                      toRecipientCount > 0
                        ? ` Notify ${toRecipientCount} configured primary recipient${toRecipientCount > 1 ? 's' : ''}.`
                        : ' Configure TO recipients in Rules to send notices.'
                    }`}
              </p>
            </div>
          </div>

          {(hasHistory || !isCompleted) && (
            <div className="fu-escalation-actions">
              {hasHistory && (
                <button
                  type="button"
                  className="btn btn-ghost fu-escalation-history-btn"
                  onClick={() => setShowHistory((v) => !v)}
                  aria-expanded={showHistory}
                >
                  <Clock style={{ width: 12, height: 12 }} />
                  History ({historyData?.history.length || 0})
                  {showHistory ? <ChevronUp style={{ width: 12, height: 12 }} /> : <ChevronDown style={{ width: 12, height: 12 }} />}
                </button>
              )}

              {!isCompleted && (
                <button
                  type="button"
                  className="btn fu-escalation-cta-btn"
                  onClick={() => openConfirm(isFailed)}
                  disabled={escalating}
                  style={{
                    background: isFailed || !isSent ? 'rgba(239, 68, 68, 0.1)' : 'var(--bg-elevated)',
                    border: `1px solid ${isFailed || !isSent ? 'rgba(239, 68, 68, 0.32)' : 'var(--border)'}`,
                    color: isFailed || !isSent ? 'var(--high)' : 'var(--text-primary)',
                  }}
                >
                  {escalating ? (
                    'Sending…'
                  ) : isFailed ? (
                    <>
                      <RefreshCw style={{ width: 12, height: 12 }} /> Retry Escalation
                    </>
                  ) : isSent ? (
                    <>
                      <Send style={{ width: 12, height: 12 }} /> Re-escalate
                    </>
                  ) : (
                    <>
                      <Send style={{ width: 12, height: 12 }} /> Escalate Now
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {showHistory && (
            <div
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {historyLoading && !historyData ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Loading escalation history…</div>
              ) : (
                historyData?.history.map((item) => {
                  const isItemSent = item.deliveryStatus === 'sent';
                  const isItemFailed = item.deliveryStatus === 'failed' || item.deliveryStatus === 'not_configured';
                  const statusToneClass = isItemSent
                    ? 'is-sent'
                    : isItemFailed
                    ? 'is-failed'
                    : 'is-pending';
                  const statusLabel =
                    item.deliveryStatus === 'not_configured'
                      ? 'Email not configured'
                      : isItemSent
                      ? 'Sent'
                      : isItemFailed
                      ? 'Failed'
                      : item.deliveryStatus;
                  const triggerLabel = item.triggerType === 'auto' ? 'Automatic' : 'Manual';

                  return (
                    <div key={item._id} className="fu-esc-history-item">
                      <div className="fu-esc-history-top">
                        <div className="fu-esc-history-badges">
                          <span className={`fu-esc-status-pill ${statusToneClass}`}>
                            {isItemSent ? (
                              <CheckCircle2 style={{ width: 11, height: 11 }} />
                            ) : isItemFailed ? (
                              <MailWarning style={{ width: 11, height: 11 }} />
                            ) : (
                              <Clock style={{ width: 11, height: 11 }} />
                            )}
                            {statusLabel}
                          </span>
                          <span className="fu-esc-trigger-pill">{triggerLabel}</span>
                        </div>
                        <span className="fu-esc-history-time">
                          {item.createdAtIST || new Date(item.createdAt).toLocaleString()}
                        </span>
                      </div>

                      <div className="fu-esc-history-reason">{item.reason}</div>

                      {(item.recipients?.to?.length > 0 || (item.recipients?.cc && item.recipients.cc.length > 0)) && (
                        <div className="fu-esc-history-recipients">
                          {item.recipients?.to?.length > 0 && (
                            <div className="fu-esc-recipient-row">
                              <span className="fu-esc-recipient-label">To:</span>
                              <span className="fu-esc-recipient-val">{item.recipients.to.join(', ')}</span>
                            </div>
                          )}
                          {item.recipients?.cc && item.recipients.cc.length > 0 && (
                            <div className="fu-esc-recipient-row">
                              <span className="fu-esc-recipient-label">CC:</span>
                              <span className="fu-esc-recipient-val">{item.recipients.cc.join(', ')}</span>
                            </div>
                          )}
                        </div>
                      )}

                      {item.error && (
                        <div className="fu-esc-history-error" role="alert">
                          {item.error}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            fontSize: 11,
            color: 'var(--text-muted)',
            padding: '4px 0',
          }}
        >
          <span>
            Escalation Threshold: <strong style={{ color: 'var(--text-secondary)' }}>{activeFollowUpCount}</strong> / {threshold} logs
          </span>
          <button
            type="button"
            onClick={handleOpenSettings}
            className="fu-escalation-rules-btn"
            aria-label="Configure escalation rules"
          >
            <Settings2 style={{ width: 12, height: 12 }} />
            Rules
          </button>
        </div>
      )}

      {successMessage && (
        <div className="app-toast app-toast-success" role="status">
          <div className="app-toast-icon">
            <CheckCircle2 style={{ width: 16, height: 16 }} />
          </div>
          <span className="app-toast-text">{successMessage}</span>
          <button
            type="button"
            className="app-toast-dismiss"
            onClick={() => setSuccessMessage('')}
            aria-label="Dismiss message"
          >
            <X style={{ width: 14, height: 14 }} />
          </button>
        </div>
      )}

      {errorMessage && (
        <div className="app-toast app-toast-danger" role="alert">
          <div className="app-toast-icon">
            <AlertTriangle style={{ width: 16, height: 16 }} />
          </div>
          <span className="app-toast-text">{errorMessage}</span>
          <button
            type="button"
            className="app-toast-dismiss"
            onClick={() => setErrorMessage('')}
            aria-label="Dismiss error"
          >
            <X style={{ width: 14, height: 14 }} />
          </button>
        </div>
      )}

      {showConfirmModal && (
        <div
          className="app-dialog-overlay"
          onClick={(e) => e.stopPropagation()}
        >
          <div
            className="app-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 440 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-primary" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-primary">
                  <Send style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-primary">
                    Executive Communication
                  </div>
                  <h3 className="app-dialog-title">
                    {pendingRetry ? 'Retry Escalation Email' : isSent ? 'Re-send Escalation Email' : 'Send Escalation Email'}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="app-dialog-close-btn"
                aria-label="Close"
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p className="app-dialog-desc">
                An email briefing will be sent with:
              </p>
              <div className="app-dialog-card" style={{ gap: 8, margin: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>•</span> Task details, priority, due date, and escalation reason
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>•</span> Chronological follow-up timeline & outcomes
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--accent)', fontWeight: 700 }}>•</span> Configured TO ({toRecipientCount}), CC, and BCC recipients
                </div>
              </div>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => setShowConfirmModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-primary"
                onClick={handleConfirmEscalate}
              >
                <Send style={{ width: 14, height: 14 }} />
                {pendingRetry ? 'Retry Send' : 'Send Escalation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showConfigModal && (
        <EscalationConfigModal onClose={() => setShowConfigModal(false)} />
      )}
    </div>
  );
}
