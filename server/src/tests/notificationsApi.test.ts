import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Request, Response } from 'express';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import NotificationState from '../models/NotificationState';
import {
  listNotifications,
  markNotificationRead,
  dismissNotification,
} from '../controllers/notificationController';

function mockRes() {
  const res: any = {
    statusCode: 200,
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: unknown) {
      this.body = data;
      return this;
    },
  };
  return res as Response & { statusCode: number; body: any };
}

test('listNotifications computes unread/read items, excludes dismissed matching signature, and paginates', async (t) => {
  const t1 = new mongoose.Types.ObjectId();
  const t2 = new mongoose.Types.ObjectId();
  const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);

  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({ enabled: true, threshold: 3 }),
  }));

  t.mock.method(Task, 'find', () => ({
    sort: () => ({
      lean: async () => [
        { _id: t1, taskId: 'TK-0001', title: 'Overdue Task', priority: 'High', workStatus: 'InProgress', dueDate: pastDate },
        { _id: t2, taskId: 'TK-0002', title: 'Dismissed Task', priority: 'Low', workStatus: 'Pending', dueDate: pastDate },
      ],
    }),
  }));

  t.mock.method(FollowUp, 'aggregate', async () => []);

  t.mock.method(NotificationState, 'find', () => ({
    lean: async () => [
      { taskId: t2, isRead: true, isDismissed: true, dismissedSignature: 'overdue' },
    ],
  }));

  const req = { query: { page: '1', limit: '5' } } as unknown as Request;
  const res = mockRes();
  await listNotifications(req, res, (err) => {
    throw err;
  });

  assert.equal(res.body.totalCount, 1);
  assert.equal(res.body.unreadCount, 1);
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].taskId, 'TK-0001');
  assert.equal(res.body.items[0].isRead, false);
});

test('markNotificationRead and dismissNotification persist state via NotificationState', async (t) => {
  const tId = new mongoose.Types.ObjectId().toString();
  let lastUpdate: any = null;

  t.mock.method(NotificationState, 'findOneAndUpdate', async (_filter: any, update: any) => {
    lastUpdate = update.$set;
    return { ...update.$set };
  });

  const readReq = { params: { taskId: tId } } as unknown as Request;
  const readRes = mockRes();
  await markNotificationRead(readReq, readRes, (err) => {
    throw err;
  });
  assert.equal(readRes.body.success, true);
  assert.equal(lastUpdate.isRead, true);

  const dismissReq = { params: { taskId: tId }, body: { signature: 'overdue' } } as unknown as Request;
  const dismissRes = mockRes();
  await dismissNotification(dismissReq, dismissRes, (err) => {
    throw err;
  });
  assert.equal(dismissRes.body.success, true);
  assert.equal(lastUpdate.isDismissed, true);
  assert.equal(lastUpdate.dismissedSignature, 'overdue');
});
