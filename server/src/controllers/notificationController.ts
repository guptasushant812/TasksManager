import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import NotificationState from '../models/NotificationState';
import { getISTStartOfToday } from '../utils/istDate';

export interface ActiveNotificationItem {
  _id: string;
  taskId: string;
  title: string;
  priority: 'High' | 'Medium' | 'Low';
  workStatus: string;
  dueDate: string | null;
  nextFollowUpDate: string | null;
  followUpCount: number;
  reasons: ('overdue' | 'escalated')[];
  signature: string;
  isRead: boolean;
  readAt: string | null;
}

async function computeActiveAlertItems(options: {
  includeOverdue: boolean;
  includeEscalated: boolean;
}): Promise<ActiveNotificationItem[]> {
  const { includeOverdue, includeEscalated } = options;
  if (!includeOverdue && !includeEscalated) return [];

  const [escalationSettings, activeTasks] = await Promise.all([
    EscalationSettings.findOne().lean(),
    Task.find(
      { isDeleted: false, workStatus: { $in: ['InProgress', 'Pending'] } },
      'taskId title priority workStatus dueDate updatedAt'
    )
      .sort({ updatedAt: -1 })
      .lean(),
  ]);

  if (activeTasks.length === 0) return [];

  const taskIds = activeTasks.map((t) => t._id);
  const followUpStats = await FollowUp.aggregate([
    { $match: { taskId: { $in: taskIds }, isDeleted: false } },
    { $sort: { followUpNumber: -1, createdAt: -1, followUpDate: -1 } },
    {
      $group: {
        _id: '$taskId',
        fuCount: { $sum: 1 },
        nextFollowUpDate: { $first: '$nextFollowUpDate' },
      },
    },
  ]);

  const statsByTaskId = new Map<string, { fuCount: number; nextFollowUpDate: Date | null }>();
  for (const row of followUpStats) {
    statsByTaskId.set(String(row._id), {
      fuCount: row.fuCount || 0,
      nextFollowUpDate: row.nextFollowUpDate || null,
    });
  }

  const todayCutoff = getISTStartOfToday();
  const escEnabled = Boolean(escalationSettings?.enabled);
  const escThreshold = escalationSettings?.threshold || 3;

  const states = await NotificationState.find({ taskId: { $in: taskIds } }).lean();
  const stateByTaskId = new Map<string, any>();
  for (const st of states) {
    stateByTaskId.set(String(st.taskId), st);
  }

  const items: ActiveNotificationItem[] = [];

  for (const task of activeTasks) {
    const idStr = String(task._id);
    const stats = statsByTaskId.get(idStr);
    const fuCount = stats?.fuCount || 0;
    const nextFuDate = stats?.nextFollowUpDate ? new Date(stats.nextFollowUpDate) : null;
    const dueDate = task.dueDate ? new Date(task.dueDate) : null;

    const isOverdue =
      includeOverdue &&
      ((nextFuDate !== null && !Number.isNaN(nextFuDate.getTime()) && nextFuDate < todayCutoff) ||
        (dueDate !== null && !Number.isNaN(dueDate.getTime()) && dueDate < todayCutoff));

    const isEscalated = includeEscalated && escEnabled && fuCount >= escThreshold;

    if (!isOverdue && !isEscalated) continue;

    const reasons: ('overdue' | 'escalated')[] = [];
    if (isOverdue) reasons.push('overdue');
    if (isEscalated) reasons.push('escalated');
    const signature = reasons.join('+');

    const state = stateByTaskId.get(idStr);
    if (state?.isDismissed && state.dismissedSignature === signature) {
      continue;
    }

    items.push({
      _id: idStr,
      taskId: task.taskId,
      title: task.title,
      priority: task.priority,
      workStatus: task.workStatus,
      dueDate: dueDate ? dueDate.toISOString() : null,
      nextFollowUpDate: nextFuDate ? nextFuDate.toISOString() : null,
      followUpCount: fuCount,
      reasons,
      signature,
      isRead: Boolean(state?.isRead),
      readAt: state?.readAt ? new Date(state.readAt).toISOString() : null,
    });
  }

  // Predictable ordering: unread first, then combined > escalated > overdue, then High > Medium > Low
  const priorityRank: Record<string, number> = { High: 3, Medium: 2, Low: 1 };
  items.sort((a, b) => {
    if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
    if (a.reasons.length !== b.reasons.length) return b.reasons.length - a.reasons.length;
    const pDiff = (priorityRank[b.priority] || 0) - (priorityRank[a.priority] || 0);
    if (pDiff !== 0) return pDiff;
    return b.taskId.localeCompare(a.taskId);
  });

  return items;
}

export async function listNotifications(req: Request, res: Response, next: NextFunction) {
  try {
    const includeOverdue = req.query.overdue !== 'false';
    const includeEscalated = req.query.escalated !== 'false';
    const filter = typeof req.query.filter === 'string' ? req.query.filter : 'all';
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));

    const allItems = await computeActiveAlertItems({ includeOverdue, includeEscalated });

    const unreadCount = allItems.filter((i) => !i.isRead).length;
    const combinedCount = allItems.filter((i) => i.reasons.length === 2).length;
    const overdueCount = allItems.filter((i) => i.reasons.includes('overdue')).length;
    const escalatedCount = allItems.filter((i) => i.reasons.includes('escalated')).length;

    let filtered = allItems;
    if (filter === 'unread') {
      filtered = allItems.filter((i) => !i.isRead);
    } else if (filter === 'combined') {
      filtered = allItems.filter((i) => i.reasons.length === 2);
    } else if (filter === 'overdue') {
      filtered = allItems.filter((i) => i.reasons.includes('overdue'));
    } else if (filter === 'escalated') {
      filtered = allItems.filter((i) => i.reasons.includes('escalated'));
    }

    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, pages);
    const start = (safePage - 1) * limit;
    const paginated = filtered.slice(start, start + limit);

    res.json({
      items: paginated,
      unreadCount,
      totalCount: allItems.length,
      combinedCount,
      overdueCount,
      escalatedCount,
      pagination: {
        page: safePage,
        limit,
        total,
        pages,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function markNotificationRead(req: Request, res: Response, next: NextFunction) {
  try {
    const { taskId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(taskId)) {
      res.status(400).json({ error: 'Invalid task ID' });
      return;
    }

    const now = new Date();
    const state = await NotificationState.findOneAndUpdate(
      { taskId: new mongoose.Types.ObjectId(taskId) },
      { $set: { isRead: true, readAt: now } },
      { new: true, upsert: true }
    );

    res.json({ success: true, taskId, isRead: state.isRead, readAt: state.readAt });
  } catch (err) {
    next(err);
  }
}

export async function markAllNotificationsRead(req: Request, res: Response, next: NextFunction) {
  try {
    const rawIds: unknown = req.body?.taskIds;
    let targetIds: mongoose.Types.ObjectId[] = [];

    if (Array.isArray(rawIds) && rawIds.length > 0) {
      targetIds = rawIds
        .filter((id): id is string => typeof id === 'string' && mongoose.Types.ObjectId.isValid(id))
        .map((id) => new mongoose.Types.ObjectId(id));
    } else {
      const items = await computeActiveAlertItems({ includeOverdue: true, includeEscalated: true });
      targetIds = items.map((i) => new mongoose.Types.ObjectId(i._id));
    }

    if (targetIds.length > 0) {
      const now = new Date();
      await NotificationState.bulkWrite(
        targetIds.map((tid) => ({
          updateOne: {
            filter: { taskId: tid },
            update: { $set: { isRead: true, readAt: now } },
            upsert: true,
          },
        }))
      );
    }

    res.json({ success: true, updatedCount: targetIds.length });
  } catch (err) {
    next(err);
  }
}

export async function dismissNotification(req: Request, res: Response, next: NextFunction) {
  try {
    const { taskId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(taskId)) {
      res.status(400).json({ error: 'Invalid task ID' });
      return;
    }

    const signature = typeof req.body?.signature === 'string' ? req.body.signature.trim() : '';
    const now = new Date();

    const state = await NotificationState.findOneAndUpdate(
      { taskId: new mongoose.Types.ObjectId(taskId) },
      {
        $set: {
          isDismissed: true,
          dismissedAt: now,
          dismissedSignature: signature,
          isRead: true,
          readAt: now,
        },
      },
      { new: true, upsert: true }
    );

    res.json({ success: true, taskId, isDismissed: state.isDismissed, dismissedAt: state.dismissedAt });
  } catch (err) {
    next(err);
  }
}

export async function clearAllNotifications(req: Request, res: Response, next: NextFunction) {
  try {
    const activeItems = await computeActiveAlertItems({ includeOverdue: true, includeEscalated: true });
    if (activeItems.length > 0) {
      const now = new Date();
      await NotificationState.bulkWrite(
        activeItems.map((item) => ({
          updateOne: {
            filter: { taskId: new mongoose.Types.ObjectId(item._id) },
            update: {
              $set: {
                isDismissed: true,
                dismissedAt: now,
                dismissedSignature: item.signature,
                isRead: true,
                readAt: now,
              },
            },
            upsert: true,
          },
        }))
      );
    }

    res.json({ success: true, clearedCount: activeItems.length });
  } catch (err) {
    next(err);
  }
}
