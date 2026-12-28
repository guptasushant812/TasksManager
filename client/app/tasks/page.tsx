'use client';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTaskContext } from '@/context/TaskContext';
import Header from '@/components/layout/Header';
import TaskTable from '@/components/tasks/TaskTable';
import TaskScopeNav from '@/components/tasks/TaskScopeNav';
import { WorkStatus, TaskFilters } from '@/types/task';

function TasksPageContent() {
  const searchParams = useSearchParams();
  const {
    taskFilters,
    setTaskFilters,
    handleTaskFiltersChange,
    refreshKey,
    handleTaskCreated,
    availableYears,
  } = useTaskContext();

  const [totalCountState, setTotalCountState] = useState<{ total?: number; loading: boolean }>({
    total: undefined,
    loading: true,
  });

  const handleTotalCountChange = useCallback((total: number | undefined, loading: boolean) => {
    setTotalCountState({ total, loading });
  }, []);

  const searchString = searchParams.toString();
  const openTaskId = searchParams.get('openTask');

  const handleOpenTaskHandled = useCallback(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('openTask')) return;
    params.delete('openTask');
    const nextQs = params.toString();
    const nextUrl = nextQs ? `${window.location.pathname}?${nextQs}` : window.location.pathname;
    window.history.replaceState(null, '', nextUrl);
  }, []);

  useEffect(() => {
    if (!searchString) return;

    const params = new URLSearchParams(searchString);
    setTaskFilters((prev) => {
      const updated: TaskFilters = {
        ...prev,
        page: 1,
        search: params.get('search') || '',
        status: (params.get('status') as WorkStatus) || '',
        priority: (params.get('priority') as TaskFilters['priority']) || '',
        givenBy: params.get('givenBy') || '',
        overdueOnly: params.get('overdueOnly') || '',
        escalatedOnly: params.get('escalatedOnly') || '',
        sort: params.get('sort') || 'taskId',
        order: (params.get('order') as 'asc' | 'desc') || 'desc',
      };

      if (params.get('allTime') === 'true') {
        updated.year = '';
        updated.month = '';
        updated.day = '';
        updated.weekIndex = undefined;
        updated.weekStart = undefined;
        updated.dateFrom = '';
        updated.dateTo = '';
      } else {
        if (params.has('year')) updated.year = params.get('year') || '';
        if (params.has('month')) updated.month = params.get('month') || '';
        if (params.has('day')) updated.day = params.get('day') || '';
        if (params.has('weekIndex')) {
          const raw = params.get('weekIndex');
          updated.weekIndex = raw !== null && raw !== '' ? Number(raw) : undefined;
        }
        if (params.has('weekStart')) updated.weekStart = params.get('weekStart') || '';
        if (params.has('dateFrom')) updated.dateFrom = params.get('dateFrom') || '';
        if (params.has('dateTo')) updated.dateTo = params.get('dateTo') || '';
      }

      return updated;
    });
  }, [searchString, setTaskFilters]);

  return (
    <div className="page-layout">
      <Header filters={taskFilters} onTaskCreated={handleTaskCreated} />

      <div className="page-scroll scroll-area">
      <main className="page-content">
        <div className="page-header">
          <div>
            <h1>Tasks</h1>
            <p>View, manage, and follow up on your tasks.</p>
          </div>
        </div>

        <section>
          <TaskScopeNav
            filters={taskFilters}
            onFiltersChange={handleTaskFiltersChange}
            availableYears={availableYears}
            totalTasks={totalCountState.total}
            totalTasksLoading={totalCountState.loading}
          />
        </section>

        <section style={{ flex: 1, minHeight: 0 }}>
          <TaskTable
            filters={taskFilters}
            onFiltersChange={handleTaskFiltersChange}
            refreshKey={refreshKey}
            onTotalCountChange={handleTotalCountChange}
            openTaskId={openTaskId}
            onOpenTaskHandled={handleOpenTaskHandled}
          />
        </section>
      </main>
      </div>
    </div>
  );
}

export default function TasksPage() {
  return (
    <Suspense fallback={null}>
      <TasksPageContent />
    </Suspense>
  );
}
