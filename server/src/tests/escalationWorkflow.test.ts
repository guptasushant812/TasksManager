import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import EscalationLog from '../models/EscalationLog';
import { triggerTaskEscalation } from '../services/escalationService';

test('triggerTaskEscalation skips completed tasks and tasks below threshold', async (t) => {
  const taskId = new mongoose.Types.ObjectId().toString();

  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({
      enabled: true,
      threshold: 3,
      toRecipients: [{ email: 'mgr@example.com', tag: 'Manager' }],
    }),
  }));

  t.mock.method(Task, 'findById', async () => ({
    _id: new mongoose.Types.ObjectId(taskId),
    taskId: 'TK-0100',
    title: 'Completed task',
    workStatus: 'Completed',
    isDeleted: false,
  }));

  const completedRes = await triggerTaskEscalation({ taskId, triggerType: 'auto' });
  assert.equal(completedRes.triggered, false);
  assert.equal(completedRes.deliveryStatus, 'skipped');
  assert.match(completedRes.reason, /Completed/);
});

test('triggerTaskEscalation prevents duplicate auto-escalations when already escalated', async (t) => {
  const taskObjId = new mongoose.Types.ObjectId();
  const taskId = taskObjId.toString();

  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({
      enabled: true,
      threshold: 2,
      toRecipients: [{ email: 'mgr@example.com', tag: 'Manager' }],
    }),
  }));

  t.mock.method(Task, 'findById', async () => ({
    _id: taskObjId,
    taskId: 'TK-0101',
    title: 'Already escalated task',
    workStatus: 'InProgress',
    escalationStatus: 'escalated',
    isDeleted: false,
  }));

  t.mock.method(FollowUp, 'find', () => ({
    sort: () => ({
      lean: async () => [{ followUpNumber: 1 }, { followUpNumber: 2 }],
    }),
  }));

  t.mock.method(EscalationLog, 'exists', async () => ({ _id: new mongoose.Types.ObjectId() }));

  const dupRes = await triggerTaskEscalation({ taskId, triggerType: 'auto' });
  assert.equal(dupRes.triggered, false);
  assert.equal(dupRes.deliveryStatus, 'skipped');
  assert.match(dupRes.reason, /already been escalated/);
});

test('triggerTaskEscalation records honest not_configured status when SMTP is missing', async (t) => {
  const taskObjId = new mongoose.Types.ObjectId();
  const taskId = taskObjId.toString();
  let savedTask: any = null;
  let createdLog: any = null;

  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({
      enabled: true,
      threshold: 2,
      toRecipients: [{ email: 'mgr@example.com', tag: 'Manager' }],
      ccRecipients: [],
      bccRecipients: [],
    }),
  }));

  const mockTask: any = {
    _id: taskObjId,
    taskId: 'TK-0102',
    title: 'Needs escalation',
    workStatus: 'Pending',
    priority: 'High',
    escalationStatus: 'none',
    escalationCount: 0,
    isDeleted: false,
    async save() {
      savedTask = { ...this };
      return this;
    },
    toObject() {
      return { ...this };
    },
  };

  t.mock.method(Task, 'findById', async () => mockTask);

  t.mock.method(FollowUp, 'find', () => ({
    sort: () => ({
      lean: async () => [
        { followUpNumber: 2, followUpDate: new Date(), method: 'Phone', communicated: 'Called client' },
        { followUpNumber: 1, followUpDate: new Date(), method: 'Email', communicated: 'Sent mail' },
      ],
    }),
  }));

  t.mock.method(EscalationLog, 'exists', async () => null);
  t.mock.method(EscalationLog, 'create', async (doc: any) => {
    createdLog = doc;
    return { ...doc, toObject: () => doc };
  });

  const res = await triggerTaskEscalation({ taskId, triggerType: 'auto' });
  assert.equal(res.triggered, true);
  assert.equal(res.deliveryStatus, 'not_configured');
  assert.equal(createdLog.deliveryStatus, 'not_configured');
  assert.equal(savedTask.escalationStatus, 'failed');
  assert.ok(savedTask.lastEscalationError);
});
