'use client';
import { createContext, useContext, useState, useEffect, useCallback, useMemo, ReactNode } from 'react';
import { TaskFilters, WorkStatus, Summary } from '@/types/task';
import { useSummary } from '@/hooks/useSummary';
import { getYearRange } from '@/lib/dates';
import { warmUpBackend } from '@/lib/api';
import { subscribeToSessionEvents, isSessionActive } from '@/lib/sessionManager';

interface TaskContextValue {
  filters: TaskFilters;
  setFilters: React.Dispatch<React.SetStateAction<TaskFilters>>;
  handleFiltersChange: (partial: Partial<TaskFilters>) => void;
  dashboardFilters: TaskFilters;
  setDashboardFilters: React.Dispatch<React.SetStateAction<TaskFilters>>;
  handleDashboardFiltersChange: (partial: Partial<TaskFilters>) => void;
  taskFilters: TaskFilters;
  setTaskFilters: React.Dispatch<React.SetStateAction<TaskFilters>>;
  handleTaskFiltersChange: (partial: Partial<TaskFilters>) => void;
  summary: Summary;
  summaryLoading: boolean;
  refreshKey: number;
  handleTaskCreated: () => void;
  availableYears: number[];
  handleStatusClick: (status: WorkStatus | '') => void;
  handleSecondaryFilterClick: (type: 'overdue' | 'escalated') => void;
}

const TaskContext = createContext<TaskContextValue | undefined>(undefined);

const START_YEAR = 2022;

export function TaskProvider({ children }: { children: ReactNode }) {
  const today = new Date();
  const defaultYear = today.getFullYear().toString();
  const defaultMonth = (today.getMonth() + 1).toString();

  const [dashboardFilters, setDashboardFilters] = useState<TaskFilters>(() => ({
    year: defaultYear,
    month: defaultMonth,
    sort: 'taskId',
    order: 'desc',
    page: 1,
    limit: 10,
  }));

  const [taskFilters, setTaskFilters] = useState<TaskFilters>(() => ({
    year: defaultYear,
    month: defaultMonth,
    sort: 'taskId',
    order: 'desc',
    page: 1,
    limit: 10,
  }));

  const [refreshKey, setRefreshKey] = useState(0);
  const { summary, loading: summaryLoading, fetchSummary } = useSummary();
  const availableYears = useMemo(() => getYearRange(START_YEAR), []);

  // Time-scope query params for dashboard metrics (excludes status/text search to keep cards intact)
  const summaryFilters: TaskFilters = useMemo(() => ({
    year: dashboardFilters.year,
    month: dashboardFilters.month,
    day: dashboardFilters.day,
    weekIndex: dashboardFilters.weekIndex,
    weekStart: dashboardFilters.weekStart,
    dateFrom: dashboardFilters.dateFrom,
    dateTo: dashboardFilters.dateTo,
  }), [
    dashboardFilters.year,
    dashboardFilters.month,
    dashboardFilters.day,
    dashboardFilters.weekIndex,
    dashboardFilters.weekStart,
    dashboardFilters.dateFrom,
    dashboardFilters.dateTo,
  ]);

  useEffect(() => {
    warmUpBackend();
  }, []);

  useEffect(() => {
    return subscribeToSessionEvents((type) => {
      if (type === 'unlock') {
        setRefreshKey((k) => k + 1);
        fetchSummary(summaryFilters, true);
      }
    });
  }, [summaryFilters, fetchSummary]);

  useEffect(() => {
    if (!isSessionActive()) return;
    fetchSummary(summaryFilters);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (!isSessionActive()) return;
      fetchSummary(summaryFilters, true);
    }, 5000);
    return () => clearInterval(interval);
  }, [summaryFilters, fetchSummary]);

  const handleDashboardFiltersChange = useCallback((partial: Partial<TaskFilters>) => {
    setDashboardFilters((prev) => ({ ...prev, ...partial, page: partial.page ?? 1 }));
  }, []);

  const handleTaskFiltersChange = useCallback((partial: Partial<TaskFilters>) => {
    setTaskFilters((prev) => ({ ...prev, ...partial, page: partial.page ?? 1 }));
  }, []);

  const handleStatusClick = useCallback((status: WorkStatus | '') => {
    setDashboardFilters((prev) => ({
      ...prev,
      status,
      overdueOnly: undefined,
      escalatedOnly: undefined,
      page: 1,
    }));
  }, []);

  const handleSecondaryFilterClick = useCallback((type: 'overdue' | 'escalated') => {
    setDashboardFilters((prev) => {
      const isOverdue = type === 'overdue';
      const key = isOverdue ? 'overdueOnly' : 'escalatedOnly';
      const isCurrentlyActive = prev[key] === 'true';

      return {
        ...prev,
        overdueOnly: isOverdue && !isCurrentlyActive ? 'true' : undefined,
        escalatedOnly: !isOverdue && !isCurrentlyActive ? 'true' : undefined,
        status: '',
        day: '',
        page: 1,
      };
    });
  }, []);

  const handleTaskCreated = useCallback(() => {
    setRefreshKey((k) => k + 1);
    fetchSummary(summaryFilters);
  }, [fetchSummary, summaryFilters]);

  const contextValue = useMemo<TaskContextValue>(() => ({
    filters: dashboardFilters,
    setFilters: setDashboardFilters,
    handleFiltersChange: handleDashboardFiltersChange,
    dashboardFilters,
    setDashboardFilters,
    handleDashboardFiltersChange,
    taskFilters,
    setTaskFilters,
    handleTaskFiltersChange,
    summary,
    summaryLoading,
    refreshKey,
    handleTaskCreated,
    availableYears,
    handleStatusClick,
    handleSecondaryFilterClick,
  }), [
    dashboardFilters,
    handleDashboardFiltersChange,
    taskFilters,
    handleTaskFiltersChange,
    summary,
    summaryLoading,
    refreshKey,
    handleTaskCreated,
    availableYears,
    handleStatusClick,
    handleSecondaryFilterClick,
  ]);

  return (
    <TaskContext.Provider value={contextValue}>
      {children}
    </TaskContext.Provider>
  );
}

export function useTaskContext() {
  const context = useContext(TaskContext);
  if (!context) throw new Error('useTaskContext must be used within a TaskProvider');
  return context;
}
