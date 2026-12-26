'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { apiFetch, ApiError, ApiErrorKind, buildQueryString } from '@/lib/api';
import { NotificationPreferences } from '@/lib/notifications';
import { isSessionActive, subscribeToSessionEvents } from '@/lib/sessionManager';
import { Priority } from '@/types/task';

export type NotificationFilter = 'all' | 'unread' | 'combined' | 'overdue' | 'escalated';

export interface NotificationItem {
  _id: string;
  taskId: string;
  title: string;
  priority: Priority;
  workStatus: string;
  dueDate: string | null;
  nextFollowUpDate: string | null;
  followUpCount: number;
  reasons: ('overdue' | 'escalated')[];
  signature: string;
  isRead: boolean;
  readAt: string | null;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
  totalCount: number;
  combinedCount: number;
  overdueCount: number;
  escalatedCount: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

const NOTIFS_CHANGED_EVENT = 'tasksmanagerNotificationsChanged';

function broadcastNotificationsChanged() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(NOTIFS_CHANGED_EVENT));
}

export function useNotifications(
  preferences: Pick<NotificationPreferences, 'overdueAlerts' | 'escalationAlerts'>,
  options: { filter?: NotificationFilter; page?: number; limit?: number; enabled?: boolean } = {}
) {
  const { filter = 'all', page = 1, limit = 5, enabled = true } = options;
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [hasBackendData, setHasBackendData] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ApiErrorKind | null>(null);
  const mountedRef = useRef(true);
  const lastPayloadRef = useRef('');

  const fetchNotifications = useCallback(
    async (silent = false) => {
      if (!enabled || !isSessionActive()) return;
      if (!silent) {
        setLoading(true);
        setError(null);
        setErrorKind(null);
      }
      try {
        const qs = buildQueryString({
          overdue: preferences.overdueAlerts ? 'true' : 'false',
          escalated: preferences.escalationAlerts ? 'true' : 'false',
          filter,
          page,
          limit,
        });
        const res = await apiFetch<NotificationsResponse>(`/api/notifications${qs}`, { silent });
        if (!mountedRef.current) return;
        if (res && Array.isArray(res.items)) {
          const serialized = JSON.stringify(res);
          if (serialized !== lastPayloadRef.current) {
            lastPayloadRef.current = serialized;
            setData(res);
          }
          setHasBackendData(true);
          setError(null);
          setErrorKind(null);
        } else {
          setHasBackendData(false);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (!silent) {
          if (err instanceof ApiError) {
            setError(err.message);
            setErrorKind(err.kind);
          } else {
            setError('Could not load notifications.');
            setErrorKind('server');
          }
        }
      } finally {
        if (!silent && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [enabled, preferences.overdueAlerts, preferences.escalationAlerts, filter, page, limit]
  );

  useEffect(() => {
    mountedRef.current = true;
    if (enabled && isSessionActive()) {
      void fetchNotifications(false);
    }

    const handleSync = () => {
      void fetchNotifications(true);
    };
    window.addEventListener(NOTIFS_CHANGED_EVENT, handleSync);
    const unsubSession = subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        setData(null);
        setHasBackendData(false);
      } else if (type === 'unlock') {
        void fetchNotifications(true);
      }
    });

    return () => {
      mountedRef.current = false;
      window.removeEventListener(NOTIFS_CHANGED_EVENT, handleSync);
      unsubSession();
    };
  }, [enabled, fetchNotifications]);

  const markAsRead = useCallback(
    async (taskId: string) => {
      setData((prev) => {
        if (!prev) return prev;
        const target = prev.items.find((i) => i._id === taskId);
        const wasUnread = target && !target.isRead;
        return {
          ...prev,
          unreadCount: wasUnread ? Math.max(0, prev.unreadCount - 1) : prev.unreadCount,
          items: prev.items.map((i) => (i._id === taskId ? { ...i, isRead: true } : i)),
        };
      });
      try {
        await apiFetch(`/api/notifications/${taskId}/read`, { method: 'PATCH', silent: true });
        broadcastNotificationsChanged();
      } catch {
        void fetchNotifications(true);
      }
    },
    [fetchNotifications]
  );

  const markAllAsRead = useCallback(async () => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            unreadCount: 0,
            items: prev.items.map((i) => ({ ...i, isRead: true })),
          }
        : prev
    );
    try {
      await apiFetch('/api/notifications/mark-all-read', { method: 'POST' });
      broadcastNotificationsChanged();
      await fetchNotifications(true);
    } catch (err) {
      await fetchNotifications(true);
      throw err;
    }
  }, [fetchNotifications]);

  const dismissNotification = useCallback(
    async (taskId: string, signature: string) => {
      setData((prev) => {
        if (!prev) return prev;
        const target = prev.items.find((i) => i._id === taskId);
        const wasUnread = target && !target.isRead;
        return {
          ...prev,
          totalCount: Math.max(0, prev.totalCount - 1),
          unreadCount: wasUnread ? Math.max(0, prev.unreadCount - 1) : prev.unreadCount,
          items: prev.items.filter((i) => i._id !== taskId),
        };
      });
      try {
        await apiFetch(`/api/notifications/${taskId}/dismiss`, {
          method: 'POST',
          body: { signature },
        });
        broadcastNotificationsChanged();
        await fetchNotifications(true);
      } catch (err) {
        await fetchNotifications(true);
        throw err;
      }
    },
    [fetchNotifications]
  );

  const clearAllNotifications = useCallback(async () => {
    try {
      await apiFetch('/api/notifications/clear-all', { method: 'POST' });
      broadcastNotificationsChanged();
      await fetchNotifications(false);
    } catch (err) {
      await fetchNotifications(true);
      throw err;
    }
  }, [fetchNotifications]);

  return {
    data,
    hasBackendData,
    loading,
    error,
    errorKind,
    fetchNotifications,
    markAsRead,
    markAllAsRead,
    dismissNotification,
    clearAllNotifications,
  };
}
