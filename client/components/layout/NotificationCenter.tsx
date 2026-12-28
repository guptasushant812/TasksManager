'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  RefreshCw,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { ApiErrorKind } from '@/lib/api';
import {
  NotificationFeedModel,
  NotificationGroup,
  NotificationGroupId,
  NotificationPreferences,
  UnifiedNotificationItem,
  formatCompactISTDate,
} from '@/lib/notifications';
import { NotificationItem, NotificationsResponse } from '@/hooks/useNotifications';

const PREVIEW_LIMIT = 2;

interface NotificationCenterProps {
  feed: NotificationFeedModel;
  backendData?: NotificationsResponse | null;
  hasBackendData?: boolean;
  preferences: NotificationPreferences;
  loading: boolean;
  hasLoaded: boolean;
  error: string | null;
  errorKind?: ApiErrorKind | null;
  isClosing: boolean;
  onClose: () => void;
  onRetry: () => void;
  onMarkRead?: (taskId: string) => void;
  onMarkAllRead?: () => Promise<void>;
  onDismiss?: (taskId: string, signature: string) => Promise<void>;
  onClearAll?: () => Promise<void>;
}

function getGroupIcon(groupId: NotificationGroupId) {
  if (groupId === 'escalated') {
    return <AlertTriangle className="header-notif-group-icon is-escalated" aria-hidden="true" />;
  }
  return <Clock className="header-notif-group-icon is-overdue" aria-hidden="true" />;
}

function getTaskHref(taskId: string): string {
  const encoded = encodeURIComponent(taskId);
  return `/tasks?allTime=true&search=${encoded}&openTask=${encoded}`;
}

function NotificationTaskRow({
  item,
  onSelect,
}: {
  item: UnifiedNotificationItem;
  onSelect: () => void;
}) {
  const nextFuLabel = formatCompactISTDate(item.nextFollowUpDate);
  const dueLabel = formatCompactISTDate(item.dueDate);
  const dateLabel = nextFuLabel ? `Next FU ${nextFuLabel}` : dueLabel ? `Due ${dueLabel}` : null;

  return (
    <Link
      href={getTaskHref(item.taskId)}
      onClick={onSelect}
      className="header-notif-task-row"
      title={item.title}
    >
      <div className="header-notif-task-main">
        <div className="header-notif-task-top">
          <span className="header-notif-task-id">{item.taskId}</span>
          <span className="header-notif-task-title">{item.title}</span>
        </div>
        <div className="header-notif-task-meta">
          {item.reasons.includes('overdue') && (
            <span className="header-notif-reason-pill is-overdue">Overdue</span>
          )}
          {item.reasons.includes('escalated') && (
            <span className="header-notif-reason-pill is-escalated">
              Escalated{typeof item.followUpCount === 'number' ? ` · ${item.followUpCount} FUs` : ''}
            </span>
          )}
          {item.priority && (
            <span className={`header-notif-priority-pill is-${item.priority.toLowerCase()}`}>
              {item.priority}
            </span>
          )}
          {dateLabel && <span className="header-notif-date-label">{dateLabel}</span>}
        </div>
      </div>
      <ArrowRight className="header-notif-row-arrow" aria-hidden="true" />
    </Link>
  );
}

function NotificationGroupBlock({
  group,
  expanded,
  onToggleExpand,
  onSelectTask,
}: {
  group: NotificationGroup;
  expanded: boolean;
  onToggleExpand: () => void;
  onSelectTask: () => void;
}) {
  const isSingle = group.items.length === 1;
  const hasOverflow = group.items.length > PREVIEW_LIMIT;
  const visibleItems = expanded || !hasOverflow ? group.items : group.items.slice(0, PREVIEW_LIMIT);
  const remainingCount = group.items.length - PREVIEW_LIMIT;

  return (
    <section className={`header-notif-group is-${group.id}`} aria-label={group.title}>
      <div className="header-notif-group-header">
        <div className="header-notif-group-title-row">
          {getGroupIcon(group.id)}
          <h3 className="header-notif-group-title">{group.title}</h3>
        </div>
        <span className="header-notif-group-count" aria-label={`${group.items.length} tasks`}>
          {group.items.length}
        </span>
      </div>
      <p className="header-notif-group-desc">{group.description}</p>

      <div className="header-notif-group-items">
        {visibleItems.map((item) => (
          <NotificationTaskRow
            key={item._id || item.taskId}
            item={item}
            onSelect={onSelectTask}
          />
        ))}
      </div>

      {!isSingle && hasOverflow && (
        <button
          type="button"
          className="header-notif-expand-btn"
          onClick={onToggleExpand}
          aria-expanded={expanded}
        >
          <span>{expanded ? 'Show less' : `Show ${remainingCount} more`}</span>
          {expanded ? <ChevronUp size={13} aria-hidden="true" /> : <ChevronDown size={13} aria-hidden="true" />}
        </button>
      )}
    </section>
  );
}

function BackendPreviewRow({
  item,
  onSelect,
  onMarkRead,
  onDismiss,
}: {
  item: NotificationItem;
  onSelect: () => void;
  onMarkRead?: () => void;
  onDismiss?: () => void;
}) {
  const nextFuLabel = formatCompactISTDate(item.nextFollowUpDate);
  const dueLabel = formatCompactISTDate(item.dueDate);
  const dateLabel = nextFuLabel ? `Next FU ${nextFuLabel}` : dueLabel ? `Due ${dueLabel}` : null;

  return (
    <div
      className="header-notif-task-row"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        background: item.isRead ? 'transparent' : 'rgba(99, 102, 241, 0.06)',
      }}
    >
      <Link
        href={getTaskHref(item.taskId)}
        onClick={onSelect}
        style={{ display: 'flex', alignItems: 'flex-start', gap: 8, flex: 1, minWidth: 0, textDecoration: 'none' }}
        title={item.title}
      >
        <span
          aria-hidden="true"
          style={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            marginTop: 5,
            flexShrink: 0,
            background: item.isRead ? 'transparent' : 'var(--accent)',
            border: item.isRead ? '1px solid var(--border)' : 'none',
          }}
        />
        <div className="header-notif-task-main">
          <div className="header-notif-task-top">
            <span className="header-notif-task-id">{item.taskId}</span>
            <span
              className="header-notif-task-title"
              style={{ fontWeight: item.isRead ? 500 : 700 }}
            >
              {item.title}
            </span>
          </div>
          <div className="header-notif-task-meta">
            {item.reasons.includes('overdue') && (
              <span className="header-notif-reason-pill is-overdue">Overdue</span>
            )}
            {item.reasons.includes('escalated') && (
              <span className="header-notif-reason-pill is-escalated">
                Escalated · {item.followUpCount} FUs
              </span>
            )}
            {dateLabel && <span className="header-notif-date-label">{dateLabel}</span>}
          </div>
        </div>
      </Link>

      <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
        {!item.isRead && onMarkRead && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMarkRead();
            }}
            aria-label={`Mark ${item.taskId} as read`}
            title="Mark as read"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: 4,
              borderRadius: 4,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <Check size={13} />
          </button>
        )}
        {onDismiss && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDismiss();
            }}
            aria-label={`Dismiss ${item.taskId}`}
            title="Dismiss"
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--text-muted)',
              cursor: 'pointer',
              padding: 4,
              borderRadius: 4,
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  );
}

export default function NotificationCenter({
  feed,
  backendData,
  hasBackendData = false,
  preferences,
  loading,
  hasLoaded,
  error,
  isClosing,
  onClose,
  onRetry,
  onMarkRead,
  onMarkAllRead,
  onDismiss,
  onClearAll,
}: NotificationCenterProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<NotificationGroupId, boolean>>({
    combined: false,
    overdue: false,
    escalated: false,
  });
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const toggleGroup = (id: NotificationGroupId) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const isAnyAlertMuted = !preferences.overdueAlerts || !preferences.escalationAlerts;
  const mutedLabel =
    !preferences.overdueAlerts && !preferences.escalationAlerts
      ? 'Overdue & Escalation alerts are muted in Settings.'
      : !preferences.overdueAlerts
        ? 'Overdue alerts are muted in Settings.'
        : 'Escalation alerts are muted in Settings.';

  const backendItems = backendData?.items || [];
  const totalBadgeCount = hasBackendData ? (backendData?.unreadCount ?? 0) : feed.totalUniqueCount;
  const totalBackendCount = backendData?.totalCount ?? 0;

  const handleConfirmClearAll = async () => {
    if (!onClearAll || clearing) return;
    setClearing(true);
    try {
      await onClearAll();
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div
      className="header-notif-dropdown"
      data-closing={isClosing ? 'true' : 'false'}
      role="dialog"
      aria-label="Notification Center"
    >
      <div className="header-notif-header">
        <div className="header-notif-title-wrap">
          <Bell className="header-notif-title-icon" aria-hidden="true" />
          <h2 className="header-notif-title">Notification Center</h2>
        </div>
        <div className="header-notif-header-actions">
          {totalBadgeCount > 0 ? (
            <span className="header-notif-status-badge is-alert">
              {totalBadgeCount} {hasBackendData ? 'Unread' : `Alert${totalBadgeCount === 1 ? '' : 's'}`}
            </span>
          ) : (
            <span className="header-notif-status-badge is-clear">All clear</span>
          )}
          <button
            type="button"
            className="header-notif-close-btn"
            onClick={onClose}
            aria-label="Close notification center"
            title="Close"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      </div>

      {hasBackendData && totalBackendCount > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '6px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
            fontSize: 11.5,
          }}
        >
          <span style={{ color: 'var(--text-muted)' }}>
            Showing {Math.min(5, backendItems.length)} of {totalBackendCount}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {totalBadgeCount > 0 && onMarkAllRead && (
              <button
                type="button"
                onClick={() => void onMarkAllRead()}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: 'var(--accent)',
                  cursor: 'pointer',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <CheckCheck size={12} />
                Mark all read
              </button>
            )}
            {onClearAll && !confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  fontSize: 11.5,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Trash2 size={11} />
                Clear all
              </button>
            )}
          </div>
        </div>
      )}

      {confirmClear && (
        <div
          style={{
            padding: '10px 14px',
            background: 'rgba(239, 68, 68, 0.08)',
            borderBottom: '1px solid rgba(239, 68, 68, 0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            fontSize: 12,
          }}
        >
          <span style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
            Clear all {totalBackendCount} notifications?
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              disabled={clearing}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 4,
                border: '1px solid var(--border)',
                background: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleConfirmClearAll()}
              disabled={clearing}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                borderRadius: 4,
                border: 'none',
                background: 'var(--high)',
                color: '#fff',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {clearing ? 'Clearing…' : 'Confirm'}
            </button>
          </div>
        </div>
      )}

      <div className="header-notif-list scroll-area">
        {loading && !hasLoaded && !hasBackendData ? (
          <div className="header-notif-state" role="status" aria-live="polite">
            <RefreshCw size={18} className="animate-spin header-notif-state-icon" aria-hidden="true" />
            <span className="header-notif-empty-title">Checking alerts...</span>
            <span className="header-notif-empty-desc">Loading overdue and escalated tasks.</span>
          </div>
        ) : error && !hasLoaded && !hasBackendData ? (
          <div className="header-notif-state is-error" role="alert">
            <AlertTriangle size={18} className="header-notif-state-icon is-error" aria-hidden="true" />
            <span className="header-notif-empty-title">Couldn&apos;t load alerts</span>
            <span className="header-notif-empty-desc">{error}</span>
            <button type="button" className="header-notif-retry-btn" onClick={onRetry}>
              <RefreshCw size={12} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
        ) : hasBackendData ? (
          backendItems.length > 0 ? (
            <div className="header-notif-group-items" style={{ padding: '4px 0' }}>
              {backendItems.slice(0, 5).map((item) => (
                <BackendPreviewRow
                  key={item._id}
                  item={item}
                  onSelect={() => {
                    if (!item.isRead) onMarkRead?.(item._id);
                    onClose();
                  }}
                  onMarkRead={!item.isRead ? () => onMarkRead?.(item._id) : undefined}
                  onDismiss={() => void onDismiss?.(item._id, item.signature)}
                />
              ))}
            </div>
          ) : (
            <div className="header-notif-empty">
              <CheckCircle2 className="header-notif-empty-icon" aria-hidden="true" />
              <span className="header-notif-empty-title">All tasks &amp; follow-ups on track</span>
              <span className="header-notif-empty-desc">
                No active overdue or escalated notifications.
              </span>
            </div>
          )
        ) : feed.groups.length > 0 ? (
          <>
            {error && hasLoaded && (
              <div className="header-notif-muted-notice" role="status">
                <AlertTriangle size={12} className="header-notif-muted-icon" aria-hidden="true" />
                <span>Refresh failed. Showing last loaded alerts.</span>
              </div>
            )}
            {feed.groups.map((group) => (
              <NotificationGroupBlock
                key={group.id}
                group={group}
                expanded={expandedGroups[group.id]}
                onToggleExpand={() => toggleGroup(group.id)}
                onSelectTask={onClose}
              />
            ))}
          </>
        ) : (
          <div className="header-notif-empty">
            <CheckCircle2 className="header-notif-empty-icon" aria-hidden="true" />
            <span className="header-notif-empty-title">All tasks &amp; follow-ups on track</span>
            <span className="header-notif-empty-desc">
              No overdue follow-ups or escalated tasks right now.
            </span>
          </div>
        )}

        {isAnyAlertMuted && (
          <div className="header-notif-muted-notice">
            <Info size={12} className="header-notif-muted-icon" aria-hidden="true" />
            <span>{mutedLabel}</span>
          </div>
        )}
      </div>

      <div className="header-notif-footer">
        <Link
          href="/notifications"
          onClick={onClose}
          className="header-notif-settings-link"
          style={{ fontWeight: 700, color: 'var(--accent)' }}
        >
          <span>View All Notifications</span>
          <ArrowRight size={12} aria-hidden="true" />
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Link
            href="/settings?tab=notifications"
            onClick={onClose}
            className="header-notif-settings-link"
            title="Configure Notification Preferences in Settings"
            aria-label="Notification settings"
          >
            <Sliders size={12} aria-hidden="true" />
          </Link>
          <button
            type="button"
            className="header-notif-refresh-btn"
            onClick={onRetry}
            disabled={loading}
            title="Refresh alerts"
            aria-label="Refresh alerts"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            <span>{loading ? 'Syncing' : 'Refresh'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
