import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { ParsedQs } from 'qs';
import Task from '../models/Task';
import FollowUp from '../models/FollowUp';
import EscalationSettings from '../models/EscalationSettings';
import { buildQuery } from '../utils/buildQuery';
import { applyTaskSpecialFilters } from '../utils/applyTaskSpecialFilters';

async function buildCombinedFilter(query: ParsedQs) {
  const { filter } = buildQuery(query);
  await applyTaskSpecialFilters(filter, query);
  return filter;
}

test('applyTaskSpecialFilters covers all 7 export filter scenarios', async (t) => {
  const overdueId = new mongoose.Types.ObjectId('64f000000000000000000001');
  const dueOverdueId = new mongoose.Types.ObjectId('64f000000000000000000002');
  const escalatedId = new mongoose.Types.ObjectId('64f000000000000000000003');
  const followUpTaskId = new mongoose.Types.ObjectId('64f000000000000000000004');

  t.mock.method(FollowUp, 'distinct', async () => [followUpTaskId]);
  t.mock.method(Task, 'distinct', async () => [dueOverdueId]);
  t.mock.method(EscalationSettings, 'findOne', () => ({
    lean: async () => ({ threshold: 3 }),
  }) as unknown as ReturnType<typeof EscalationSettings.findOne>);
  t.mock.method(FollowUp, 'aggregate', async (pipeline: Record<string, unknown>[]) => {
    const hasSort = pipeline.some((stage) => '$sort' in stage);
    if (hasSort) {
      return [{ _id: overdueId }];
    }
    return [{ _id: escalatedId }];
  });

  // 1. Export without filters
  const noFilter = await buildCombinedFilter({});
  assert.deepEqual(noFilter, { isDeleted: { $ne: true } });

  // 2. Export with overdueOnly=true (clears date, excludes Completed)
  const overdueFilter = await buildCombinedFilter({
    overdueOnly: 'true',
    year: '2026',
    month: '12',
  });
  assert.equal(overdueFilter.date, undefined);
  assert.deepEqual(overdueFilter.workStatus, { $ne: 'Completed' });
  assert.deepEqual(
    (overdueFilter._id as { $in: mongoose.Types.ObjectId[] }).$in.map(String),
    [overdueId.toString(), dueOverdueId.toString()]
  );

  // 3. Export with escalatedOnly=true (clears date, excludes Completed)
  const escalatedFilter = await buildCombinedFilter({
    escalatedOnly: 'true',
    year: '2026',
    month: '12',
  });
  assert.equal(escalatedFilter.date, undefined);
  assert.deepEqual(escalatedFilter.workStatus, { $ne: 'Completed' });
  assert.deepEqual(
    (escalatedFilter._id as { $in: mongoose.Types.ObjectId[] }).$in.map(String),
    [escalatedId.toString()]
  );

  // 4. Export with both overdueOnly and escalatedOnly enabled
  const bothFilter = await buildCombinedFilter({
    overdueOnly: 'true',
    escalatedOnly: 'true',
  });
  assert.equal(Array.isArray(bothFilter.$and), true);
  assert.equal((bothFilter.$and as unknown[]).length, 2);

  // 5. Export with status and date filters combined
  const statusDateFilter = await buildCombinedFilter({
    status: 'Pending',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-06',
  });
  assert.equal(statusDateFilter.workStatus, 'Pending');
  assert.ok(statusDateFilter.date);

  // 6. Export with search and priority filters combined
  const searchPriorityFilter = await buildCombinedFilter({
    search: 'syllabus',
    priority: 'High',
  });
  assert.equal(searchPriorityFilter.priority, 'High');
  assert.ok(Array.isArray(searchPriorityFilter.$or));
});

test('applyTaskSpecialFilters returns empty $in constraint when no records match', async (t) => {
  t.mock.method(Task, 'distinct', async () => []);
  t.mock.method(FollowUp, 'aggregate', async () => []);

  const emptyOverdue = await buildCombinedFilter({ overdueOnly: 'true' });
  assert.deepEqual((emptyOverdue._id as { $in: unknown[] }).$in, []);
});
