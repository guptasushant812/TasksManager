'use client';
import { useState, useRef, useEffect, useCallback } from 'react';
import dynamic from 'next/dynamic';
import { TaskFilters } from '@/types/task';

const NewTaskModal = dynamic(() => import('@/components/tasks/NewTaskModal'), { ssr: false });
const NotificationCenter = dynamic(() => import('@/components/layout/NotificationCenter'), { ssr: false });
import {
  buildNotificationFeed,
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationPreferences,
} from '@/lib/notifications';
import {
  initAudioOnUserGesture,
  playNotificationTone,
} from '@/lib/notificationSound';
import { getLocalNotificationPreferences, subscribeToAccountPreferences } from '@/lib/accountSync';
import { useNotifications } from '@/hooks/useNotifications';
import {
  Bell,
  Plus,
  Share2,
  Sliders,
  Lock,
  LogOut
} from 'lucide-react';
import { useTaskContext } from '@/context/TaskContext';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { lockSession, logoutSession } from '@/lib/sessionManager';
import { clearAllResumeAndDraftState } from '@/lib/appResumeState';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';

interface HeaderProps {
  filters: TaskFilters;
  onTaskCreated: () => void;
}

export default function Header({ filters, onTaskCreated }: HeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const isSharePage = pathname === '/sharing';
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  useEffect(() => {
    setProfileOpen(false);
    setNotifOpen(false);
  }, [pathname]);
  const { shouldRender: showNotifDropdown, isClosing: notifClosing } = useAnimatedPresence(notifOpen, 150);
  const { shouldRender: showProfileDropdown, isClosing: profileClosing } = useAnimatedPresence(profileOpen, 150);
  const [notifPreferences, setNotifPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);

  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileTriggerRef = useRef<HTMLButtonElement>(null);
  const notifTriggerRef = useRef<HTMLButtonElement>(null);
  const prevAlertsCountRef = useRef<number | null>(null);

  const taskContext = useTaskContext();
  const {
    newTaskModalOpen: showModal,
    newTaskModalMode,
    openNewTaskModal,
    closeNewTaskModal,
    setNewTaskModalMode,
    summary,
    summaryLoading,
    summaryHasLoaded,
    summaryError,
    summaryErrorKind,
    retrySummary,
  } = taskContext;

  // Sync notification preferences from settings and initialize audio unlock
  useEffect(() => {
    initAudioOnUserGesture();
    const loadPreferences = () => {
      setNotifPreferences(getLocalNotificationPreferences());
    };

    loadPreferences();
    return subscribeToAccountPreferences(loadPreferences);
  }, []);

  const notificationFeed = buildNotificationFeed(summary, notifPreferences);
  const {
    data: backendNotifications,
    hasBackendData,
    loading: notifBackendLoading,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
    dismissNotification,
    clearAllNotifications,
  } = useNotifications(notifPreferences, { filter: 'all', page: 1, limit: 5, enabled: true });

  const activeAlertsCount = hasBackendData
    ? (backendNotifications?.unreadCount ?? 0)
    : notificationFeed.totalUniqueCount;
  const overdueCount = notificationFeed.overdueTotal;
  const escalatedCount = notificationFeed.escalatedTotal;
  const showOverdue = notifPreferences.overdueAlerts && overdueCount > 0;
  const showEscalated = notifPreferences.escalationAlerts && escalatedCount > 0;

  useEffect(() => {
    if (summaryHasLoaded) {
      void fetchNotifications(true);
    }
  }, [summary, summaryHasLoaded, fetchNotifications]);

  const playChime = useCallback((fromUserGesture = false) => {
    if (!notifPreferences.soundAlerts || typeof window === 'undefined') return;
    void playNotificationTone(notifPreferences.soundTone || 'chime', { fromUserGesture });
  }, [notifPreferences.soundAlerts, notifPreferences.soundTone]);

  const toggleNotifOpen = () => {
    const nextState = !notifOpen;
    setNotifOpen(nextState);
    if (nextState) {
      playChime(true);
    }
  };

  // Use device notification when permitted; play selected audio tone when soundAlerts is enabled
  useEffect(() => {
    if (prevAlertsCountRef.current === null) {
      prevAlertsCountRef.current = activeAlertsCount;
      return;
    }

    if (activeAlertsCount > prevAlertsCountRef.current) {
      const canUseDeviceNotification =
        notifPreferences.desktopAlerts &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted';

      let sentDeviceNotification = false;

      if (canUseDeviceNotification) {
        const parts: string[] = [];
        if (showOverdue) parts.push(`${overdueCount} overdue follow-up${overdueCount > 1 ? 's' : ''}`);
        if (showEscalated) parts.push(`${escalatedCount} escalated task${escalatedCount > 1 ? 's' : ''}`);
        if (parts.length > 0) {
          try {
            new Notification('TasksManager Alert', {
              body: `Attention needed: ${parts.join(' and ')}.`,
            });
            sentDeviceNotification = true;
          } catch {}
        }
      }

      if (!sentDeviceNotification) {
        playChime(false);
      }
    }
    prevAlertsCountRef.current = activeAlertsCount;
  }, [activeAlertsCount, notifPreferences.desktopAlerts, showOverdue, showEscalated, overdueCount, escalatedCount, playChime]);

  // Close dropdowns on outside click or Escape
  useEffect(() => {
    function handleClick(e: MouseEvent | TouchEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (notifOpen) {
          setNotifOpen(false);
          notifTriggerRef.current?.focus();
        }
        if (profileOpen) {
          setProfileOpen(false);
          profileTriggerRef.current?.focus();
        }
      }
    }
    if (profileOpen || notifOpen) {
      document.addEventListener('mousedown', handleClick);
      document.addEventListener('touchstart', handleClick, { passive: true });
      document.addEventListener('keydown', handleKeyDown);
    }
    return () => {
      document.removeEventListener('mousedown', handleClick);
      document.removeEventListener('touchstart', handleClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen, notifOpen]);

  return (
    <>
      <header className="app-header sticky top-0 z-40">
        <div className="header-actions">
          <div className="header-actions-group">
            <Link
              href="/sharing"
              className={`header-btn header-btn-share${isSharePage ? ' is-active' : ''}`}
              title="Share & Access Management"
              aria-label="Share & Access Management"
              aria-current={isSharePage ? 'page' : undefined}
            >
              <Share2 className="header-share-icon" style={{ width: 15, height: 15, strokeWidth: 2.5, flexShrink: 0 }} />
              <span className="header-share-text">Share</span>
            </Link>

            <button
              id="btn-new-task"
              type="button"
              className="header-btn header-btn-new-task"
              onClick={() => openNewTaskModal(null)}
              title="Create New Task"
            >
              <Plus className="header-new-task-icon" style={{ width: 15, height: 15, strokeWidth: 2.5, flexShrink: 0 }} />
              <span className="header-new-task-text">
                <span className="header-new-task-word">New </span>Task
              </span>
            </button>
          </div>

          <div className="header-divider" role="separator" aria-orientation="vertical" />

          <div className="header-utility-group">
            <div ref={notifRef} className="header-notif-wrapper">
              <button
                ref={notifTriggerRef}
                type="button"
                className={`header-btn header-notif-btn ${notifOpen ? 'is-open' : ''}`}
                onClick={toggleNotifOpen}
                aria-label={`Notifications${activeAlertsCount > 0 ? ` (${activeAlertsCount} active alerts)` : ''}`}
                title={activeAlertsCount > 0 ? `${activeAlertsCount} items require attention` : 'Notifications'}
                aria-expanded={notifOpen}
                aria-haspopup="dialog"
              >
                <Bell style={{ width: 18, height: 18, strokeWidth: 2.5 }} />
                {activeAlertsCount > 0 && (
                  <span className="header-notif-badge">
                    {activeAlertsCount > 9 ? '9+' : activeAlertsCount}
                  </span>
                )}
              </button>

              {showNotifDropdown && (
                <NotificationCenter
                  feed={notificationFeed}
                  backendData={backendNotifications}
                  hasBackendData={hasBackendData}
                  preferences={notifPreferences}
                  loading={summaryLoading || notifBackendLoading}
                  hasLoaded={summaryHasLoaded}
                  error={summaryError}
                  errorKind={summaryErrorKind}
                  isClosing={notifClosing}
                  onClose={() => setNotifOpen(false)}
                  onRetry={() => {
                    retrySummary();
                    void fetchNotifications(false);
                  }}
                  onMarkRead={(id) => void markAsRead(id)}
                  onMarkAllRead={markAllAsRead}
                  onDismiss={dismissNotification}
                  onClearAll={clearAllNotifications}
                />
              )}
            </div>

            <div ref={profileRef} style={{ position: 'relative' }}>
            <button
              ref={profileTriggerRef}
              type="button"
              className={`header-btn header-user-btn ${profileOpen ? 'is-open' : ''}`}
              onClick={() => setProfileOpen(!profileOpen)}
              aria-label="User menu"
              aria-haspopup="menu"
              aria-expanded={profileOpen}
            >
              SG
            </button>

            {showProfileDropdown && (
              <div
                className="header-profile-dropdown scroll-area animate-slide-down"
                data-closing={profileClosing ? 'true' : 'false'}
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 12px)',
                  zIndex: 50,
                  width: 240,
                  maxWidth: 'calc(100vw - 24px)',
                  background: 'var(--bg-surface)',
                  border: 'var(--border-width-layout) solid var(--border)',
                  borderRadius: 'var(--radius-md)',
                  boxShadow: 'var(--box-shadow-brutalist)',
                  overflow: 'hidden',
                  padding: '12px',
                }}
              >
                <div style={{ padding: '12px 12px 8px', borderBottom: '1px solid var(--border-subtle)', marginBottom: 4 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Sushant Gupta</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Workspace Admin</div>
                </div>

                <Link href="/settings" onClick={() => setProfileOpen(false)} style={{ textDecoration: 'none' }}>
                  <button
                    type="button"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      width: '100%',
                      padding: '8px 12px',
                      background: 'transparent',
                      border: 'none',
                      borderRadius: 'var(--radius-md)',
                      cursor: 'pointer',
                      color: 'var(--text-secondary)',
                      fontSize: 13,
                      fontWeight: 500,
                      textAlign: 'left',
                      transition: 'background-color 0.15s var(--ease-out), color 0.15s var(--ease-out)',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.background = 'var(--bg-hover)';
                      e.currentTarget.style.color = 'var(--text-primary)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.background = 'transparent';
                      e.currentTarget.style.color = 'var(--text-secondary)';
                    }}
                  >
                    <Sliders size={15} style={{ marginRight: 8, opacity: 0.85 }} />
                    Settings
                  </button>
                </Link>

                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    const currentPath = typeof window !== 'undefined' ? window.location.pathname + window.location.search : undefined;
                    lockSession('manual', currentPath);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    width: '100%',
                    padding: '8px 12px',
                    background: 'transparent',
                    border: 'none',
                    borderRadius: 'var(--radius-md)',
                    cursor: 'pointer',
                    color: 'var(--text-secondary)',
                    fontSize: 13,
                    fontWeight: 500,
                    textAlign: 'left',
                    transition: 'background-color 0.15s var(--ease-out), color 0.15s var(--ease-out)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--bg-hover)';
                    e.currentTarget.style.color = 'var(--text-primary)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                    e.currentTarget.style.color = 'var(--text-secondary)';
                  }}
                >
                  <Lock size={15} style={{ marginRight: 8, opacity: 0.85 }} />
                  Lock Workspace
                </button>

                <div style={{ height: 1, background: 'var(--border-subtle)', margin: '4px 0' }} />

                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    clearAllResumeAndDraftState();
                    logoutSession();
                    router.replace('/');
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    width: '100%',
                    padding: '8px 12px',
                    background: 'transparent',
                    border: 'none',
                    borderRadius: 'var(--radius-md)',
                    cursor: 'pointer',
                    color: 'var(--high)',
                    fontSize: 13,
                    fontWeight: 500,
                    textAlign: 'left',
                    transition: 'background-color 0.15s var(--ease-out)',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.background = 'var(--high-bg)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <LogOut size={15} style={{ marginRight: 8, opacity: 0.85 }} />
                  Logout
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>

      {showModal && (
        <NewTaskModal
          defaultFilters={filters}
          initialMode={newTaskModalMode}
          onModeChange={setNewTaskModalMode}
          onClose={closeNewTaskModal}
          onSaved={() => { closeNewTaskModal(); onTaskCreated(); }}
        />
      )}
    </>
  );
}
