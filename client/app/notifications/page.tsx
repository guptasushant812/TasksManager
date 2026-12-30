'use client';

import { useState } from 'react';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import { useTaskContext } from '@/context/TaskContext';
import { useNotifications, NotificationFilter } from '@/hooks/useNotifications';
import { formatCompactISTDate } from '@/lib/notifications';
import { getLocalNotificationPreferences, subscribeToAccountPreferences } from '@/lib/accountSync';
import { useEffect } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  RefreshCw,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { showErrorToast, showSuccessToast } from '@/lib/toast';

const FILTER_TABS: { id: NotificationFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'unread', label: 'Unread' },
  { id: 'combined', label: 'Overdue & Escalated' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'escalated', label: 'Escalated' },
];

export default function NotificationsPage() {
  const { filters, handleTaskCreated } = useTaskContext();
  const [notifPrefs, setNotifPrefs] = useState(() => getLocalNotificationPreferences());
  const [activeFilter, setActiveFilter] = useState<NotificationFilter>('all');
  const [page, setPage] = useState(1);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    return subscribeToAccountPreferences(() => {
      setNotifPrefs(getLocalNotificationPreferences());
    });
  }, []);

  const {
    data,
    loading,
    error,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
    dismissNotification,
    clearAllNotifications,
  } = useNotifications(notifPrefs, {
    filter: activeFilter,
    page,
    limit: 20,
    enabled: true,
  });

  const items = data?.items || [];
  const totalCount = data?.totalCount || 0;
  const unreadCount = data?.unreadCount || 0;
  const pagination = data?.pagination || { page: 1, limit: 20, total: 0, pages: 1 };

  const handleMarkAllRead = async () => {
    if (busyAction || unreadCount === 0) return;
    setBusyAction(true);
    try {
      await markAllAsRead();
      showSuccessToast('All notifications marked as read');
    } catch {
      showErrorToast('Failed to mark notifications as read');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmClearAll = async () => {
    if (busyAction) return;
    setBusyAction(true);
    try {
      await clearAllNotifications();
      setConfirmClearOpen(false);
      showSuccessToast('Active notifications cleared');
    } catch {
      showErrorToast('Failed to clear notifications');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDismissOne = async (taskId: string, signature: string) => {
    try {
      await dismissNotification(taskId, signature);
      showSuccessToast('Notification dismissed');
    } catch {
      showErrorToast('Could not dismiss notification');
    }
  };

  return (
    <div className="page-layout">
      <Header filters={filters} onTaskCreated={handleTaskCreated} />

      <main className="page-content notif-page-container">
        <div className="notif-page-shell">
          <div className="notif-page-header">
            <div className="notif-page-title-block">
              <div className="notif-page-title-row">
                <Bell className="notif-page-title-icon" aria-hidden="true" />
                <h1 className="notif-page-title">Notifications</h1>
                {unreadCount > 0 ? (
                  <span className="header-notif-status-badge is-alert">
                    {unreadCount} Unread
                  </span>
                ) : totalCount > 0 ? (
                  <span className="header-notif-status-badge is-active">
                    {totalCount} Active
                  </span>
                ) : (
                  <span className="header-notif-status-badge is-clear">All clear</span>
                )}
              </div>
              <p className="notif-page-subtitle">
                Track overdue follow-ups and escalated tasks. Dismissing a notification does not delete the underlying task.
              </p>
            </div>

            <div className="notif-page-toolbar">
              <button
                type="button"
                className="notif-page-tool-btn"
                onClick={() => void fetchNotifications(false)}
                disabled={loading}
              >
                <RefreshCw size={14} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
                <span>Refresh</span>
              </button>

              <button
                type="button"
                className="notif-page-tool-btn"
                onClick={handleMarkAllRead}
                disabled={busyAction || unreadCount === 0}
              >
                <CheckCheck size={14} aria-hidden="true" />
                <span>Mark all read</span>
              </button>

              <button
                type="button"
                className={`notif-page-tool-btn ${totalCount > 0 ? 'is-danger' : ''}`}
                onClick={() => setConfirmClearOpen(true)}
                disabled={busyAction || totalCount === 0}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Clear all</span>
              </button>

              <Link href="/settings?tab=notifications" className="notif-page-tool-btn">
                <Sliders size={14} aria-hidden="true" />
                <span>Preferences</span>
              </Link>
            </div>
          </div>

          <div role="tablist" aria-label="Notification filters" className="notif-page-tabs">
            {FILTER_TABS.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setActiveFilter(tab.id);
                    setPage(1);
                  }}
                  className={`notif-page-tab ${active ? 'is-active' : ''}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="notif-page-list-card">
            {loading && !data ? (
              <div className="notif-page-state" role="status" aria-live="polite">
                <RefreshCw size={20} className="animate-spin" aria-hidden="true" />
                <span>Loading notifications...</span>
              </div>
            ) : error && !data ? (
              <div className="notif-page-state is-error" role="alert">
                <AlertTriangle size={22} className="notif-page-state-icon is-error" aria-hidden="true" />
                <div className="notif-page-state-title">Could not load notifications</div>
                <p className="notif-page-state-desc">{error}</p>
                <button type="button" className="btn btn-primary" onClick={() => void fetchNotifications(false)}>
                  Retry
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="notif-page-state">
                <CheckCircle2 size={28} className="notif-page-state-icon is-clear" aria-hidden="true" />
                <div className="notif-page-state-title">
                  {activeFilter === 'unread' ? 'No unread notifications' : 'No notifications to show'}
                </div>
                <p className="notif-page-state-desc">
                  {activeFilter === 'all'
                    ? 'All active tasks and follow-ups are currently on track.'
                    : 'Try switching to another filter tab.'}
                </p>
              </div>
            ) : (
              <div className="notif-page-list">
                {items.map((item) => {
                  const nextFuLabel = formatCompactISTDate(item.nextFollowUpDate);
                  const dueLabel = formatCompactISTDate(item.dueDate);
                  const dateLabel = nextFuLabel ? `Next FU ${nextFuLabel}` : dueLabel ? `Due ${dueLabel}` : null;
                  const taskHref = `/tasks?allTime=true&search=${encodeURIComponent(item.taskId)}&openTask=${encodeURIComponent(item.taskId)}`;

                  return (
                    <div
                      key={item._id}
                      className={`notif-page-row ${item.isRead ? 'is-read' : 'is-unread'}`}
                    >
                      <Link
                        href={taskHref}
                        onClick={() => {
                          if (!item.isRead) void markAsRead(item._id);
                        }}
                        className="notif-page-row-link"
                      >
                        <span
                          aria-hidden="true"
                          className={`header-notif-unread-dot ${item.isRead ? 'is-read' : 'is-unread'}`}
                        />
                        <div className="notif-page-row-main">
                          <div className="notif-page-row-top">
                            <span className="header-notif-task-id">{item.taskId}</span>
                            <span className="notif-page-row-title">{item.title}</span>
                          </div>

                          <div className="notif-page-row-meta">
                            {item.reasons.includes('overdue') && (
                              <span className="header-notif-reason-pill is-overdue">
                                <Clock size={10} aria-hidden="true" />
                                <span>Overdue</span>
                              </span>
                            )}
                            {item.reasons.includes('escalated') && (
                              <span className="header-notif-reason-pill is-escalated">
                                <AlertTriangle size={10} aria-hidden="true" />
                                <span>Escalated · {item.followUpCount} FUs</span>
                              </span>
                            )}
                            {item.priority && (
                              <span className={`header-notif-priority-pill is-${item.priority.toLowerCase()}`}>
                                {item.priority}
                              </span>
                            )}
                            {dateLabel && (
                              <span className="header-notif-date-label">{dateLabel}</span>
                            )}
                          </div>
                        </div>
                      </Link>

                      <div className="notif-page-row-actions">
                        <Link
                          href={taskHref}
                          onClick={() => {
                            if (!item.isRead) void markAsRead(item._id);
                          }}
                          className="notif-page-open-btn"
                          aria-label={`Open task ${item.taskId}`}
                        >
                          <span>Open Task</span>
                          <ArrowRight size={13} aria-hidden="true" />
                        </Link>
                        {!item.isRead && (
                          <button
                            type="button"
                            className="notif-page-action-btn"
                            onClick={() => void markAsRead(item._id)}
                            title="Mark as read"
                            aria-label={`Mark ${item.taskId} as read`}
                          >
                            <Check size={13} aria-hidden="true" />
                            <span>Mark Read</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="notif-page-action-btn is-dismiss"
                          onClick={() => void handleDismissOne(item._id, item.signature)}
                          title="Dismiss notification"
                          aria-label={`Dismiss ${item.taskId} notification`}
                        >
                          <X size={13} aria-hidden="true" />
                          <span>Dismiss</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {pagination.pages > 1 && (
            <div className="notif-page-pagination">
              <span className="notif-page-pagination-info">
                Page {pagination.page} of {pagination.pages} ({pagination.total} items)
              </span>
              <div className="notif-page-pagination-btns">
                <button
                  type="button"
                  className="notif-page-tool-btn"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  className="notif-page-tool-btn"
                  disabled={page >= pagination.pages}
                  onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                >
                  <span>Next</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {confirmClearOpen && (
        <div className="app-dialog-overlay" onClick={() => !busyAction && setConfirmClearOpen(false)}>
          <div className="app-dialog-box" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 420 }}>
            <div className="app-dialog-accent-bar app-dialog-accent-primary" />
            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-primary">
                  <Trash2 style={{ width: 18, height: 18 }} />
                </div>
                <div>
                  <h3 className="app-dialog-title">Clear All Notifications?</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmClearOpen(false)}
                className="app-dialog-close-btn"
                aria-label="Close"
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>
            <div className="app-dialog-body">
              <p className="app-dialog-desc">
                This will dismiss all {totalCount} active notification{totalCount === 1 ? '' : 's'} from your feed.
                Your tasks and follow-ups will not be deleted.
              </p>
            </div>
            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => setConfirmClearOpen(false)}
                disabled={busyAction}
              >
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-primary"
                onClick={handleConfirmClearAll}
                disabled={busyAction}
              >
                {busyAction ? 'Clearing…' : 'Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
