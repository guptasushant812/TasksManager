import { Request, Response, NextFunction } from 'express';
import { PipelineStage } from 'mongoose';
import Task from '../models/Task';
import EscalationSettings from '../models/EscalationSettings';
import { buildQuery } from '../utils/buildQuery';
import { isDateOverdueInIST } from '../utils/istDate';

export async function getSummary(req: Request, res: Response, next: NextFunction) {
  try {
    const { filter } = buildQuery(req.query);

    const activePipeline: PipelineStage[] = [
      { $match: { isDeleted: { $ne: true }, workStatus: { $ne: 'Completed' } } },
      {
        $lookup: {
          from: 'followups',
          localField: '_id',
          foreignField: 'taskId',
          pipeline: [
            { $match: { isDeleted: false } },
            { $sort: { followUpNumber: -1, createdAt: -1, followUpDate: -1 } },
            { $project: { _id: 0, nextFollowUpDate: 1 } },
          ],
          as: 'followUps'
        }
      },
      {
        $project: {
          taskId: 1,
          title: 1,
          priority: 1,
          dueDate: 1,
          fuCount: { $size: '$followUps' },
          lastFu: { $arrayElemAt: ['$followUps', 0] },
        }
      }
    ];

    const [statusCounts, activeTasksData, settings] = await Promise.all([
      Task.aggregate([
        { $match: filter },
        { $group: { _id: '$workStatus', count: { $sum: 1 } } }
      ]),
      Task.aggregate(activePipeline),
      EscalationSettings.findOne().lean(),
    ]);

    const counts: Record<string, number> = {};
    let total = 0;
    for (const s of statusCounts) {
      if (s._id) counts[s._id] = s.count;
      total += s.count;
    }

    const now = new Date();

    const threshold = settings?.threshold ?? 3;

    let overdueFollowUps = 0;
    let escalatedTasks = 0;
    const overdueItems: Array<{
      _id: string;
      taskId: string;
      title: string;
      priority?: string;
      dueDate: string | null;
      nextFollowUpDate: string | null;
    }> = [];
    const escalatedItems: Array<{
      _id: string;
      taskId: string;
      title: string;
      priority?: string;
      followUpCount: number;
    }> = [];

    for (const task of activeTasksData) {
      const nextFuDate = task.lastFu?.nextFollowUpDate ? new Date(task.lastFu.nextFollowUpDate) : null;
      const isFuOverdue = isDateOverdueInIST(nextFuDate, now);
      const isDueOverdue = isDateOverdueInIST(task.dueDate, now);

      if (isFuOverdue || isDueOverdue) {
        overdueFollowUps++;
        overdueItems.push({
          _id: String(task._id),
          taskId: task.taskId,
          title: task.title,
          priority: task.priority,
          dueDate: task.dueDate && !isNaN(new Date(task.dueDate).getTime()) ? new Date(task.dueDate).toISOString() : null,
          nextFollowUpDate: nextFuDate && !isNaN(nextFuDate.getTime()) ? nextFuDate.toISOString() : null,
        });
      }
      if (task.fuCount >= threshold) {
        escalatedTasks++;
        escalatedItems.push({
          _id: String(task._id),
          taskId: task.taskId,
          title: task.title,
          priority: task.priority,
          followUpCount: task.fuCount,
        });
      }
    }

    res.json({
      inProgress: counts.InProgress || 0,
      pending: counts.Pending || 0,
      completed: counts.Completed || 0,
      total,
      overdueFollowUps,
      escalatedTasks,
      overdueItems,
      escalatedItems,
    });
  } catch (err) {
    next(err);
  }
}
