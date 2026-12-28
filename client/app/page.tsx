'use client';
import { useTaskContext } from '@/context/TaskContext';
import Header from '@/components/layout/Header';
import SummaryCards from '@/components/dashboard/SummaryCards';
import DashboardScopeBar from '@/components/dashboard/DashboardScopeBar';
import TaskTable from '@/components/tasks/TaskTable';

export default function DashboardPage() {
  const {
    filters,
    handleFiltersChange,
    summary,
    summaryLoading,
    summaryHasLoaded,
    summaryError,
    summaryErrorKind,
    retrySummary,
    filtersHydrated,
    handleTaskCreated,
    availableYears,
    handleStatusClick,
    handleSecondaryFilterClick,
    refreshKey,
  } = useTaskContext();

  const isSummaryInitialLoading = !filtersHydrated || (summaryLoading && !summaryHasLoaded);

  const activeSecondary = filters.overdueOnly === 'true' ? 'overdue' : filters.escalatedOnly === 'true' ? 'escalated' : '';

  const activeFilterSuffix =
    filters.status ? `(${filters.status})` :
    filters.overdueOnly === 'true' ? '(Overdue Follow-Ups)' :
    filters.escalatedOnly === 'true' ? '(Escalated Tasks)' : '';

  return (
    <div className="page-layout">
      <Header filters={filters} onTaskCreated={handleTaskCreated} />

      <div className="page-scroll scroll-area">
      <main className="page-content">
        <div className="page-header">
          <div>
            <h1>Dashboard</h1>
            <p>Task overview and quick filters.</p>
          </div>
        </div>

        <section aria-label="Time scope filters">
          <DashboardScopeBar
            filters={filters}
            onFiltersChange={handleFiltersChange}
            availableYears={availableYears}
            onRefresh={handleTaskCreated}
            isRefreshing={summaryLoading}
            totalTasks={summaryHasLoaded ? summary.total : undefined}
            totalTasksLoading={isSummaryInitialLoading}
          />
        </section>

        <section aria-label="Task summary metrics">
          <SummaryCards
            summary={summary}
            loading={summaryLoading || !filtersHydrated}
            hasLoaded={summaryHasLoaded}
            error={summaryError}
            errorKind={summaryErrorKind}
            onRetry={retrySummary}
            activeStatus={filters.status || ''}
            onStatusClick={handleStatusClick}
            activeSecondaryFilter={activeSecondary}
            onSecondaryFilterClick={handleSecondaryFilterClick}
          />
        </section>

        <section aria-label="Tasks overview" style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBlockEnd: 16 }}>
            <h2 style={{ fontSize: 16, fontWeight: 600, margin: 0, color: 'var(--text-primary)' }}>
              Tasks Overview {activeFilterSuffix}
            </h2>
          </div>

          <TaskTable
            filters={filters}
            onFiltersChange={handleFiltersChange}
            refreshKey={refreshKey}
            isDashboard={true}
          />
        </section>
      </main>
      </div>
    </div>
  );
}
