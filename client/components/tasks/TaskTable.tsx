'use client';
import { useState, useEffect, useCallback, useRef, useMemo, Fragment } from 'react';
import dynamic from 'next/dynamic';
import { Task, TaskFilters, Pagination } from '@/types/task';
import { useTasks } from '@/hooks/useTasks';
import { useTaskContext } from '@/context/TaskContext';
import { buildQueryString } from '@/lib/api';
import { isSessionActive, subscribeToSessionEvents } from '@/lib/sessionManager';
import TaskRow from './TaskRow';
import SearchBar from './SearchBar';
import FilterSortPanel from './FilterSortPanel';
import ExportMenu from './ExportMenu';
import { formatDate, getDayName, getWeeksInMonth, SHORT_MONTHS, toIsoDate } from '@/lib/dates';

const EditTaskModal = dynamic(() => import('./EditTaskModal'), { ssr: false });
const FollowUpPanel = dynamic(() => import('../follow-ups/FollowUpPanel'), { ssr: false });
const FollowUpQuickAdd = dynamic(() => import('../follow-ups/FollowUpQuickAdd'), { ssr: false });
import {
  getSavedTaskPanel,
  saveTaskPanel,
  clearTaskPanel,
} from '@/lib/appResumeState';
import Link from 'next/link';
import { showSuccessToast, showInfoToast } from '@/lib/toast';
import { Filter, CheckSquare, Trash2, ChevronLeft, ChevronRight, ArrowRight, X, AlertTriangle } from 'lucide-react';
import TaskErrorState from '../ui/TaskErrorState';

interface TaskTableProps {
  filters: TaskFilters;
  onFiltersChange: (f: Partial<TaskFilters>) => void;
  refreshKey: number;
  mode?: 'tasks' | 'follow-ups';
  isDashboard?: boolean;
  onTotalCountChange?: (total: number | undefined, loading: boolean) => void;
  openTaskId?: string | null;
  onOpenTaskHandled?: () => void;
}

const SORT_COLUMNS: { key: string; label: string }[] = [
  { key: 'taskId', label: '#' },
  { key: 'date', label: 'Date' },
  { key: 'title', label: 'Task' },
  { key: 'description', label: 'Description' },
  { key: 'givenBy', label: 'Given By' },
  { key: 'priority', label: 'Priority' },
  { key: 'workStatus', label: 'Status' },
  { key: 'reason', label: 'Reason / Remarks' },
  { key: 'actions', label: 'Actions' },
];

const SORT_LABELS: Record<string, string> = {
  taskId: 'Task ID',
  date: 'Task Date',
  dueDate: 'Due Date',
  title: 'Title',
  priority: 'Priority',
  workStatus: 'Status',
  createdAt: 'Created At',
};

interface EmptyStateAction {
  label: string;
  onClick: () => void;
  variant: 'primary' | 'ghost';
}

interface EmptyStateConfig {
  title: string;
  description: string;
  actions: EmptyStateAction[];
}

function getEmptyStateConfig({
  filters,
  onFiltersChange,
  onAddNewTask,
  onClearSearch,
}: {
  filters: TaskFilters;
  onFiltersChange: (f: Partial<TaskFilters>) => void;
  onAddNewTask: () => void;
  onClearSearch: () => void;
}): EmptyStateConfig {
  const now = new Date();
  const currentYearStr = now.getFullYear().toString();
  const currentMonthStr = (now.getMonth() + 1).toString();
  const todayIso = toIsoDate(now);

  const isToday = Boolean(filters.day && (filters.day === todayIso || filters.day.startsWith(todayIso)));
  const hasSpecificDay = Boolean(filters.day);
  const hasWeek = Boolean(filters.weekIndex && filters.month) && !hasSpecificDay;
  const hasMonth = Boolean(filters.month) && !hasSpecificDay && !hasWeek;
  const monthName = filters.month ? (SHORT_MONTHS[parseInt(filters.month, 10) - 1] || 'this month') : '';
  const yearText = filters.year || currentYearStr;
  const isYearOnly = Boolean(filters.year) && !filters.month && !hasSpecificDay;

  const status = filters.status;
  const statusLabel =
    status === 'InProgress' ? 'In Progress' :
    status === 'Pending' ? 'Pending' :
    status === 'Completed' ? 'Completed' : '';

  const hasSearch = Boolean(filters.search?.trim());
  const hasPriority = Boolean(filters.priority);
  const hasFollowUps = filters.hasFollowUps === 'true';
  const isOverdueFilter = filters.overdueOnly === 'true';
  const isEscalatedFilter = filters.escalatedOnly === 'true';

  if (hasSearch) {
    return {
      title: `No tasks matching "${filters.search}"`,
      description: 'No tasks match your search query in this view. Try adjusting your keyword or clearing the search filter.',
      actions: [
        {
          label: 'Clear Search',
          variant: 'primary',
          onClick: onClearSearch,
        },
      ],
    };
  }

  if (isOverdueFilter) {
    return {
      title: 'No overdue follow-ups across active tasks',
      description: 'All active tasks and scheduled follow-ups are currently within schedule.',
      actions: [
        {
          label: 'Clear Overdue Filter',
          variant: 'primary',
          onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
        },
      ],
    };
  }

  if (isEscalatedFilter) {
    return {
      title: 'No escalated tasks across active tasks',
      description: 'All active tasks are currently within the follow-up escalation threshold.',
      actions: [
        {
          label: 'Clear Escalated Filter',
          variant: 'primary',
          onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
        },
      ],
    };
  }

  // 1. Today Filter Scope
  if (isToday) {
    if (isOverdueFilter) {
      return {
        title: 'No overdue follow-ups for today',
        description: 'All follow-up actions scheduled for today are on track with no overdue items.',
        actions: [
          {
            label: "View All Today's Tasks",
            variant: 'primary',
            onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
          },
          {
            label: 'View This Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ day: '', page: 1 }),
          },
        ],
      };
    }

    if (isEscalatedFilter) {
      return {
        title: 'No escalated tasks for today',
        description: 'All tasks scheduled for today are within communication thresholds.',
        actions: [
          {
            label: "View All Today's Tasks",
            variant: 'primary',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
          },
          {
            label: 'View This Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ day: '', page: 1 }),
          },
        ],
      };
    }

    if (status) {
      return {
        title: `No ${statusLabel.toLowerCase()} tasks for today`,
        description: `There are currently no tasks marked as "${statusLabel}" scheduled for today.`,
        actions: [
          {
            label: "View All Today's Tasks",
            variant: 'primary',
            onClick: () => onFiltersChange({ status: '', page: 1 }),
          },
          {
            label: 'View This Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ day: '', page: 1 }),
          },
        ],
      };
    }

    if (hasPriority) {
      return {
        title: `No ${filters.priority} priority tasks today`,
        description: `No tasks marked with ${filters.priority} priority are scheduled for today.`,
        actions: [
          {
            label: 'Clear Priority',
            variant: 'primary',
            onClick: () => onFiltersChange({ priority: '', page: 1 }),
          },
          {
            label: "View All Today's Tasks",
            variant: 'ghost',
            onClick: () => onFiltersChange({ priority: '', status: '', page: 1 }),
          },
        ],
      };
    }

    return {
      title: 'No tasks scheduled for today',
      description: 'You have no tasks created or scheduled for today.',
      actions: [
        {
          label: '+ Create Task for Today',
          variant: 'primary',
          onClick: onAddNewTask,
        },
        {
          label: 'View This Month',
          variant: 'ghost',
          onClick: () => onFiltersChange({ day: '', page: 1 }),
        },
        {
          label: 'View All Time',
          variant: 'ghost',
          onClick: () => onFiltersChange({ day: '', month: '', year: '', page: 1 }),
        },
      ],
    };
  }

  // Specific Day (not today)
  if (hasSpecificDay) {
    const formattedDay = formatDate(filters.day!);
    if (isOverdueFilter) {
      return {
        title: `No overdue follow-ups on ${formattedDay}`,
        description: `No overdue follow-ups were found for tasks on ${formattedDay}.`,
        actions: [
          {
            label: `View All on ${formattedDay}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ day: '', page: 1 }),
          },
        ],
      };
    }

    if (isEscalatedFilter) {
      return {
        title: `No escalated tasks on ${formattedDay}`,
        description: `No tasks on ${formattedDay} exceeded the escalation threshold.`,
        actions: [
          {
            label: `View All on ${formattedDay}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ day: '', page: 1 }),
          },
        ],
      };
    }

    if (status) {
      return {
        title: `No ${statusLabel.toLowerCase()} tasks on ${formattedDay}`,
        description: `No tasks with "${statusLabel}" status were found on ${formattedDay}.`,
        actions: [
          {
            label: `View All on ${formattedDay}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ status: '', page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ day: '', page: 1 }),
          },
        ],
      };
    }
    return {
      title: `No tasks found for ${formattedDay}`,
      description: 'There are no tasks recorded on this specific date.',
      actions: [
        {
          label: 'View Full Month',
          variant: 'primary',
          onClick: () => onFiltersChange({ day: '', page: 1 }),
        },
        {
          label: 'View All Time',
          variant: 'ghost',
          onClick: () => onFiltersChange({ day: '', month: '', year: '', page: 1 }),
        },
      ],
    };
  }

  // Week Scope
  if (hasWeek) {
    if (isOverdueFilter) {
      return {
        title: `No overdue follow-ups in Week ${filters.weekIndex}`,
        description: `All follow-up tasks in Week ${filters.weekIndex} are within schedule.`,
        actions: [
          {
            label: `View All in Week ${filters.weekIndex}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ weekIndex: undefined, dateFrom: '', dateTo: '', page: 1 }),
          },
        ],
      };
    }

    if (isEscalatedFilter) {
      return {
        title: `No escalated tasks in Week ${filters.weekIndex}`,
        description: `No tasks exceeded the escalation threshold in Week ${filters.weekIndex}.`,
        actions: [
          {
            label: `View All in Week ${filters.weekIndex}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ weekIndex: undefined, dateFrom: '', dateTo: '', page: 1 }),
          },
        ],
      };
    }

    if (status) {
      return {
        title: `No ${statusLabel.toLowerCase()} tasks in Week ${filters.weekIndex}`,
        description: `There are no tasks with "${statusLabel}" status recorded in Week ${filters.weekIndex} (${monthName} ${yearText}).`,
        actions: [
          {
            label: `View All in Week ${filters.weekIndex}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ status: '', page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ weekIndex: undefined, dateFrom: '', dateTo: '', page: 1 }),
          },
        ],
      };
    }

    if (hasPriority) {
      return {
        title: `No ${filters.priority} priority tasks in Week ${filters.weekIndex}`,
        description: `No tasks matching ${filters.priority} priority exist in Week ${filters.weekIndex} (${monthName} ${yearText}).`,
        actions: [
          {
            label: 'Clear Priority',
            variant: 'primary',
            onClick: () => onFiltersChange({ priority: '', page: 1 }),
          },
          {
            label: 'View Full Month',
            variant: 'ghost',
            onClick: () => onFiltersChange({ weekIndex: undefined, dateFrom: '', dateTo: '', page: 1 }),
          },
        ],
      };
    }

    return {
      title: `No tasks found for Week ${filters.weekIndex}`,
      description: `There are no tasks recorded in Week ${filters.weekIndex} (${monthName} ${yearText}).`,
      actions: [
        {
          label: 'View Full Month',
          variant: 'primary',
          onClick: () => onFiltersChange({ weekIndex: undefined, dateFrom: '', dateTo: '', page: 1 }),
        },
        {
          label: `View All Months (${yearText})`,
          variant: 'ghost',
          onClick: () => onFiltersChange({ month: '', weekIndex: undefined, day: '', dateFrom: '', dateTo: '', page: 1 }),
        },
      ],
    };
  }

  // 2. Specific Month Scope
  if (hasMonth) {
    const currentMo = parseInt(filters.month || '1', 10);
    const prevMonth = currentMo === 1 ? '12' : String(currentMo - 1);

    if (isOverdueFilter) {
      return {
        title: `No overdue follow-ups in ${monthName} ${yearText}`,
        description: `All follow-up communication in ${monthName} ${yearText} is within schedule with no overdue items.`,
        actions: [
          {
            label: `View All Tasks for ${monthName}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
          },
          {
            label: `View All Months (${yearText})`,
            variant: 'ghost',
            onClick: () => onFiltersChange({ overdueOnly: undefined, month: '', weekIndex: undefined, day: '', page: 1 }),
          },
        ],
      };
    }

    if (isEscalatedFilter) {
      return {
        title: `No escalated tasks in ${monthName} ${yearText}`,
        description: `All tasks in ${monthName} ${yearText} are within the maximum follow-up threshold.`,
        actions: [
          {
            label: `View All Tasks for ${monthName}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
          },
          {
            label: `View All Months (${yearText})`,
            variant: 'ghost',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, month: '', weekIndex: undefined, day: '', page: 1 }),
          },
        ],
      };
    }

    if (status) {
      return {
        title: `No ${statusLabel.toLowerCase()} tasks in ${monthName} ${yearText}`,
        description: `There are no tasks with "${statusLabel}" status recorded for ${monthName} ${yearText}.`,
        actions: [
          {
            label: `View All Tasks for ${monthName}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ status: '', page: 1 }),
          },
          {
            label: `View All Months (${yearText})`,
            variant: 'ghost',
            onClick: () => onFiltersChange({ status: '', month: '', weekIndex: undefined, day: '', page: 1 }),
          },
        ],
      };
    }

    if (hasPriority) {
      return {
        title: `No ${filters.priority} priority tasks in ${monthName} ${yearText}`,
        description: `There are no tasks matching ${filters.priority} priority in ${monthName} ${yearText}.`,
        actions: [
          {
            label: 'Clear Priority',
            variant: 'primary',
            onClick: () => onFiltersChange({ priority: '', page: 1 }),
          },
          {
            label: `View All Months (${yearText})`,
            variant: 'ghost',
            onClick: () => onFiltersChange({ month: '', weekIndex: undefined, day: '', page: 1 }),
          },
        ],
      };
    }

    if (hasFollowUps) {
      return {
        title: `No follow-ups recorded for ${monthName} ${yearText}`,
        description: `None of the tasks in ${monthName} ${yearText} have follow-up communication logs.`,
        actions: [
          {
            label: `View All Tasks for ${monthName}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ hasFollowUps: undefined, page: 1 }),
          },
        ],
      };
    }

    return {
      title: `No tasks found for ${monthName} ${yearText}`,
      description: 'You are viewing a specific month with no tasks yet. Your previous tasks are safe in other months.',
      actions: [
        {
          label: `View All Months (${yearText})`,
          variant: 'primary',
          onClick: () => onFiltersChange({ month: '', weekIndex: undefined, day: '', page: 1 }),
        },
        {
          label: 'View Previous Month',
          variant: 'ghost',
          onClick: () => onFiltersChange({ month: prevMonth, weekIndex: undefined, day: '', page: 1 }),
        },
      ],
    };
  }

  // 3. Year Scope (all months of a year)
  if (isYearOnly) {
    if (isOverdueFilter) {
      return {
        title: `No overdue follow-ups in ${yearText}`,
        description: `No overdue follow-up items were found across ${yearText}.`,
        actions: [
          {
            label: `View All Tasks in ${yearText}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
          },
          {
            label: 'View All Time',
            variant: 'ghost',
            onClick: () => onFiltersChange({ overdueOnly: undefined, year: '', month: '', day: '', status: '', page: 1 }),
          },
        ],
      };
    }

    if (isEscalatedFilter) {
      return {
        title: `No escalated tasks in ${yearText}`,
        description: `No tasks exceeded the escalation threshold across ${yearText}.`,
        actions: [
          {
            label: `View All Tasks in ${yearText}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
          },
          {
            label: 'View All Time',
            variant: 'ghost',
            onClick: () => onFiltersChange({ escalatedOnly: undefined, year: '', month: '', day: '', status: '', page: 1 }),
          },
        ],
      };
    }

    if (status) {
      return {
        title: `No ${statusLabel.toLowerCase()} tasks in ${yearText}`,
        description: `No tasks with "${statusLabel}" status were found across any months of ${yearText}.`,
        actions: [
          {
            label: `View All Tasks in ${yearText}`,
            variant: 'primary',
            onClick: () => onFiltersChange({ status: '', page: 1 }),
          },
          {
            label: 'View All Time',
            variant: 'ghost',
            onClick: () => onFiltersChange({ year: '', month: '', day: '', status: '', page: 1 }),
          },
        ],
      };
    }

    return {
      title: `No tasks found for ${yearText}`,
      description: `There are no tasks recorded across any months in ${yearText}.`,
      actions: [
        {
          label: 'View Current Month',
          variant: 'primary',
          onClick: () => onFiltersChange({ year: currentYearStr, month: currentMonthStr, day: '', page: 1 }),
        },
        {
          label: 'View All Time',
          variant: 'ghost',
          onClick: () => onFiltersChange({ year: '', month: '', day: '', page: 1 }),
        },
      ],
    };
  }

  // 4. All Time Scope
  if (isOverdueFilter) {
    return {
      title: 'No overdue follow-ups found',
      description: 'All follow-up communication in your workspace is on track with zero overdue items.',
      actions: [
        {
          label: 'View All Tasks',
          variant: 'primary',
          onClick: () => onFiltersChange({ overdueOnly: undefined, page: 1 }),
        },
        {
          label: 'Reset Filters',
          variant: 'ghost',
          onClick: () => onFiltersChange({ overdueOnly: undefined, year: currentYearStr, month: currentMonthStr, day: '', page: 1 }),
        },
      ],
    };
  }

  if (isEscalatedFilter) {
    return {
      title: 'No escalated tasks found',
      description: 'All tasks in your workspace are within acceptable communication limits.',
      actions: [
        {
          label: 'View All Tasks',
          variant: 'primary',
          onClick: () => onFiltersChange({ escalatedOnly: undefined, page: 1 }),
        },
        {
          label: 'Reset Filters',
          variant: 'ghost',
          onClick: () => onFiltersChange({ escalatedOnly: undefined, year: currentYearStr, month: currentMonthStr, day: '', page: 1 }),
        },
      ],
    };
  }

  if (status) {
    return {
      title: `No ${statusLabel.toLowerCase()} tasks found`,
      description: `There are no tasks currently marked as "${statusLabel}" in your workspace.`,
      actions: [
        {
          label: 'View All Tasks',
          variant: 'primary',
          onClick: () => onFiltersChange({ status: '', page: 1 }),
        },
        {
          label: 'Reset Filters',
          variant: 'ghost',
          onClick: () => onFiltersChange({ status: '', year: currentYearStr, month: currentMonthStr, day: '', priority: '', search: '', page: 1 }),
        },
      ],
    };
  }

  if (hasPriority) {
    return {
      title: `No ${filters.priority} priority tasks found`,
      description: `No tasks matching ${filters.priority} priority exist in the workspace.`,
      actions: [
        {
          label: 'Clear Priority',
          variant: 'primary',
          onClick: () => onFiltersChange({ priority: '', page: 1 }),
        },
      ],
    };
  }

  if (hasFollowUps) {
    return {
      title: 'No tasks with follow-ups',
      description: 'None of your tasks have follow-up entries yet.',
      actions: [
        {
          label: 'View All Tasks',
          variant: 'primary',
          onClick: () => onFiltersChange({ hasFollowUps: undefined, page: 1 }),
        },
      ],
    };
  }

  return {
    title: 'No tasks in workspace',
    description: 'Your workspace has no tasks. Get started by creating your first task.',
    actions: [
      {
        label: '+ Create New Task',
        variant: 'primary',
        onClick: onAddNewTask,
      },
    ],
  };
}

export default function TaskTable({ filters, onFiltersChange, refreshKey, mode = 'tasks', isDashboard = false, onTotalCountChange, openTaskId, onOpenTaskHandled }: TaskTableProps) {
  const { filtersHydrated, openNewTaskModal, retrySummary } = useTaskContext();
  const { tasks, pagination, loading, hasLoaded, error, errorKind, fetchTasks, deleteTask, deleteManyTasks } = useTasks();
  const hasUsableTaskData = hasLoaded || tasks.length > 0;
  const isInitialLoading = (!filtersHydrated || loading || !hasLoaded) && !hasUsableTaskData && !error;
  const showSkeleton = isInitialLoading;

  useEffect(() => {
    onTotalCountChange?.(pagination?.total, isInitialLoading);
  }, [onTotalCountChange, pagination?.total, isInitialLoading]);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedIdsRef = useRef<string[]>([]);
  selectedIdsRef.current = selectedIds;
  const selectModeRef = useRef(false);
  selectModeRef.current = selectMode;
  const [showFilter, setShowFilter] = useState(false);
  const [searchInput, setSearchInput] = useState(filters.search || '');
  const [editTask, setEditTask] = useState<Task | null>(null);
  const [followUpTask, setFollowUpTask] = useState<Task | null>(null);
  const [quickFollowUpTask, setQuickFollowUpTask] = useState<Task | null>(null);
  const panelHydratedRef = useRef(false);
  const handledOpenTaskRef = useRef<string | null>(null);

  useEffect(() => {
    if (!openTaskId) {
      handledOpenTaskRef.current = null;
      return;
    }
    if (!filtersHydrated || !hasLoaded || loading || handledOpenTaskRef.current === openTaskId) return;
    if (filters.search !== openTaskId) return;

    handledOpenTaskRef.current = openTaskId;
    const match = tasks.find((t) => t.taskId === openTaskId || t._id === openTaskId);
    if (match) {
      setFollowUpTask(match);
    } else {
      showInfoToast(`Task ${openTaskId} could not be found or was deleted.`);
    }
    onOpenTaskHandled?.();
  }, [openTaskId, filtersHydrated, hasLoaded, loading, filters.search, tasks, onOpenTaskHandled]);

  const panelScope = isDashboard ? 'dashboard' : 'tasks';

  useEffect(() => {
    const saved = getSavedTaskPanel(panelScope);
    if (saved) {
      if (saved.type === 'edit') setEditTask(saved.task);
      if (saved.type === 'followup') setFollowUpTask(saved.task);
    }
    panelHydratedRef.current = true;
  }, [panelScope]);

  useEffect(() => {
    if (!panelHydratedRef.current) return;
    if (editTask) {
      saveTaskPanel(panelScope, 'edit', editTask);
    } else if (followUpTask) {
      saveTaskPanel(panelScope, 'followup', followUpTask);
    } else {
      clearTaskPanel(panelScope);
    }
  }, [panelScope, editTask, followUpTask]);

  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const [deleteErrorMsg, setDeleteErrorMsg] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const filterRef = useRef<HTMLDivElement>(null);
  const searchDebounce = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const showToast = useCallback((msg: string) => {
    showSuccessToast(msg);
  }, []);

  const tableLimit = isDashboard ? 5 : (filters.limit || 20);
  const displayedTasks = isDashboard ? tasks.slice(0, 5) : tasks;
  const prevFiltersRef = useRef(filters);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    if (!filtersHydrated || !isSessionActive()) return;
    const filtersChanged = prevFiltersRef.current !== filters;
    prevFiltersRef.current = filters;
    const isSilent = !filtersChanged && hasLoadedRef.current;
    hasLoadedRef.current = true;

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;

    const clearPollTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      clearPollTimer();
      if (cancelled || !isSessionActive()) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      timerId = setTimeout(() => {
        timerId = null;
        void runPoll(true);
      }, 5000);
    };

    const runPoll = async (silent: boolean) => {
      if (cancelled || !isSessionActive()) return;
      if (silent && typeof document !== 'undefined' && document.hidden) return;
      if (inFlight) return;
      clearPollTimer();
      inFlight = true;
      try {
        await fetchTasks({ ...filters, limit: tableLimit }, silent);
      } finally {
        inFlight = false;
        scheduleNext();
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        clearPollTimer();
      } else if (!inFlight && isSessionActive()) {
        void runPoll(true);
      }
    };

    const unsubscribeSession = subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        clearPollTimer();
      } else if (type === 'unlock' && !inFlight && isSessionActive()) {
        scheduleNext();
      }
    });

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    void runPoll(isSilent);

    return () => {
      cancelled = true;
      clearPollTimer();
      unsubscribeSession();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [filtersHydrated, filters, refreshKey, fetchTasks, tableLimit]);

  useEffect(() => {
    if (!taskToDelete && !showBulkDeleteConfirm && !deleteErrorMsg) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (deleteErrorMsg) {
        setDeleteErrorMsg(null);
      } else if (!isDeleting) {
        if (taskToDelete) setTaskToDelete(null);
        if (showBulkDeleteConfirm) setShowBulkDeleteConfirm(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [taskToDelete, showBulkDeleteConfirm, deleteErrorMsg, isDeleting]);

  const filterSignature = useMemo(() => JSON.stringify({
    year: filters.year || '',
    month: filters.month || '',
    weekStart: filters.weekStart || '',
    weekIndex: filters.weekIndex ?? null,
    day: filters.day || '',
    dateFrom: filters.dateFrom || '',
    dateTo: filters.dateTo || '',
    status: filters.status || '',
    priority: filters.priority || '',
    givenBy: filters.givenBy || '',
    search: filters.search || '',
    overdueOnly: filters.overdueOnly || '',
    escalatedOnly: filters.escalatedOnly || '',
    hasFollowUps: filters.hasFollowUps || '',
    sort: filters.sort || 'taskId',
    order: filters.order || 'desc',
    page: filters.page || 1,
  }), [
    filters.year,
    filters.month,
    filters.weekStart,
    filters.weekIndex,
    filters.day,
    filters.dateFrom,
    filters.dateTo,
    filters.status,
    filters.priority,
    filters.givenBy,
    filters.search,
    filters.overdueOnly,
    filters.escalatedOnly,
    filters.hasFollowUps,
    filters.sort,
    filters.order,
    filters.page,
  ]);
  const prevFilterSignatureRef = useRef(filterSignature);

  useEffect(() => {
    if (filterSignature === prevFilterSignatureRef.current) return;
    prevFilterSignatureRef.current = filterSignature;
    if (selectedIdsRef.current.length > 0) {
      setSelectedIds([]);
      setSelectMode(false);
      showInfoToast('Selection cleared because filters changed');
    } else if (selectModeRef.current) {
      setSelectMode(false);
    }
  }, [filterSignature]);

  // Keep searchInput in sync when reset or changed by parent filters
  useEffect(() => {
    setSearchInput(filters.search || '');
  }, [filters.search]);

  // Auto-search as user types with debounce
  useEffect(() => {
    clearTimeout(searchDebounce.current);
    searchDebounce.current = setTimeout(() => {
      if (searchInput !== (filters.search || '')) {
        onFiltersChange({ search: searchInput, page: 1 });
      }
    }, 350);
    return () => clearTimeout(searchDebounce.current);
  }, [searchInput, filters.search, onFiltersChange]);

  const handleCloseEdit = useCallback(() => {
    setEditTask(null);
  }, []);

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]);
  }, []);

  const toggleSelectAll = () => {
    if (selectedIds.length === displayedTasks.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(displayedTasks.map((t) => t._id));
    }
  };

  const handleDelete = useCallback((id: string) => {
    const target = tasksRef.current.find((t) => t._id === id);
    if (target) {
      setTaskToDelete(target);
    } else {
      setTaskToDelete({ _id: id, taskId: id, title: 'Selected task' } as Task);
    }
  }, []);

  const executeSingleDelete = async () => {
    if (!taskToDelete || isDeleting) return;
    setIsDeleting(true);
    try {
      await deleteTask(taskToDelete._id);
      const deletedTaskId = taskToDelete.taskId;
      setTaskToDelete(null);
      fetchTasks({ ...filters, limit: tableLimit });
      showToast(`Task ${deletedTaskId} deleted successfully`);
    } catch (err) {
      setDeleteErrorMsg(err instanceof Error ? err.message : 'Failed to delete task');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteSelected = () => {
    const visibleIds = new Set(displayedTasks.map((t) => t._id));
    const validIds = selectedIds.filter((id) => visibleIds.has(id));
    if (validIds.length === 0) {
      setSelectedIds([]);
      setSelectMode(false);
      return;
    }
    if (validIds.length !== selectedIds.length) {
      setSelectedIds(validIds);
    }
    setShowBulkDeleteConfirm(true);
  };

  const executeBulkDelete = async () => {
    if (isDeleting || selectedIds.length === 0) return;
    const visibleIds = new Set(displayedTasks.map((t) => t._id));
    const validIds = selectedIds.filter((id) => visibleIds.has(id));
    if (validIds.length === 0) {
      setShowBulkDeleteConfirm(false);
      setSelectedIds([]);
      setSelectMode(false);
      return;
    }
    setIsDeleting(true);
    try {
      const count = validIds.length;
      await deleteManyTasks(validIds);
      setShowBulkDeleteConfirm(false);
      setSelectedIds([]);
      setSelectMode(false);
      fetchTasks({ ...filters, limit: tableLimit });
      showToast(`Successfully deleted ${count} task${count > 1 ? 's' : ''}`);
    } catch (err) {
      setDeleteErrorMsg(err instanceof Error ? err.message : 'Failed to delete selected tasks');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleSort = (field: string) => {
    const sortField = field === 'sr' ? 'taskId' : field;
    const sortable = ['taskId', 'title', 'date', 'dueDate', 'priority', 'workStatus', 'createdAt'];
    if (!sortable.includes(sortField)) return;
    const newOrder = (filters.sort === sortField || (!filters.sort && sortField === 'taskId')) && filters.order === 'desc' ? 'asc' : 'desc';
    onFiltersChange({ sort: sortField, order: newOrder });
  };

  const isCustomSort = Boolean((filters.sort && filters.sort !== 'taskId') || (filters.order && filters.order === 'asc'));

  const viewAllHref = useMemo(() => {
    const isOverdue = filters.overdueOnly === 'true';
    const basePath = isOverdue ? '/follow-ups' : '/tasks';

    const hasSearch = Boolean(filters.search?.trim());
    const isAllTime = filters.year === '' && filters.month === '';
    const now = new Date();
    const currentYearStr = now.getFullYear().toString();
    const currentMonthStr = (now.getMonth() + 1).toString();

    const hasTimeScope = Boolean(
      filters.day ||
      filters.weekIndex !== undefined ||
      filters.dateFrom ||
      filters.dateTo ||
      isAllTime ||
      (filters.year && filters.year !== currentYearStr) ||
      (filters.month && filters.month !== currentMonthStr)
    );

    const hasFilters = Boolean(
      filters.status ||
      filters.priority ||
      filters.givenBy?.trim() ||
      filters.escalatedOnly === 'true' ||
      isCustomSort ||
      hasTimeScope
    );

    if (!hasSearch && !hasFilters && !isOverdue) {
      return basePath;
    }

    const p: Record<string, string | number | undefined | null> = {};

    if (hasSearch) p.search = filters.search!.trim();
    if (filters.status) p.status = filters.status;
    if (filters.priority) p.priority = filters.priority;
    if (filters.givenBy?.trim()) p.givenBy = filters.givenBy.trim();
    if (filters.overdueOnly === 'true') p.overdueOnly = 'true';
    if (filters.escalatedOnly === 'true') p.escalatedOnly = 'true';

    if (isAllTime) {
      p.allTime = 'true';
    } else {
      if (filters.year) p.year = filters.year;
      if (filters.month) p.month = filters.month;
      if (filters.weekIndex !== undefined) p.weekIndex = filters.weekIndex;
      if (filters.weekStart) p.weekStart = filters.weekStart;
      if (filters.day) p.day = filters.day;
      if (filters.dateFrom) p.dateFrom = filters.dateFrom;
      if (filters.dateTo) p.dateTo = filters.dateTo;
    }

    if (filters.sort && filters.sort !== 'taskId') p.sort = filters.sort;
    if (filters.order && filters.order !== 'desc') p.order = filters.order;

    return `${basePath}${buildQueryString(p)}`;
  }, [filters, isCustomSort]);

  const hasCustomDateRange = filters.weekIndex === undefined && Boolean(filters.dateFrom || filters.dateTo);

  const activeFiltersCount = [
    filters.status,
    filters.priority,
    filters.givenBy,
    hasCustomDateRange ? (filters.dateFrom || filters.dateTo) : '',
    filters.overdueOnly === 'true' ? 'overdue' : '',
    filters.escalatedOnly === 'true' ? 'escalated' : '',
    isCustomSort ? 'customSort' : '',
  ].filter(Boolean).length;

  return (
    <div className="task-table-root">
      {!error && (
        <div className="task-toolbar">
          <div className="task-toolbar-search">
            <SearchBar value={searchInput} onChange={setSearchInput} />
          </div>

          <div className="task-toolbar-actions">
            <div ref={filterRef} className="task-toolbar-filter">
              <button
                id="btn-filter-sort"
                className={`task-toolbar-btn ${activeFiltersCount > 0 ? 'btn-primary' : ''}`}
                onClick={() => setShowFilter(!showFilter)}
                aria-label="Filter and sort tasks"
              >
                <Filter style={{ width: 14, height: 14, flexShrink: 0 }} />
                <span>Filter</span>
                {activeFiltersCount > 0 && (
                  <span className="task-toolbar-badge">
                    {activeFiltersCount}
                  </span>
                )}
              </button>
              {showFilter && (
                <FilterSortPanel
                  filters={filters}
                  onFiltersChange={(f) => { onFiltersChange(f); }}
                  onClose={() => setShowFilter(false)}
                />
              )}
            </div>

            <button
              id="btn-select-mode"
              className={`task-toolbar-btn ${selectMode ? 'btn-primary' : ''}`}
              onClick={() => { setSelectMode(!selectMode); setSelectedIds([]); }}
              aria-label={selectMode ? 'Exit select mode' : 'Enter select mode'}
            >
              <CheckSquare style={{ width: 14, height: 14, flexShrink: 0 }} />
              <span>Select</span>
              {selectedIds.length > 0 && (
                <span className="task-toolbar-badge">
                  {selectedIds.length}
                </span>
              )}
            </button>

            {selectMode && selectedIds.length > 0 && (
              <button
                className="task-toolbar-btn btn-danger"
                onClick={handleDeleteSelected}
                aria-label={`Delete ${selectedIds.length} selected tasks`}
              >
                <Trash2 style={{ width: 14, height: 14, flexShrink: 0 }} />
                <span>Delete ({selectedIds.length})</span>
              </button>
            )}

            <div className="task-toolbar-export">
              <ExportMenu
                filters={filters}
                selectedIds={selectedIds}
                totalTasks={selectedIds.length > 0 ? selectedIds.length : (pagination?.total ?? tasks.length)}
                onAddNewTask={() => openNewTaskModal(null)}
              />
            </div>
          </div>
        </div>
      )}

      {!error && activeFiltersCount > 0 && (
        <div className="task-active-filters" style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          marginBottom: 12,
          padding: '8px 12px',
          background: 'var(--bg-surface)',
          border: 'var(--border-width-layout) solid var(--border)',
          borderRadius: 'var(--radius-md)',
          boxShadow: 'var(--box-shadow-brutalist-sm)',
          fontSize: 12,
          fontWeight: 700,
        }}>
          <span style={{ color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4, textTransform: 'uppercase', fontSize: 11, letterSpacing: '0.05em' }}>
            <Filter style={{ width: 12, height: 12 }} />
            Active Filters ({activeFiltersCount}):
          </span>

          {filters.status && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: '3px 8px' }}>
              <span>Status: <strong>{filters.status}</strong></span>
              <button
                type="button"
                onClick={() => onFiltersChange({ status: '', page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'inline-flex' }}
                title="Remove status filter"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          {filters.overdueOnly === 'true' && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(239, 68, 68, 0.12)', border: '1px solid var(--high)', padding: '3px 8px', color: 'var(--high)' }}>
              <span>Filter: <strong>Overdue Follow-Ups (All active)</strong></span>
              <button
                type="button"
                onClick={() => onFiltersChange({ overdueOnly: undefined, page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--high)', padding: 0, display: 'inline-flex' }}
                title="Remove overdue filter"
                aria-label="Remove overdue filter"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          {filters.escalatedOnly === 'true' && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'rgba(234, 179, 8, 0.12)', border: '1px solid var(--medium)', padding: '3px 8px', color: 'var(--medium)' }}>
              <span>Filter: <strong>Escalated Tasks (All active)</strong></span>
              <button
                type="button"
                onClick={() => onFiltersChange({ escalatedOnly: undefined, page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--medium)', padding: 0, display: 'inline-flex' }}
                title="Remove escalation filter"
                aria-label="Remove escalation filter"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          {filters.priority && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: '3px 8px' }}>
              <span>Priority: <strong>{filters.priority}</strong></span>
              <button
                type="button"
                onClick={() => onFiltersChange({ priority: '', page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'inline-flex' }}
                title="Remove priority filter"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          {filters.givenBy && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: '3px 8px' }}>
              <span>Given By: <strong>{filters.givenBy}</strong></span>
              <button
                type="button"
                onClick={() => onFiltersChange({ givenBy: '', page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'inline-flex' }}
                title="Remove givenBy filter"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          {hasCustomDateRange && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: '3px 8px' }}>
              <span>Date: <strong>{filters.dateFrom || 'Any'} → {filters.dateTo || 'Any'}</strong></span>
              <button
                type="button"
                onClick={() => onFiltersChange({ dateFrom: '', dateTo: '', weekIndex: undefined, page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'inline-flex' }}
                title="Remove date range filter"
                aria-label="Remove date range filter"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          {isCustomSort && (
            <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: '3px 8px' }}>
              <span>Sort: <strong>{SORT_LABELS[filters.sort || 'taskId'] || filters.sort}</strong> ({filters.order === 'asc' ? 'Asc' : 'Desc'})</span>
              <button
                type="button"
                onClick={() => onFiltersChange({ sort: 'taskId', order: 'desc', page: 1 })}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, display: 'inline-flex' }}
                title="Reset sort to default"
              >
                <X style={{ width: 12, height: 12 }} />
              </button>
            </span>
          )}

          <button
            type="button"
            onClick={() => onFiltersChange({
              status: '',
              priority: '',
              givenBy: '',
              overdueOnly: undefined,
              escalatedOnly: undefined,
              ...(hasCustomDateRange ? { dateFrom: '', dateTo: '' } : {}),
              sort: 'taskId',
              order: 'desc',
              page: 1,
            })}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'var(--high)',
              fontSize: 11,
              fontWeight: 800,
              textTransform: 'uppercase',
              cursor: 'pointer',
              marginLeft: 'auto',
              padding: '2px 6px',
              textDecoration: 'underline',
            }}
          >
            Clear All
          </button>
        </div>
      )}

      <div className="glass task-table-wrapper" aria-busy={isInitialLoading} style={{ borderRadius: 'var(--radius-lg)', overflow: 'hidden', position: 'relative' }}>
        {isInitialLoading && (
          <div className="loading-bar">
            <div className="loading-bar-inner" />
          </div>
        )}
        {error && !hasUsableTaskData ? (
          <TaskErrorState
            error={error}
            errorKind={errorKind}
            loading={loading}
            onRetry={() => fetchTasks({ ...filters, limit: tableLimit })}
          />
        ) : (
          <div className="task-table-scroll scroll-area" style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
            <table className="task-table">
              <thead>
                <tr>
                  {SORT_COLUMNS.map((col) => {
                    const isSortable = ['taskId', 'title', 'date', 'dueDate', 'priority', 'workStatus', 'createdAt'].includes(col.key);
                    const isSortedCol = filters.sort === col.key || (col.key === 'taskId' && (!filters.sort || filters.sort === 'taskId'));
                    const ariaSort = isSortable
                      ? (isSortedCol ? (filters.order === 'asc' ? 'ascending' : 'descending') : 'none')
                      : undefined;

                    return (
                      <th
                        key={col.key}
                        aria-sort={ariaSort}
                        onClick={() => {
                          if (col.key === 'taskId' && selectMode) { toggleSelectAll(); return; }
                          if (isSortable) handleSort(col.key);
                        }}
                        onKeyDown={(e) => {
                          if (!isSortable || (col.key === 'taskId' && selectMode)) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSort(col.key);
                          }
                        }}
                        tabIndex={isSortable && !(col.key === 'taskId' && selectMode) ? 0 : undefined}
                        role={isSortable && !(col.key === 'taskId' && selectMode) ? 'button' : undefined}
                        style={{
                          cursor: isSortable || (col.key === 'taskId' && selectMode) ? 'pointer' : 'default',
                          ...((col.key === 'taskId' || col.key === 'date' || col.key === 'priority' || col.key === 'workStatus' || col.key === 'actions') && {
                            padding: '12px 8px',
                            width: '1%',
                          }),
                          ...(col.key === 'taskId' && { textAlign: 'center' }),
                        }}
                      >
                        {col.key === 'taskId' && selectMode ? (
                          <input
                            type="checkbox"
                            aria-label="Select all visible tasks"
                            checked={selectedIds.length === displayedTasks.length && displayedTasks.length > 0}
                            onChange={toggleSelectAll}
                            style={{ width: 14, height: 14, accentColor: 'var(--accent)', cursor: 'pointer' }}
                          />
                        ) : (
                          <span>
                            {col.label}
                            {isSortedCol && (
                              <span style={{ marginLeft: 4, opacity: 0.6 }}>
                                {filters.order === 'asc' ? '↑' : '↓'}
                              </span>
                            )}
                          </span>
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {showSkeleton ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={`skeleton-${i}`} className="skeleton-row">
                      <td colSpan={10} style={{ padding: '16px 24px' }}>
                        <div className="skeleton" style={{ height: 20, width: '100%', opacity: 1 - i * 0.15 }} />
                      </td>
                    </tr>
                  ))
                ) : tasks.length === 0 ? (
                  (() => {
                    const emptyState = getEmptyStateConfig({
                      filters,
                      onFiltersChange,
                      onAddNewTask: () => openNewTaskModal(null),
                      onClearSearch: () => {
                        setSearchInput('');
                        onFiltersChange({ search: '', page: 1 });
                      },
                    });
                    return (
                      <tr>
                        <td colSpan={10} style={{ textAlign: 'center', padding: '48px 24px', color: 'var(--text-muted)' }}>
                          <div style={{ maxWidth: 460, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                            <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
                              {emptyState.title}
                            </div>
                            <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0, lineHeight: 1.5 }}>
                              {emptyState.description}
                            </p>
                            {emptyState.actions.length > 0 && (
                              <div style={{ display: 'flex', gap: 10, marginTop: 6, flexWrap: 'wrap', justifyContent: 'center' }}>
                                {emptyState.actions.map((act) => (
                                  <button
                                    key={act.label}
                                    type="button"
                                    className={`btn ${act.variant === 'primary' ? 'btn-primary' : 'btn-ghost'}`}
                                    onClick={act.onClick}
                                    style={{ fontSize: 13, padding: '7px 16px' }}
                                  >
                                    {act.label}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })()
                ) : (
                  (() => {
                    let weeksInMonth: any[] = [];
                    if (filters.month && filters.year) {
                      weeksInMonth = getWeeksInMonth(parseInt(filters.year), parseInt(filters.month));
                    }
                    
                    let lastWeekKey = '';
                    
                    return displayedTasks.map((task, i) => {
                      const showWeekGroup = filters.month && filters.sort === 'date';
                      let weekGroupHeader = null;

                      if (showWeekGroup) {
                        const d = new Date(task.date);
                        const taskTime = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
                        
                        const weekObj = weeksInMonth.find(w => {
                           const s = new Date(w.start.getFullYear(), w.start.getMonth(), w.start.getDate()).getTime();
                           const e = new Date(w.end.getFullYear(), w.end.getMonth(), w.end.getDate()).getTime();
                           return taskTime >= s && taskTime <= e;
                        });
                        
                        const weekTitle = weekObj ? `Week ${weekObj.index}` : `Week of ${formatDate(task.date)}`;
                        const weekSubtitle = weekObj ? `${formatDate(weekObj.start)} – ${formatDate(weekObj.end)}` : null;
                        const weekKey = weekObj ? `week-${weekObj.index}` : `week-${task.date}`;

                        if (weekKey !== lastWeekKey) {
                          lastWeekKey = weekKey;
                          weekGroupHeader = (
                            <tr key={`group-${weekKey}`}>
                              <td colSpan={10} style={{
                                padding: '12px 16px',
                                background: 'var(--bg-elevated)',
                                borderBottom: '1px solid var(--border-subtle)',
                                borderTop: i === 0 ? 'none' : '1px solid var(--border-subtle)'
                              }}>
                                <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
                                  <span style={{
                                    fontWeight: 700,
                                    color: 'var(--accent)',
                                    fontSize: 11,
                                    letterSpacing: '0.04em',
                                    textTransform: 'uppercase',
                                  }}>
                                    {weekTitle}
                                  </span>
                                  {weekSubtitle && (
                                    <span style={{
                                      fontSize: 12,
                                      fontWeight: 500,
                                      color: 'var(--text-secondary)',
                                      letterSpacing: '0.02em'
                                    }}>
                                      {weekSubtitle}
                                    </span>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        }
                      }

                      return (
                        <Fragment key={task._id}>
                          {weekGroupHeader}
                          <TaskRow
                            task={task}
                            index={i}
                            selected={selectedIds.includes(task._id)}
                            selectMode={selectMode}
                            followUpSummary={task.followUpSummary}
                            mode={mode}
                            onSelect={toggleSelect}
                            onEdit={setEditTask}
                            onDelete={handleDelete}
                            onFollowUp={setFollowUpTask}
                            onQuickFollowUp={setQuickFollowUpTask}
                          />
                        </Fragment>
                      );
                    });
                  })()
                )}
              </tbody>
            </table>
          </div>
        )}

        {!showSkeleton && (isDashboard ? tasks.slice(0, 5).length > 0 : tasks.length > 0) && (
          isDashboard ? (
            <div className="task-dashboard-footer" style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '12px 16px',
              borderTop: 'var(--border-width-layout) solid var(--border)',
              background: 'var(--bg-surface)',
              flexWrap: 'wrap',
              gap: 12,
            }}>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', fontWeight: 700 }}>
                {filters.search?.trim() ? (
                  <>
                    Showing top {Math.min(5, tasks.length)} of {pagination.total} {pagination.total === 1 ? 'task' : 'tasks'} matching &ldquo;<span style={{ color: 'var(--text-primary)' }}>{filters.search.trim()}</span>&rdquo;
                  </>
                ) : (
                  `Showing top ${Math.min(5, tasks.length)} latest tasks of ${pagination.total} total`
                )}
              </span>
              <Link href={viewAllHref} style={{ textDecoration: 'none' }}>
                <button
                  className="btn btn-primary brutalist-hover"
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    padding: '7px 16px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span>View All Tasks</span>
                  <ArrowRight className="rtl-flip" style={{ width: 14, height: 14 }} />
                </button>
              </Link>
            </div>
          ) : (
            <div className="task-pagination-footer" style={{
              display: 'flex', alignItems: 'center', justifyContent: 'space-between',
              padding: '16px',
              borderTop: 'var(--border-width-layout) solid var(--border)',
              fontSize: 14, color: 'var(--text-primary)', fontWeight: 700,
              flexWrap: 'wrap',
              gap: 12,
            }}>
              <span>
                {(pagination.page - 1) * (filters.limit || 10) + 1}–{Math.min(pagination.page * (filters.limit || 10), pagination.total)} of {pagination.total}
                {filters.search?.trim() && (
                  <span style={{ marginLeft: 6, fontWeight: 500, color: 'var(--text-muted)', fontSize: 13 }}>
                    matching &ldquo;<span style={{ color: 'var(--text-primary)', fontWeight: 600 }}>{filters.search.trim()}</span>&rdquo;
                  </span>
                )}
              </span>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <PaginationBtn
                  disabled={pagination.page === 1}
                  ariaLabel="Previous page"
                  onClick={() => onFiltersChange({ page: Math.max(1, pagination.page - 1) })}
                >
                  <ChevronLeft style={{ width: 14, height: 14 }} />
                </PaginationBtn>

                {Array.from({ length: pagination.pages }).map((_, idx) => {
                  const p = idx + 1;
                  if (pagination.pages > 7) {
                    if (p !== 1 && p !== pagination.pages && Math.abs(p - pagination.page) > 1) {
                      if (p === 2 || p === pagination.pages - 1) return <span key={p} style={{ padding: '0 2px', opacity: 0.3, fontSize: 11 }}>…</span>;
                      return null;
                    }
                  }
                  const isActive = p === pagination.page;
                  return (
                    <PaginationBtn
                      key={p}
                      active={isActive}
                      onClick={() => onFiltersChange({ page: p })}
                    >
                      {p}
                    </PaginationBtn>
                  );
                })}

                <PaginationBtn
                  disabled={pagination.page === pagination.pages}
                  ariaLabel="Next page"
                  onClick={() => onFiltersChange({ page: Math.min(pagination.pages, pagination.page + 1) })}
                >
                  <ChevronRight style={{ width: 14, height: 14 }} />
                </PaginationBtn>
              </div>
            </div>
          )
        )}
      </div>

      {editTask && (
        <EditTaskModal
          task={editTask}
          onClose={handleCloseEdit}
          onSaved={(msg) => {
            setEditTask(null);
            fetchTasks({ ...filters, limit: tableLimit });
            retrySummary();
            showToast(msg || 'Task updated successfully');
          }}
        />
      )}

      {followUpTask && (
        <FollowUpPanel
          task={followUpTask}
          onClose={() => setFollowUpTask(null)}
          onTaskUpdated={() => {
            fetchTasks({ ...filters, limit: tableLimit }, true);
            retrySummary();
          }}
        />
      )}

      {quickFollowUpTask && (
        <FollowUpQuickAdd
          task={quickFollowUpTask}
          onClose={() => setQuickFollowUpTask(null)}
          onAdded={() => {
            fetchTasks({ ...filters, limit: tableLimit }, true);
            retrySummary();
            showToast('Follow-up note saved');
          }}
        />
      )}

      {taskToDelete && (
        <div
          className="app-dialog-overlay"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-single-task-title"
        >
          <div
            className="app-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 450 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-danger" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-danger">
                  <Trash2 style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                    CONFIRM DELETION
                  </div>
                  <h3 id="delete-single-task-title" className="app-dialog-title">Delete Task?</h3>
                </div>
              </div>
              <button
                type="button"
                className="app-dialog-close-btn"
                onClick={() => !isDeleting && setTaskToDelete(null)}
                aria-label="Close dialog"
                disabled={isDeleting}
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p className="app-dialog-desc unselectable" style={{ cursor: 'default' }}>
                Are you sure you want to delete this task? This action cannot be undone.
              </p>

              <div className="app-dialog-card">
                {taskToDelete.taskId && (
                  <div className="app-dialog-row">
                    <span className="app-dialog-label">Task ID</span>
                    <span className="app-dialog-value" style={{ fontFamily: 'JetBrains Mono, monospace', color: 'var(--accent)' }}>
                      {taskToDelete.taskId}
                    </span>
                  </div>
                )}
                <div className="app-dialog-row">
                  <span className="app-dialog-label">Title</span>
                  <span className="app-dialog-value" style={{ maxWidth: 260, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                    {taskToDelete.title}
                  </span>
                </div>
                {taskToDelete.workStatus && (
                  <div className="app-dialog-row">
                    <span className="app-dialog-label">Status</span>
                    <span className="app-dialog-value">{taskToDelete.workStatus}</span>
                  </div>
                )}
              </div>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => setTaskToDelete(null)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-danger"
                onClick={executeSingleDelete}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <>Deleting…</>
                ) : (
                  <>
                    <Trash2 style={{ width: 14, height: 14 }} />
                    Delete Task
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {showBulkDeleteConfirm && (
        <div
          className="app-dialog-overlay"
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-bulk-tasks-title"
        >
          <div
            className="app-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 440 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-danger" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-danger">
                  <Trash2 style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                    BULK DELETION
                  </div>
                  <h3 id="delete-bulk-tasks-title" className="app-dialog-title">Delete {selectedIds.length} Tasks?</h3>
                </div>
              </div>
              <button
                type="button"
                className="app-dialog-close-btn"
                onClick={() => !isDeleting && setShowBulkDeleteConfirm(false)}
                aria-label="Close dialog"
                disabled={isDeleting}
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p className="app-dialog-desc unselectable" style={{ cursor: 'default' }}>
                Are you sure you want to delete these <strong>{selectedIds.length}</strong> selected tasks? All associated follow-up logs will also be permanently removed.
              </p>

              <div className="app-dialog-card">
                <div className="app-dialog-row">
                  <span className="app-dialog-label">Tasks to Delete</span>
                  <span className="app-dialog-value" style={{ color: '#f87171' }}>
                    {selectedIds.length} Tasks
                  </span>
                </div>
                <div className="app-dialog-row">
                  <span className="app-dialog-label">Action</span>
                  <span className="app-dialog-value">Permanent removal</span>
                </div>
              </div>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => setShowBulkDeleteConfirm(false)}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-danger"
                onClick={executeBulkDelete}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <>Deleting…</>
                ) : (
                  <>
                    <Trash2 style={{ width: 14, height: 14 }} />
                    Delete {selectedIds.length} Tasks
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteErrorMsg && (
        <div
          className="app-dialog-overlay"
          style={{ zIndex: 1200 }}
          onClick={(e) => e.stopPropagation()}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-error-title"
        >
          <div
            className="app-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 420 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-danger" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-danger">
                  <AlertTriangle style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                    ACTION ERROR
                  </div>
                  <h3 id="delete-error-title" className="app-dialog-title">Deletion Failed</h3>
                </div>
              </div>
              <button
                type="button"
                className="app-dialog-close-btn"
                onClick={() => setDeleteErrorMsg(null)}
                aria-label="Close dialog"
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p role="alert" className="app-dialog-desc">{deleteErrorMsg}</p>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-danger"
                onClick={() => setDeleteErrorMsg(null)}
              >
                Okay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PaginationBtn({ children, active, disabled, ariaLabel, onClick }: { children: React.ReactNode; active?: boolean; disabled?: boolean; ariaLabel?: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      className={`task-pagination-btn ${!disabled ? 'brutalist-hover ' : ''}${active ? 'active' : ''}`}
      onClick={onClick}
      disabled={disabled}
      style={{
        background: active ? 'var(--text-primary)' : 'var(--bg-surface)',
        color: active ? 'var(--bg-base)' : 'var(--text-primary)',
        border: 'var(--border-width-layout) solid var(--border)',
        borderRadius: 'var(--radius-sm)',
        minWidth: 32, height: 32,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: disabled ? 'not-allowed' : 'pointer',
        fontSize: 14, fontWeight: 900,
        opacity: disabled ? 0.3 : 1,
        padding: '0 4px',
      }}
    >
      {children}
    </button>
  );
}
