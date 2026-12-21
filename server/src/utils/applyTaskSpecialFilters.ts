import mongoose from 'mongoose';
import { ParsedQs } from 'qs';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import { getISTStartOfToday } from './istDate';

/**
 * Applies follow-up, overdue, and escalation constraints to a task query filter.
 * Shared by task listing and export endpoints so both datasets match.
 */
export async function applyTaskSpecialFilters(
  filter: Record<string, unknown>,
  query: ParsedQs
): Promise<void> {
  const idConstraints: mongoose.Types.ObjectId[][] = [];

  if (query.hasFollowUps === 'true') {
    const distinctTaskIds = await FollowUp.distinct('taskId', { isDeleted: false });
    idConstraints.push(distinctTaskIds as mongoose.Types.ObjectId[]);
  }

  if (query.overdueOnly === 'true') {
    const overdueCutoff = getISTStartOfToday();
    delete filter.date;
    const overdueAgg = await FollowUp.aggregate([
      { $match: { isDeleted: false } },
      { $sort: { followUpNumber: -1, createdAt: -1, followUpDate: -1 } },
      {
        $group: {
          _id: '$taskId',
          nextFollowUpDate: { $first: '$nextFollowUpDate' },
        },
      },
      {
        $match: {
          nextFollowUpDate: { $ne: null, $lt: overdueCutoff },
        },
      },
    ]);
    const fuOverdueTaskIds = overdueAgg.map((o) => o._id);
    const taskDueDateOverdue = await Task.distinct('_id', {
      isDeleted: { $ne: true },
      workStatus: { $ne: 'Completed' },
      dueDate: { $ne: null, $lt: overdueCutoff },
    });
    const overdueTaskIds = Array.from(
      new Set([...fuOverdueTaskIds.map(String), ...taskDueDateOverdue.map(String)])
    ).map((id) => new mongoose.Types.ObjectId(id));

    filter.workStatus = { $ne: 'Completed' };
    idConstraints.push(overdueTaskIds);
  }

  if (query.escalatedOnly === 'true') {
    delete filter.date;
    const settings = await EscalationSettings.findOne().lean() as { threshold?: number } | null;
    const threshold = settings?.threshold || 3;

    const countAgg = await FollowUp.aggregate([
      { $match: { isDeleted: false } },
      { $group: { _id: '$taskId', count: { $sum: 1 } } },
      { $match: { count: { $gte: threshold } } },
    ]);
    const escalatedTaskIds = countAgg.map((c) => c._id);

    filter.workStatus = { $ne: 'Completed' };
    idConstraints.push(escalatedTaskIds);
  }

  if (idConstraints.length === 1) {
    filter._id = { $in: idConstraints[0] };
  } else if (idConstraints.length > 1) {
    const andList = (filter.$and as Record<string, unknown>[]) || [];
    for (const ids of idConstraints) {
      andList.push({ _id: { $in: ids } });
    }
    filter.$and = andList;
  }
}
