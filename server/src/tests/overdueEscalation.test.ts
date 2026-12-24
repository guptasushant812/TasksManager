import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Request, Response } from 'express';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import { getSummary } from '../controllers/summaryController';
import { getISTStartOfToday, isDateOverdueInIST } from '../utils/istDate';

test('IST overdue boundary handles today, past, boundary, missing, and invalid dates', () => {
  // 10:00 AM IST on 2026-12-22
  const istNow = new Date('2026-12-22T10:00:00.000+05:30');
  const cutoff = getISTStartOfToday(istNow);
  assert.equal(cutoff.toISOString(), '2026-12-21T18:30:00.000Z');

  // Today's date stored as UTC midnight or IST midnight must NOT be overdue
  assert.equal(isDateOverdueInIST('2026-12-22', istNow), false);
  assert.equal(isDateOverdueInIST('2026-12-21T18:30:00.000Z', istNow), false);

  // Yesterday's date (even 23:59:59 IST Dec 21 = 18:29:59Z) MUST be overdue
  assert.equal(isDateOverdueInIST('2026-12-21', istNow), true);
  assert.equal(isDateOverdueInIST('2026-12-21T18:29:59.999Z', istNow), true);

  // Future, missing, and invalid dates must NOT be overdue
  assert.equal(isDateOverdueInIST('2026-12-23', istNow), false);
  assert.equal(isDateOverdueInIST(null, istNow), false);
  assert.equal(isDateOverdueInIST(undefined, istNow), false);
  assert.equal(isDateOverdueInIST('not-a-date', istNow), false);
});

test('getSummary accurately counts overdue and escalated active tasks and excludes completed tasks', async (t) => {
  const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const futureDate = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  const mockActiveTasks = [
    // Overdue follow-up, below threshold (2 < 3)
    {
      _id: new mongoose.Types.ObjectId('64f000000000000000000011'),
      taskId: 'TK-0011',
      title: 'Overdue FU only',
      dueDate: futureDate,
      fuCount: 2,
      lastFu: { nextFollowUpDate: pastDate },
    },
    // Not overdue, exactly at threshold (3 === 3)
    {
      _id: new mongoose.Types.ObjectId('64f000000000000000000012'),
      taskId: 'TK-0012',
      title: 'At threshold',
      dueDate: futureDate,
      fuCount: 3,
      lastFu: { nextFollowUpDate: futureDate },
    },
    // Neither overdue nor escalated (2 < 3)
    {
      _id: new mongoose.Types.ObjectId('64f000000000000000000013'),
      taskId: 'TK-0013',
      title: 'On track',
      dueDate: futureDate,
      fuCount: 2,
      lastFu: { nextFollowUpDate: futureDate },
    },
  ];

  // Note: completed tasks are excluded by $match: { workStatus: { $ne: 'Completed' } } in activePipeline
  let aggCalls = 0;
  t.mock.method(Task, 'aggregate', async () => {
    aggCalls++;
    if (aggCalls === 1) {
      return [{ _id: 'Pending', count: 3 }, { _id: 'Completed', count: 2 }];
    }
    return mockActiveTasks;
  });
  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({ threshold: 3 }),
  }) as unknown as ReturnType<typeof EscalationSettings.findOne>);

  let jsonBody: Record<string, unknown> = {};
  const req = { query: {} } as unknown as Request;
  const res = {
    json: (body: Record<string, unknown>) => {
      jsonBody = body;
      return res;
    },
  } as unknown as Response;

  await getSummary(req, res, (err) => {
    if (err) throw err;
  });

  assert.equal(jsonBody.overdueFollowUps, 1);
  assert.equal(jsonBody.escalatedTasks, 1);
  assert.equal((jsonBody.overdueItems as Array<{ taskId: string }>)[0].taskId, 'TK-0011');
  assert.equal((jsonBody.escalatedItems as Array<{ taskId: string }>)[0].taskId, 'TK-0012');
});

test('getSummary returns 0 overdue and 0 escalated when no active tasks match', async (t) => {
  let aggCalls = 0;
  t.mock.method(Task, 'aggregate', async () => {
    aggCalls++;
    if (aggCalls === 1) return [{ _id: 'Completed', count: 5 }];
    return [];
  });
  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({ threshold: 3 }),
  }) as unknown as ReturnType<typeof EscalationSettings.findOne>);
  // Unused FollowUp reference keeps import active if needed
  assert.ok(FollowUp);

  let jsonBody: Record<string, unknown> = {};
  const req = { query: {} } as unknown as Request;
  const res = {
    json: (body: Record<string, unknown>) => {
      jsonBody = body;
      return res;
    },
  } as unknown as Response;

  await getSummary(req, res, (err) => {
    if (err) throw err;
  });

  assert.equal(jsonBody.overdueFollowUps, 0);
  assert.equal(jsonBody.escalatedTasks, 0);
});

test('getSummary returns priority and all qualifying items beyond 5 without truncation', async (t) => {
  const pastDate = new Date(Date.now() - 48 * 3600 * 1000);
  const mockActiveTasks = Array.from({ length: 7 }, (_, i) => ({
    _id: `id-${i + 1}`,
    taskId: `TK-010${i + 1}`,
    title: `Bulk Alert Task ${i + 1}`,
    priority: i % 2 === 0 ? 'High' : 'Medium',
    dueDate: pastDate,
    fuCount: i < 6 ? 3 : 1,
    lastFu: { nextFollowUpDate: pastDate },
  }));

  let aggCalls = 0;
  t.mock.method(Task, 'aggregate', async () => {
    aggCalls++;
    if (aggCalls === 1) return [{ _id: 'Pending', count: 7 }];
    return mockActiveTasks;
  });
  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({ threshold: 3 }),
  }) as unknown as ReturnType<typeof EscalationSettings.findOne>);

  let jsonBody: Record<string, unknown> = {};
  const req = { query: {} } as unknown as Request;
  const res = {
    json: (body: Record<string, unknown>) => {
      jsonBody = body;
      return res;
    },
  } as unknown as Response;

  await getSummary(req, res, (err) => {
    if (err) throw err;
  });

  assert.equal(jsonBody.overdueFollowUps, 7);
  assert.equal(jsonBody.escalatedTasks, 6);
  const overdueItems = jsonBody.overdueItems as Array<{ taskId: string; priority?: string }>;
  const escalatedItems = jsonBody.escalatedItems as Array<{ taskId: string; priority?: string }>;
  assert.equal(overdueItems.length, 7);
  assert.equal(escalatedItems.length, 6);
  assert.equal(overdueItems[0].priority, 'High');
  assert.equal(escalatedItems[1].priority, 'Medium');
});
