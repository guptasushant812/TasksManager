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

  const toneBg = isResolved
    ? 'rgba(34, 197, 94, 0.06)'
    : isFailed || isThresholdReached
    ? 'rgba(239, 68, 68, 0.06)'
    : 'var(--bg-elevated)';

  const toneBorder = isResolved
    ? 'rgba(34, 197, 94, 0.25)'
    : isFailed || isThresholdReached
    ? 'rgba(239, 68, 68, 0.25)'
    : 'var(--border-subtle)';

  return (
    <div style={{ marginBottom: 16 }}>
      {isThresholdReached || hasHistory ? (
        <div
          className="animate-slide-up"
          style={{
            background: toneBg,
            border: `1px solid ${toneBorder}`,
            borderLeft: `4px solid ${toneColor}`,
            borderRadius: 'var(--radius-md)',
            padding: '12px 14px',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
            <div
              style={{
                background: isResolved ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.12)',
                color: toneColor,
                padding: 8,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              {isResolved ? (
                <CheckCircle2 style={{ width: 18, height: 18 }} />
              ) : isSent ? (
                <MailCheck style={{ width: 18, height: 18 }} />
              ) : isFailed ? (
                <MailWarning style={{ width: 18, height: 18 }} />
              ) : (
                <AlertTriangle style={{ width: 18, height: 18 }} />
              )}
            </div>

            <div style={{ flex: '1 1 220px', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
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
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: 11,
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 3,
                  }}
                >
                  <Settings2 style={{ width: 11, height: 11 }} />
                  Rules
                </button>
              </div>

              <p style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '3px 0 0', lineHeight: 1.45 }}>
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

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {hasHistory && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setShowHistory((v) => !v)}
                  style={{ fontSize: 11.5, padding: '6px 10px', whiteSpace: 'nowrap' }}
                >
                  <Clock style={{ width: 12, height: 12 }} />
                  History ({historyData?.history.length || 0})
                  {showHistory ? <ChevronUp style={{ width: 12, height: 12 }} /> : <ChevronDown style={{ width: 12, height: 12 }} />}
                </button>
              )}

              {!isCompleted && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => openConfirm(isFailed)}
                  disabled={escalating}
                  style={{
                    fontSize: 12,
                    padding: '6px 12px',
                    background: isFailed || !isSent ? 'var(--high)' : 'var(--bg-elevated)',
                    borderColor: isFailed || !isSent ? 'var(--high)' : 'var(--border)',
                    color: isFailed || !isSent ? '#fff' : 'var(--text-primary)',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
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
          </div>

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
                  const statusColor =
                    item.deliveryStatus === 'sent'
                      ? 'var(--completed)'
                      : item.deliveryStatus === 'failed' || item.deliveryStatus === 'not_configured'
                      ? 'var(--high)'
                      : 'var(--text-muted)';
                  return (
                    <div
                      key={item._id}
                      style={{
                        fontSize: 11.5,
                        padding: '8px 10px',
                        borderRadius: 'var(--radius-sm)',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 3,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 700, color: statusColor, textTransform: 'uppercase', fontSize: 10.5 }}>
                          {item.triggerType} • {item.deliveryStatus === 'not_configured' ? 'SMTP Not Configured' : item.deliveryStatus}
                        </span>
                        <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>
                          {item.createdAtIST || new Date(item.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)' }}>{item.reason}</div>
                      {item.recipients?.to?.length > 0 && (
                        <div style={{ color: 'var(--text-muted)', fontSize: 11, wordBreak: 'break-word' }}>
                          To: {item.recipients.to.join(', ')}
                          {item.recipients.cc?.length > 0 ? ` • CC: ${item.recipients.cc.join(', ')}` : ''}
                        </div>
                      )}
                      {item.error && (
                        <div style={{ color: 'var(--high)', fontSize: 11 }}>Error: {item.error}</div>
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
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontSize: 11,
              color: 'var(--text-muted)',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 3,
            }}
          >
            <Settings2 style={{ width: 11, height: 11 }} />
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
