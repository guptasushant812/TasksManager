import { ParsedQs } from 'qs';

export interface TaskQuery {
  filter: Record<string, unknown>;
  sort: Record<string, 1 | -1>;
  page: number;
  limit: number;
  skip: number;
}

function toDate(val: unknown): Date | null {
  if (!val || typeof val !== 'string') return null;
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

export function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const ALLOWED_STATUSES = ['InProgress', 'Pending', 'Completed'];
const ALLOWED_PRIORITIES = ['High', 'Medium', 'Low'];

export function buildQuery(query: ParsedQs): TaskQuery {
  const filter: Record<string, unknown> = {};

  // Only return active tasks unless explicitly requested
  if (query.showDeleted !== 'true') {
    filter.isDeleted = { $ne: true };
  }

  // Text search across task fields
  if (query.search && typeof query.search === 'string' && query.search.trim()) {
    const rawSearch = query.search.trim();
    const words = rawSearch.split(/\s+/).filter(Boolean);

    if (words.length > 0) {
      const hasFollowUps = query.hasFollowUps === 'true';

      const wordFilters = words.map((word) => {
        const escapedWord = escapeRegex(word);
        const wordRegex = new RegExp(escapedWord, 'i');

        const tkMatch = word.match(/^tk\s*[-]?\s*(\d+)$/i);
        const taskIdRegex = tkMatch
          ? new RegExp(`^TK-${escapeRegex(tkMatch[1])}`, 'i')
          : wordRegex;

        const orClauses: Record<string, unknown>[] = [
          { taskId: taskIdRegex },
          { title: wordRegex },
          { description: wordRegex },
          { givenBy: wordRegex },
          { reason: wordRegex },
          { remarks: wordRegex },
          { inProgressReason: wordRegex },
          { pendingReason: wordRegex },
          { completedRemarks: wordRegex },
        ];

        // contactPerson is only searched when querying in follow-ups context where it is displayed
        if (hasFollowUps) {
          orClauses.push({ contactPerson: wordRegex });
        }

        return { $or: orClauses };
      });

      if (wordFilters.length === 1) {
        filter.$or = wordFilters[0].$or;
      } else {
        filter.$and = wordFilters;
      }
    }
  }

  if (query.status && typeof query.status === 'string' && ALLOWED_STATUSES.includes(query.status)) {
    filter.workStatus = query.status;
  }

  if (query.priority && typeof query.priority === 'string' && ALLOWED_PRIORITIES.includes(query.priority)) {
    filter.priority = query.priority;
  }

  // Escape regex to prevent injection
  if (query.givenBy && typeof query.givenBy === 'string' && query.givenBy.trim()) {
    filter.givenBy = { $regex: escapeRegex(query.givenBy.trim()), $options: 'i' };
  }

  const dateFrom = toDate(query.dateFrom);
  const dateTo = toDate(query.dateTo);
  if (dateFrom || dateTo) {
    const dateFilter: Record<string, Date> = {};
    if (dateFrom) dateFilter.$gte = dateFrom;
    if (dateTo) {
      const endOfDay = new Date(dateTo);
      endOfDay.setUTCHours(23, 59, 59, 999);
      dateFilter.$lte = endOfDay;
    }
    filter.date = dateFilter;
  }

  if (query.year && typeof query.year === 'string' && !dateFrom && !dateTo) {
    const yr = parseInt(query.year, 10);
    if (!isNaN(yr)) {
      filter.date = {
        $gte: new Date(Date.UTC(yr, 0, 1)),
        $lte: new Date(Date.UTC(yr, 11, 31, 23, 59, 59, 999)),
      };
    }
  }

  // Month filter (supports both specific year and "All Years")
  if (query.month && typeof query.month === 'string' && !dateFrom && !dateTo) {
    const mo = parseInt(query.month, 10); // 1-based
    if (!isNaN(mo) && mo >= 1 && mo <= 12) {
      if (query.year && typeof query.year === 'string') {
        const yr = parseInt(query.year, 10);
        if (!isNaN(yr)) {
          const start = new Date(Date.UTC(yr, mo - 1, 1));
          const end = new Date(Date.UTC(yr, mo, 0, 23, 59, 59, 999));
          filter.date = { $gte: start, $lte: end };
        }
      } else {
        filter.$expr = { $eq: [{ $month: '$date' }, mo] };
      }
    }
  }

  // Week filter: Monday to Saturday (6 days)
  if (query.weekStart && typeof query.weekStart === 'string' && !dateFrom && !dateTo) {
    const weekStartDate = toDate(query.weekStart);
    if (weekStartDate) {
      const weekEnd = new Date(weekStartDate);
      weekEnd.setUTCDate(weekEnd.getUTCDate() + 5);
      weekEnd.setUTCHours(23, 59, 59, 999);
      filter.date = { $gte: weekStartDate, $lte: weekEnd };
    }
  }

  if (query.day && typeof query.day === 'string' && !dateFrom && !dateTo) {
    const dayDate = toDate(query.day);
    if (dayDate) {
      const dayEnd = new Date(dayDate);
      dayEnd.setUTCHours(23, 59, 59, 999);
      filter.date = { $gte: dayDate, $lte: dayEnd };
    }
  }

  const sortableFields = ['taskId', 'date', 'dueDate', 'title', 'priority', 'workStatus', 'createdAt'];
  const sortField = typeof query.sort === 'string' && sortableFields.includes(query.sort)
    ? query.sort
    : 'taskId';
  const sortOrder: 1 | -1 = query.order === 'asc' ? 1 : -1;
  const sort: Record<string, 1 | -1> = { [sortField]: sortOrder };
  if (sortField !== 'taskId') {
    sort.taskId = -1;
  }

  const page = Math.max(1, parseInt((query.page as string) || '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt((query.limit as string) || '50', 10)));
  const skip = (page - 1) * limit;

  return { filter, sort, page, limit, skip };
}
