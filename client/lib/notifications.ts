import { Priority, Summary } from '@/types/task';
import { NotificationToneId } from './notificationSound';

export type NotificationReason = 'overdue' | 'escalated';

export type NotificationGroupId = 'combined' | 'overdue' | 'escalated';

export interface NotificationPreferences {
  overdueAlerts: boolean;
  escalationAlerts: boolean;
  soundAlerts: boolean;
  soundTone: NotificationToneId;
  desktopAlerts: boolean;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  overdueAlerts: true,
  escalationAlerts: true,
  soundAlerts: false,
  soundTone: 'chime',
  desktopAlerts: false,
};

export interface UnifiedNotificationItem {
  _id: string;
  taskId: string;
  title: string;
  priority?: Priority;
  dueDate: string | null;
  nextFollowUpDate: string | null;
  followUpCount?: number;
  reasons: NotificationReason[];
}

export interface NotificationGroup {
  id: NotificationGroupId;
  title: string;
  description: string;
  items: UnifiedNotificationItem[];
}

export interface NotificationFeedModel {
  totalUniqueCount: number;
  overdueTotal: number;
  escalatedTotal: number;
  groups: NotificationGroup[];
}

export function buildNotificationFeed(
  summary: Summary | undefined,
  prefs: Pick<NotificationPreferences, 'overdueAlerts' | 'escalationAlerts'>
): NotificationFeedModel {
  const overdueItems = prefs.overdueAlerts ? (summary?.overdueItems || []) : [];
  const escalatedItems = prefs.escalationAlerts ? (summary?.escalatedItems || []) : [];

  const byKey = new Map<string, UnifiedNotificationItem>();

  for (const item of overdueItems) {
    const key = item._id || item.taskId;
    byKey.set(key, {
      _id: item._id,
      taskId: item.taskId,
      title: item.title,
      priority: item.priority,
      dueDate: item.dueDate ?? null,
      nextFollowUpDate: item.nextFollowUpDate ?? null,
      reasons: ['overdue'],
    });
  }

  for (const item of escalatedItems) {
    const key = item._id || item.taskId;
    const existing = byKey.get(key);
    if (existing) {
      if (!existing.reasons.includes('escalated')) {
        existing.reasons.push('escalated');
      }
      existing.followUpCount = item.followUpCount;
      if (!existing.priority && item.priority) {
        existing.priority = item.priority;
      }
    } else {
      byKey.set(key, {
        _id: item._id,
        taskId: item.taskId,
        title: item.title,
        priority: item.priority,
        dueDate: null,
        nextFollowUpDate: null,
        followUpCount: item.followUpCount,
        reasons: ['escalated'],
      });
    }
  }

  const allItems = Array.from(byKey.values());
  const combinedItems = allItems.filter(
    (item) => item.reasons.includes('overdue') && item.reasons.includes('escalated')
  );
  const overdueOnlyItems = allItems.filter(
    (item) => item.reasons.includes('overdue') && !item.reasons.includes('escalated')
  );
  const escalatedOnlyItems = allItems.filter(
    (item) => !item.reasons.includes('overdue') && item.reasons.includes('escalated')
  );

  const groups: NotificationGroup[] = [];

  if (combinedItems.length > 0) {
    groups.push({
      id: 'combined',
      title: 'Overdue & Escalated',
      description: 'Past scheduled date and reached escalation threshold.',
      items: combinedItems,
    });
  }

  if (overdueOnlyItems.length > 0) {
    groups.push({
      id: 'overdue',
      title: 'Overdue Follow-Ups',
      description: 'Scheduled follow-up or due date has passed.',
      items: overdueOnlyItems,
    });
  }

  if (escalatedOnlyItems.length > 0) {
    groups.push({
      id: 'escalated',
      title: 'Escalated Tasks',
      description: 'Reached or exceeded follow-up threshold.',
      items: escalatedOnlyItems,
    });
  }

  // Fallback only if summary returned counts without item arrays
  const hasItemArrays =
    (summary?.overdueItems !== undefined && prefs.overdueAlerts) ||
    (summary?.escalatedItems !== undefined && prefs.escalationAlerts);

  const overdueTotal = prefs.overdueAlerts ? (summary?.overdueFollowUps || 0) : 0;
  const escalatedTotal = prefs.escalationAlerts ? (summary?.escalatedTasks || 0) : 0;
  const totalUniqueCount = hasItemArrays
    ? allItems.length
    : Math.max(overdueTotal, escalatedTotal);

  return {
    totalUniqueCount,
    overdueTotal,
    escalatedTotal,
    groups,
  };
}

export function formatCompactISTDate(dateIso: string | null | undefined): string | null {
  if (!dateIso) return null;
  const parsed = new Date(dateIso);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  }).format(parsed);
}
