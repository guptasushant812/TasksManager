'use client';
import { Suspense, useState, useCallback, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import Header from '@/components/layout/Header';
import FollowUpWorkspace from '@/components/follow-ups/FollowUpWorkspace';
import TaskScopeNav from '@/components/tasks/TaskScopeNav';
import { useTaskContext } from '@/context/TaskContext';
import { TaskFilters, WorkStatus } from '@/types/task';
import { getSavedFiltersForSession, saveFiltersForSession } from '@/lib/appResumeState';

function FollowUpsPageContent() {
  const searchParams = useSearchParams();
  const { handleTaskCreated, refreshKey, availableYears } = useTaskContext();

  const today = new Date();
  const [localFilters, setLocalFilters] = useState<TaskFilters>({
    year: today.getFullYear().toString(),
    month: (today.getMonth() + 1).toString(),
    hasFollowUps: 'true',
    page: 1,
    limit: 15,
    sort: 'taskId',
    order: 'desc',
  });

  const searchString = searchParams.toString();
  const [filtersHydrated, setFiltersHydrated] = useState(false);

  useEffect(() => {
    if (!searchString) {
      const saved = getSavedFiltersForSession('followUps');
      if (saved) {
        setLocalFilters(saved);
      }
    }
    setFiltersHydrated(true);
  }, [searchString]);

  useEffect(() => {
    if (!filtersHydrated) return;
    saveFiltersForSession('followUps', localFilters);
  }, [filtersHydrated, localFilters]);

  useEffect(() => {
    if (!searchString) return;
    const params = new URLSearchParams(searchString);

    setLocalFilters((prev) => {
      const isOverdueOnly = params.get('overdueOnly') === 'true';
      const updated: TaskFilters = {
        ...prev,
        page: 1,
        hasFollowUps: isOverdueOnly ? undefined : 'true',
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
        if (params.has('weekIndex')) updated.weekIndex = Number(params.get('weekIndex'));
        if (params.has('weekStart')) updated.weekStart = params.get('weekStart') || '';
        if (params.has('dateFrom')) updated.dateFrom = params.get('dateFrom') || '';
        if (params.has('dateTo')) updated.dateTo = params.get('dateTo') || '';
      }

      if (params.has('status')) updated.status = (params.get('status') as WorkStatus) || '';
      if (params.has('priority')) updated.priority = (params.get('priority') as TaskFilters['priority']) || '';
      if (params.has('overdueOnly')) updated.overdueOnly = params.get('overdueOnly') || '';
      if (params.has('escalatedOnly')) updated.escalatedOnly = params.get('escalatedOnly') || '';
      if (params.has('search')) updated.search = params.get('search') || '';
      if (params.has('givenBy')) updated.givenBy = params.get('givenBy') || '';
      if (params.has('sort')) updated.sort = params.get('sort') || 'taskId';
      if (params.has('order')) updated.order = (params.get('order') as 'asc' | 'desc') || 'desc';

      return updated;
    });
  }, [searchString]);

  const [totalCountState, setTotalCountState] = useState<{ total?: number; loading: boolean }>({
    total: undefined,
    loading: true,
  });

  const handleTotalCountChange = useCallback((total: number | undefined, loading: boolean) => {
    setTotalCountState({ total, loading });
  }, []);

  const handleFiltersChange = useCallback((partial: Partial<TaskFilters>) => {
    setLocalFilters((prev) => ({ ...prev, ...partial }));
  }, []);

  return (
    <div className="page-layout">
      <Header filters={localFilters} onTaskCreated={handleTaskCreated} />

      <div className="page-scroll scroll-area">
      <main className="page-content">
        <div className="page-header" style={{ marginBottom: 16 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 900, letterSpacing: '-0.02em', margin: 0 }}>
              Follow-Up Workspace
            </h1>
            <p style={{ margin: '4px 0 0', color: 'var(--text-secondary)', fontSize: 13 }}>
              Manage communication timelines, contact responses, and pending next actions.
            </p>
          </div>
        </div>

        <section style={{ marginBottom: 16 }}>
          <TaskScopeNav
            filters={localFilters}
            onFiltersChange={handleFiltersChange}
            availableYears={availableYears}
            entityName="follow-ups"
            totalTasks={totalCountState.total}
            totalTasksLoading={totalCountState.loading}
          />
        </section>

        <section style={{ flex: 1, minHeight: 0 }}>
          <FollowUpWorkspace
            filters={localFilters}
            onFiltersChange={handleFiltersChange}
            refreshKey={refreshKey}
            filtersReady={filtersHydrated}
            onTotalCountChange={handleTotalCountChange}
          />
        </section>
      </main>
      </div>
    </div>
  );
}

export default function FollowUpsPage() {
  return (
    <Suspense fallback={null}>
      <FollowUpsPageContent />
    </Suspense>
  );
}
