'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  RefreshCw,
  Sliders,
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

const PREVIEW_LIMIT = 2;

interface NotificationCenterProps {
  feed: NotificationFeedModel;
  preferences: NotificationPreferences;
  loading: boolean;
  hasLoaded: boolean;
  error: string | null;
  errorKind?: ApiErrorKind | null;
  isClosing: boolean;
  onClose: () => void;
  onRetry: () => void;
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

export default function NotificationCenter({
  feed,
  preferences,
  loading,
  hasLoaded,
  error,
  isClosing,
  onClose,
  onRetry,
}: NotificationCenterProps) {
  const [expandedGroups, setExpandedGroups] = useState<Record<NotificationGroupId, boolean>>({
    combined: false,
    overdue: false,
    escalated: false,
  });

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
          {feed.totalUniqueCount > 0 ? (
            <span className="header-notif-status-badge is-alert">
              {feed.totalUniqueCount} Alert{feed.totalUniqueCount === 1 ? '' : 's'}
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

      <div className="header-notif-list">
        {loading && !hasLoaded ? (
          <div className="header-notif-state" role="status" aria-live="polite">
            <RefreshCw size={18} className="animate-spin header-notif-state-icon" aria-hidden="true" />
            <span className="header-notif-empty-title">Checking alerts...</span>
            <span className="header-notif-empty-desc">Loading overdue and escalated tasks.</span>
          </div>
        ) : error && !hasLoaded ? (
          <div className="header-notif-state is-error" role="alert">
            <AlertTriangle size={18} className="header-notif-state-icon is-error" aria-hidden="true" />
            <span className="header-notif-empty-title">Couldn&apos;t load alerts</span>
            <span className="header-notif-empty-desc">{error}</span>
            <button type="button" className="header-notif-retry-btn" onClick={onRetry}>
              <RefreshCw size={12} aria-hidden="true" />
              <span>Retry</span>
            </button>
          </div>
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
          href="/settings?tab=notifications"
          onClick={onClose}
          className="header-notif-settings-link"
          title="Configure Notification Preferences in Settings"
        >
          <Sliders size={12} aria-hidden="true" />
          <span>Notification settings</span>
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
  );
}
