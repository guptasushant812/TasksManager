import mongoose from 'mongoose';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import EscalationLog, { EscalationDeliveryStatus, EscalationTriggerType } from '../models/EscalationLog';
import { sendEscalationEmail } from './emailService';

export interface TriggerEscalationResult {
  triggered: boolean;
  deliveryStatus: EscalationDeliveryStatus;
  reason: string;
  error?: string | null;
  log?: any;
  task?: any;
}

export async function triggerTaskEscalation(params: {
  taskId: string;
  triggerType: EscalationTriggerType;
  appBaseUrl?: string;
}): Promise<TriggerEscalationResult> {
  const { taskId, triggerType, appBaseUrl } = params;

  if (!mongoose.Types.ObjectId.isValid(taskId)) {
    return {
      triggered: false,
      deliveryStatus: 'skipped',
      reason: 'Invalid task ID',
      error: 'Invalid task ID',
    };
  }

  const [task, settings] = await Promise.all([
    Task.findById(taskId),
    EscalationSettings.findOne().lean(),
  ]);

  if (!task || task.isDeleted) {
    return {
      triggered: false,
      deliveryStatus: 'skipped',
      reason: 'Task not found',
      error: 'Task not found',
    };
  }

  if (!settings || !settings.enabled) {
    return {
      triggered: false,
      deliveryStatus: 'skipped',
      reason: 'Escalation is not enabled in settings',
      error: 'Escalation is not enabled in settings',
    };
  }

  if (task.workStatus === 'Completed') {
    return {
      triggered: false,
      deliveryStatus: 'skipped',
      reason: 'Completed tasks cannot be escalated',
      error: 'Completed tasks cannot be escalated',
    };
  }

  const allFollowUps = await FollowUp.find({ taskId: task._id, isDeleted: false })
    .sort({ followUpNumber: -1, createdAt: -1, followUpDate: -1 })
    .lean();

  const activeCount = allFollowUps.length;
  const threshold = settings.threshold || 3;

  if (triggerType === 'auto') {
    if (activeCount < threshold) {
      return {
        triggered: false,
        deliveryStatus: 'skipped',
        reason: `Follow-up count (${activeCount}) is below threshold (${threshold})`,
      };
    }

    const alreadySent = await EscalationLog.exists({
      taskId: task._id,
      deliveryStatus: 'sent',
    });

    if (alreadySent || task.escalationStatus === 'escalated') {
      return {
        triggered: false,
        deliveryStatus: 'skipped',
        reason: 'Task has already been escalated',
      };
    }
  }

  const reason =
    triggerType === 'auto'
      ? `Automatic escalation: follow-up count (${activeCount}) reached threshold (${threshold}).`
      : triggerType === 'retry'
      ? `Retry escalation at ${activeCount} active follow-up${activeCount === 1 ? '' : 's'} (threshold: ${threshold}).`
      : `Manual escalation triggered at ${activeCount} active follow-up${activeCount === 1 ? '' : 's'} (threshold: ${threshold}).`;

  const emailResult = await sendEscalationEmail(task, activeCount, settings, allFollowUps, {
    reason,
    appBaseUrl,
  });

  const log = await EscalationLog.create({
    taskId: task._id,
    taskCode: task.taskId,
    triggerType,
    reason,
    followUpCount: activeCount,
    threshold,
    recipients: emailResult.recipients,
    deliveryStatus: emailResult.status,
    messageId: emailResult.messageId || null,
    error: emailResult.error || null,
  });

  const now = new Date();
  if (emailResult.status === 'sent') {
    task.escalationStatus = 'escalated';
    task.escalatedAt = now;
    task.lastEscalationReason = reason;
    task.lastEscalationError = '';
    task.escalationCount = (task.escalationCount || 0) + 1;
  } else {
    task.escalationStatus = 'failed';
    task.lastEscalationReason = reason;
    task.lastEscalationError = emailResult.error || 'Email delivery failed';
  }
  await task.save();

  return {
    triggered: true,
    deliveryStatus: emailResult.status,
    reason,
    error: emailResult.error || null,
    log: log.toObject ? log.toObject() : log,
    task: task.toObject ? task.toObject() : task,
  };
}
