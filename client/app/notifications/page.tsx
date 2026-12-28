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

      <main className="page-content" style={{ maxWidth: 960 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 14,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Bell style={{ width: 20, height: 20, color: 'var(--accent)' }} />
                <h1 style={{ fontSize: 22, fontWeight: 750, margin: 0, color: 'var(--text-primary)' }}>
                  Notifications
                </h1>
                {unreadCount > 0 && (
                  <span
                    style={{
                      fontSize: 11.5,
                      fontWeight: 700,
                      padding: '2px 9px',
                      borderRadius: 999,
                      background: 'rgba(239, 68, 68, 0.14)',
                      color: 'var(--high)',
                    }}
                  >
                    {unreadCount} unread
                  </span>
                )}
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>
                Track overdue follow-ups and escalated tasks. Dismissing a notification does not delete the underlying task.
              </p>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => void fetchNotifications(false)}
                disabled={loading}
                style={{ fontSize: 12.5, padding: '7px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
                Refresh
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                onClick={handleMarkAllRead}
                disabled={busyAction || unreadCount === 0}
                style={{ fontSize: 12.5, padding: '7px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <CheckCheck size={14} />
                Mark all read
              </button>

              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setConfirmClearOpen(true)}
                disabled={busyAction || totalCount === 0}
                style={{
                  fontSize: 12.5,
                  padding: '7px 12px',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  color: totalCount > 0 ? 'var(--high)' : undefined,
                }}
              >
                <Trash2 size={13} />
                Clear all
              </button>

              <Link
                href="/settings?tab=notifications"
                className="btn btn-ghost"
                style={{ fontSize: 12.5, padding: '7px 12px', display: 'inline-flex', alignItems: 'center', gap: 6, textDecoration: 'none' }}
              >
                <Sliders size={13} />
                Preferences
              </Link>
            </div>
          </div>

          <div
            role="tablist"
            aria-label="Notification filters"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              flexWrap: 'wrap',
              borderBottom: '1px solid var(--border-subtle)',
              paddingBottom: 12,
            }}
          >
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
                  style={{
                    padding: '6px 12px',
                    borderRadius: 'var(--radius-md)',
                    fontSize: 12.5,
                    fontWeight: active ? 700 : 500,
                    background: active ? 'var(--accent)' : 'var(--bg-surface)',
                    color: active ? '#fff' : 'var(--text-secondary)',
                    border: `1px solid ${active ? 'var(--accent)' : 'var(--border)'}`,
                    cursor: 'pointer',
                    transition: 'background-color 0.18s var(--ease-out), color 0.18s var(--ease-out), border-color 0.18s var(--ease-out)',
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
            {loading && !data ? (
              <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                <RefreshCw size={20} className="animate-spin" style={{ margin: '0 auto 10px' }} />
                Loading notifications...
              </div>
            ) : error && !data ? (
              <div style={{ padding: 36, textAlign: 'center' }} role="alert">
                <AlertTriangle size={22} style={{ color: 'var(--high)', margin: '0 auto 8px' }} />
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                  Could not load notifications
                </div>
                <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: '4px 0 14px' }}>{error}</p>
                <button type="button" className="btn btn-primary" onClick={() => void fetchNotifications(false)}>
                  Retry
                </button>
              </div>
            ) : items.length === 0 ? (
              <div style={{ padding: 44, textAlign: 'center' }}>
                <CheckCircle2 size={28} style={{ color: 'var(--completed)', margin: '0 auto 10px' }} />
                <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {activeFilter === 'unread' ? 'No unread notifications' : 'No notifications to show'}
                </div>
                <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>
                  {activeFilter === 'all'
                    ? 'All active tasks and follow-ups are currently on track.'
                    : 'Try switching to another filter tab.'}
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {items.map((item, idx) => {
                  const nextFuLabel = formatCompactISTDate(item.nextFollowUpDate);
                  const dueLabel = formatCompactISTDate(item.dueDate);
                  const dateLabel = nextFuLabel ? `Next FU ${nextFuLabel}` : dueLabel ? `Due ${dueLabel}` : null;
                  const taskHref = `/tasks?allTime=true&search=${encodeURIComponent(item.taskId)}&openTask=${encodeURIComponent(item.taskId)}`;

                  return (
                    <div
                      key={item._id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 14,
                        padding: '14px 18px',
                        borderTop: idx === 0 ? 'none' : '1px solid var(--border-subtle)',
                        background: item.isRead ? 'transparent' : 'rgba(99, 102, 241, 0.05)',
                        flexWrap: 'wrap',
                        transition: 'background-color 0.18s var(--ease-out)',
                      }}
                    >
                      <Link
                        href={taskHref}
                        onClick={() => {
                          if (!item.isRead) void markAsRead(item._id);
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          gap: 12,
                          flex: '1 1 280px',
                          minWidth: 0,
                          textDecoration: 'none',
                          cursor: 'pointer',
                          transition: 'opacity 0.16s var(--ease-out)',
                        }}
                      >
                        <span
                          aria-hidden="true"
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            marginTop: 6,
                            flexShrink: 0,
                            background: item.isRead ? 'transparent' : 'var(--accent)',
                            border: item.isRead ? '1px solid var(--border)' : 'none',
                          }}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent)' }}>
                              {item.taskId}
                            </span>
                            <span
                              style={{
                                fontSize: 13.5,
                                fontWeight: item.isRead ? 500 : 700,
                                color: 'var(--text-primary)',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {item.title}
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                            {item.reasons.includes('overdue') && (
                              <span className="header-notif-reason-pill is-overdue">
                                <Clock size={10} style={{ marginRight: 3, display: 'inline' }} />
                                Overdue
                              </span>
                            )}
                            {item.reasons.includes('escalated') && (
                              <span className="header-notif-reason-pill is-escalated">
                                <AlertTriangle size={10} style={{ marginRight: 3, display: 'inline' }} />
                                Escalated · {item.followUpCount} FUs
                              </span>
                            )}
                            {item.priority && (
                              <span className={`header-notif-priority-pill is-${item.priority.toLowerCase()}`}>
                                {item.priority}
                              </span>
                            )}
                            {dateLabel && (
                              <span style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{dateLabel}</span>
                            )}
                          </div>
                        </div>
                      </Link>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                        {!item.isRead && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            onClick={() => void markAsRead(item._id)}
                            title="Mark as read"
                            aria-label={`Mark ${item.taskId} as read`}
                            style={{ fontSize: 12, padding: '6px 10px' }}
                          >
                            <Check size={13} />
                            Read
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost"
                          onClick={() => void handleDismissOne(item._id, item.signature)}
                          title="Dismiss notification"
                          aria-label={`Dismiss ${item.taskId} notification`}
                          style={{ fontSize: 12, padding: '6px 10px', color: 'var(--text-muted)' }}
                        >
                          <X size={13} />
                          Dismiss
                        </button>
                        <Link
                          href={taskHref}
                          onClick={() => {
                            if (!item.isRead) void markAsRead(item._id);
                          }}
                          className="btn btn-ghost"
                          aria-label={`Open ${item.taskId}`}
                          style={{ fontSize: 12, padding: '6px 10px', textDecoration: 'none' }}
                        >
                          <ArrowRight size={13} />
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {pagination.pages > 1 && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                Page {pagination.page} of {pagination.pages} ({pagination.total} items)
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  style={{ fontSize: 12.5, padding: '6px 12px' }}
                >
                  <ChevronLeft size={14} /> Previous
                </button>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={page >= pagination.pages}
                  onClick={() => setPage((p) => Math.min(pagination.pages, p + 1))}
                  style={{ fontSize: 12.5, padding: '6px 12px' }}
                >
                  Next <ChevronRight size={14} />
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
