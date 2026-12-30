'use client';
import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { TaskFilters, WorkStatus, Summary } from '@/types/task';
import { useSummary } from '@/hooks/useSummary';
import { getYearRange } from '@/lib/dates';
import { warmUpBackend, ApiErrorKind } from '@/lib/api';
import { subscribeToSessionEvents, isSessionActive, getSessionStatus } from '@/lib/sessionManager';
import {
  NewTaskModalMode,
  isPublicAppPath,
  hasRestoredRouteInRuntime,
  markRouteRestoredInRuntime,
  getSavedRouteForSession,
  saveRouteForSession,
  getSavedNewTaskModal,
  saveNewTaskModal,
  getSavedFiltersForSession,
  saveFiltersForSession,
  clearAllResumeAndDraftState,
  clearTaskPanelIfRouteMismatch,
  pruneStaleResumeState,
} from '@/lib/appResumeState';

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
  summaryHasLoaded: boolean;
  summaryError: string | null;
  summaryErrorKind: ApiErrorKind | null;
  retrySummary: () => void;
  filtersHydrated: boolean;
  refreshKey: number;
  handleTaskCreated: () => void;
  availableYears: number[];
  handleStatusClick: (status: WorkStatus | '') => void;
  handleSecondaryFilterClick: (type: 'overdue' | 'escalated') => void;
  newTaskModalOpen: boolean;
  newTaskModalMode: NewTaskModalMode;
  openNewTaskModal: (mode?: NewTaskModalMode) => void;
  closeNewTaskModal: () => void;
  setNewTaskModalMode: (mode: NewTaskModalMode) => void;
}

const TaskContext = createContext<TaskContextValue | undefined>(undefined);

const START_YEAR = 2022;

export function TaskProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const routeInitializedRef = useRef(false);
  const filtersHydratedRef = useRef(false);

  const today = new Date();
  const defaultYear = today.getFullYear().toString();
  const defaultMonth = (today.getMonth() + 1).toString();

  const [newTaskModalOpen, setNewTaskModalOpen] = useState(false);
  const [newTaskModalMode, setNewTaskModalModeState] = useState<NewTaskModalMode>(null);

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
  const [filtersHydrated, setFiltersHydrated] = useState(false);
  const { summary, loading: summaryLoading, hasLoaded: summaryHasLoaded, error: summaryError, errorKind: summaryErrorKind, fetchSummary } = useSummary();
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
    if (isPublicAppPath(pathname)) return;
    warmUpBackend();
  }, [pathname]);

  // Restore active modal and filters once on mount without causing SSR hydration mismatch
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isPublicAppPath(window.location.pathname) || !isSessionActive()) {
      filtersHydratedRef.current = true;
      setFiltersHydrated(true);
      return;
    }

    pruneStaleResumeState();

    const savedDashboard = getSavedFiltersForSession('dashboard');
    if (savedDashboard) {
      setDashboardFilters(savedDashboard);
    }

    const hasTasksUrlParams = window.location.pathname === '/tasks' && window.location.search.length > 0;
    if (!hasTasksUrlParams) {
      const savedTasks = getSavedFiltersForSession('tasks');
      if (savedTasks) {
        setTaskFilters(savedTasks);
      }
    }

    const savedModal = getSavedNewTaskModal();
    if (savedModal?.isOpen) {
      setNewTaskModalOpen(true);
      setNewTaskModalModeState(savedModal.mode);
    }

    filtersHydratedRef.current = true;
    setFiltersHydrated(true);
  }, []);

  useEffect(() => {
    if (!filtersHydrated || !isSessionActive()) return;
    saveFiltersForSession('dashboard', dashboardFilters);
  }, [filtersHydrated, dashboardFilters]);

  useEffect(() => {
    if (!filtersHydrated || !isSessionActive()) return;
    saveFiltersForSession('tasks', taskFilters);
  }, [filtersHydrated, taskFilters]);

  // Restore last route when mobile/PWA restarts at '/' within an active session
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (isPublicAppPath(pathname) || !isSessionActive()) return;

    if (!routeInitializedRef.current) {
      const isColdStartAtHome = pathname === '/' && window.location.search === '' && !hasRestoredRouteInRuntime();
      markRouteRestoredInRuntime();
      routeInitializedRef.current = true;

      if (isColdStartAtHome) {
        const savedRoute = getSavedRouteForSession();
        if (savedRoute && savedRoute !== '/') {
          router.replace(savedRoute);
          return;
        }
      }
    }

    clearTaskPanelIfRouteMismatch(pathname);
    saveRouteForSession(pathname + window.location.search);
  }, [pathname, router]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const persistCurrentRoute = () => {
      if (isPublicAppPath(window.location.pathname) || !isSessionActive()) return;
      saveRouteForSession(window.location.pathname + window.location.search);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentRoute();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', persistCurrentRoute);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', persistCurrentRoute);
    };
  }, []);

  useEffect(() => {
    return subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        const status = getSessionStatus(false);
        if (status.reason === 'first_visit' || status.reason === 'password_changed') {
          clearAllResumeAndDraftState();
        }
        return;
      }
      if (type === 'unlock') {
        pruneStaleResumeState();
        if (!filtersHydratedRef.current) return;
        setRefreshKey((k) => k + 1);
        fetchSummary(summaryFilters, true);
      }
    });
  }, [summaryFilters, fetchSummary]);

  const shouldPollSummary =
    !isPublicAppPath(pathname) && (pathname === '/' || pathname === '/tasks');

  useEffect(() => {
    if (!filtersHydrated || !shouldPollSummary || !isSessionActive()) return;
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
        await fetchSummary(summaryFilters, silent);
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

    void runPoll(false);

    return () => {
      cancelled = true;
      clearPollTimer();
      unsubscribeSession();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [filtersHydrated, shouldPollSummary, summaryFilters, fetchSummary]);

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

  const retrySummary = useCallback(() => {
    if (summaryLoading || !filtersHydrated || !isSessionActive()) return;
    fetchSummary(summaryFilters);
  }, [summaryLoading, filtersHydrated, fetchSummary, summaryFilters]);

  const openNewTaskModal = useCallback((mode: NewTaskModalMode = null) => {
    setNewTaskModalOpen(true);
    setNewTaskModalModeState(mode);
    saveNewTaskModal(true, mode);
  }, []);

  const closeNewTaskModal = useCallback(() => {
    setNewTaskModalOpen(false);
    setNewTaskModalModeState(null);
    saveNewTaskModal(false, null);
  }, []);

  const setNewTaskModalMode = useCallback((mode: NewTaskModalMode) => {
    setNewTaskModalModeState(mode);
    saveNewTaskModal(true, mode);
  }, []);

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
    summaryHasLoaded,
    summaryError,
    summaryErrorKind,
    retrySummary,
    filtersHydrated,
    refreshKey,
    handleTaskCreated,
    availableYears,
    handleStatusClick,
    handleSecondaryFilterClick,
    newTaskModalOpen,
    newTaskModalMode,
    openNewTaskModal,
    closeNewTaskModal,
    setNewTaskModalMode,
  }), [
    dashboardFilters,
    handleDashboardFiltersChange,
    taskFilters,
    handleTaskFiltersChange,
    summary,
    summaryLoading,
    summaryHasLoaded,
    summaryError,
    summaryErrorKind,
    retrySummary,
    filtersHydrated,
    refreshKey,
    handleTaskCreated,
    availableYears,
    handleStatusClick,
    handleSecondaryFilterClick,
    newTaskModalOpen,
    newTaskModalMode,
    openNewTaskModal,
    closeNewTaskModal,
    setNewTaskModalMode,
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
