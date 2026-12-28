'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TaskFilters, Priority, WorkStatus } from '@/types/task';
import { X, ArrowUp, ArrowDown, AlertTriangle } from 'lucide-react';
import { getGivenBySuggestions } from '@/lib/normalizeGivenBy';
import { useGivenByOptions } from '@/hooks/useGivenByOptions';
import { useAnimatedClose } from '@/hooks/useAnimatedPresence';

interface FilterSortPanelProps {
  filters: TaskFilters;
  onFiltersChange: (f: Partial<TaskFilters>) => void;
  onClose: () => void;
}

const PRIORITIES: Priority[] = ['High', 'Medium', 'Low'];
const STATUSES: WorkStatus[] = ['InProgress', 'Pending', 'Completed'];
const SORT_FIELDS = [
  { value: 'taskId', label: 'Task ID' },
  { value: 'date', label: 'Task Date' },
  { value: 'dueDate', label: 'Due Date' },
  { value: 'title', label: 'Title' },
  { value: 'priority', label: 'Priority' },
  { value: 'workStatus', label: 'Status' },
  { value: 'createdAt', label: 'Created At' },
];

export default function FilterSortPanel({ filters, onFiltersChange, onClose }: FilterSortPanelProps) {
  const [mounted, setMounted] = useState(false);
  const [local, setLocal] = useState({ ...filters });
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const givenByOptions = useGivenByOptions();

  const filterSuggestions = getGivenBySuggestions(local.givenBy, givenByOptions);

  const dateRangeError = useMemo(() => {
    if (local.dateFrom && local.dateTo && local.dateFrom > local.dateTo) {
      return 'Date From cannot be later than Date To.';
    }
    return null;
  }, [local.dateFrom, local.dateTo]);

  const isDirty = useMemo(() => {
    return (
      (local.priority || '') !== (filters.priority || '') ||
      (local.status || '') !== (filters.status || '') ||
      (local.givenBy || '') !== (filters.givenBy || '') ||
      (local.dateFrom || '') !== (filters.dateFrom || '') ||
      (local.dateTo || '') !== (filters.dateTo || '') ||
      (local.sort || 'taskId') !== (filters.sort || 'taskId') ||
      (local.order || 'desc') !== (filters.order || 'desc')
    );
  }, [local, filters]);

  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const showDiscardConfirmRef = useRef(showDiscardConfirm);
  showDiscardConfirmRef.current = showDiscardConfirm;
  const { isClosing, triggerClose } = useAnimatedClose(onClose, 200);
  const onCloseRef = useRef(triggerClose);
  onCloseRef.current = triggerClose;

  const requestClose = () => {
    if (isDirtyRef.current) {
      setShowDiscardConfirm(true);
      return;
    }
    onCloseRef.current();
  };

  useEffect(() => {
    setMounted(true);

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (showDiscardConfirmRef.current) {
          setShowDiscardConfirm(false);
        } else {
          requestClose();
        }
      }
    }

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  function apply() {
    if (dateRangeError) return;
    onFiltersChange({ ...local, page: 1 });
    triggerClose();
  }

  function reset() {
    const cleared: Partial<TaskFilters> = {
      status: '',
      priority: '',
      givenBy: '',
      dateFrom: '',
      dateTo: '',
      sort: 'taskId',
      order: 'desc',
      page: 1,
    };
    setLocal((p) => ({ ...p, ...cleared }));
    onFiltersChange(cleared);
    onClose();
  }

  if (!mounted || typeof document === 'undefined') return null;

  const activeCount = [
    local.status,
    local.priority,
    local.givenBy?.trim(),
    local.dateFrom,
    local.dateTo,
    (local.sort && local.sort !== 'taskId') || (local.order && local.order !== 'desc'),
  ].filter(Boolean).length;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="filter-sort-title"
      className="filter-sort-overlay animate-fade-in"
      data-closing={isClosing ? 'true' : 'false'}
    >
      {showDiscardConfirm && (
        <div
          className="app-dialog-overlay"
          style={{ zIndex: 10000 }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="discard-filter-changes-title"
        >
          <div
            className="app-dialog-box animate-slide-up"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 400 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-danger" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-danger">
                  <AlertTriangle style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                    Warning
                  </div>
                  <h3 id="discard-filter-changes-title" className="app-dialog-title">
                    Discard filter changes?
                  </h3>
                </div>
              </div>
              <button
                type="button"
                className="app-dialog-close-btn"
                onClick={() => setShowDiscardConfirm(false)}
                aria-label="Close dialog"
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p className="app-dialog-desc unselectable" style={{ cursor: 'default', marginBottom: 0 }}>
                You have unapplied filter changes. Closing now will discard them.
              </p>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => setShowDiscardConfirm(false)}
              >
                Keep Editing
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-danger"
                onClick={() => {
                  setShowDiscardConfirm(false);
                  onCloseRef.current();
                }}
              >
                Discard Changes
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="filter-sort-drawer animate-slide-left" data-closing={isClosing ? 'true' : 'false'}>
        <div className="filter-sort-header">
          <h3 id="filter-sort-title" className="filter-sort-title">
            Filter & Sort
            {activeCount > 0 && (
              <span className="task-toolbar-badge" title={`${activeCount} active filter${activeCount > 1 ? 's' : ''}`}>
                {activeCount}
              </span>
            )}
          </h3>
          <button
            type="button"
            onClick={requestClose}
            className="new-task-close-btn"
            aria-label="Close filters"
            title="Close"
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <div className="filter-sort-body scroll-area">
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <label className="label" style={{ margin: 0 }}>Priority</label>
            </div>
            <div className="filter-sort-btn-grid">
              {PRIORITIES.map((p) => {
                const isActive = local.priority === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setLocal((l) => ({ ...l, priority: l.priority === p ? '' : p }))}
                    className={`filter-sort-chip ${isActive ? 'active' : ''}`}
                    aria-pressed={isActive}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <label className="label" style={{ margin: 0 }}>Work Status</label>
            </div>
            <div className="filter-sort-btn-grid">
              {STATUSES.map((s) => {
                const isActive = local.status === s;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setLocal((l) => ({ ...l, status: l.status === s ? '' : s }))}
                    className={`filter-sort-chip ${isActive ? 'active' : ''}`}
                    aria-pressed={isActive}
                  >
                    {s}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <label className="label" htmlFor="filter-given-by" style={{ margin: 0 }}>Given By</label>
              {local.givenBy && local.givenBy.trim() && (
                <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Active</span>
              )}
            </div>
            <div style={{ position: 'relative' }}>
              <input
                id="filter-given-by"
                className="input hide-datalist-arrow"
                type="text"
                list="filter-given-by-options"
                autoComplete="off"
                spellCheck={false}
                placeholder="Filter by assigned person"
                value={local.givenBy || ''}
                onChange={(e) => setLocal((l) => ({ ...l, givenBy: e.target.value }))}
                style={{
                  height: '44px',
                  ...(local.givenBy && local.givenBy.trim() ? {
                    borderColor: 'var(--accent)',
                    boxShadow: 'var(--box-shadow-neon-sm)',
                  } : {}),
                  paddingRight: local.givenBy ? 34 : undefined,
                }}
              />
              {local.givenBy && (
                <button
                  type="button"
                  onClick={() => setLocal((l) => ({ ...l, givenBy: '' }))}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: 4,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  aria-label="Clear assigned person filter"
                >
                  <X style={{ width: 14, height: 14 }} />
                </button>
              )}
            </div>
            <datalist id="filter-given-by-options">
              {filterSuggestions.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          </div>

          <div className="filter-sort-date-grid">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label className="label" htmlFor="filter-date-from" style={{ margin: 0 }}>Date From</label>
                {local.dateFrom && (
                  <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Active</span>
                )}
              </div>
              <input
                id="filter-date-from"
                className="input"
                type="date"
                value={local.dateFrom || ''}
                onChange={(e) => setLocal((l) => ({ ...l, dateFrom: e.target.value }))}
                style={{
                  height: '44px',
                  ...(dateRangeError ? {
                    borderColor: 'var(--high)',
                  } : local.dateFrom ? {
                    borderColor: 'var(--accent)',
                    boxShadow: 'var(--box-shadow-neon-sm)',
                  } : {}),
                }}
              />
            </div>
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label className="label" htmlFor="filter-date-to" style={{ margin: 0 }}>Date To</label>
                {local.dateTo && (
                  <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Active</span>
                )}
              </div>
              <input
                id="filter-date-to"
                className="input"
                type="date"
                value={local.dateTo || ''}
                onChange={(e) => setLocal((l) => ({ ...l, dateTo: e.target.value }))}
                style={{
                  height: '44px',
                  ...(dateRangeError ? {
                    borderColor: 'var(--high)',
                  } : local.dateTo ? {
                    borderColor: 'var(--accent)',
                    boxShadow: 'var(--box-shadow-neon-sm)',
                  } : {}),
                }}
              />
            </div>
            {dateRangeError && (
              <div
                role="alert"
                style={{
                  gridColumn: '1 / -1',
                  padding: '8px 10px',
                  background: 'var(--high-bg)',
                  border: '1px solid rgba(239, 68, 68, 0.35)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--high)',
                  fontSize: 12,
                  fontWeight: 600,
                }}
              >
                {dateRangeError}
              </div>
            )}
          </div>

          <div className="filter-sort-controls-grid">
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label className="label" htmlFor="filter-sort-field" style={{ margin: 0 }}>Sort By</label>
                {local.sort && local.sort !== 'taskId' && (
                  <span style={{ fontSize: 10, color: 'var(--accent)', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.04em' }}>Active</span>
                )}
              </div>
              <select
                id="filter-sort-field"
                className="input"
                value={local.sort || 'taskId'}
                onChange={(e) => setLocal((l) => ({ ...l, sort: e.target.value }))}
                style={{
                  height: '44px',
                  borderColor: local.sort && local.sort !== 'taskId' ? 'var(--accent)' : 'var(--border)',
                  boxShadow: local.sort && local.sort !== 'taskId' ? 'var(--box-shadow-neon-sm)' : undefined,
                  color: local.sort && local.sort !== 'taskId' ? 'var(--accent)' : 'var(--text-primary)',
                  fontWeight: local.sort && local.sort !== 'taskId' ? 700 : 400,
                }}
              >
                {SORT_FIELDS.map((f) => (
                  <option key={f.value} value={f.value}>{f.label}</option>
                ))}
              </select>
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: 8 }}>
                <label className="label" style={{ margin: 0 }}>Order</label>
              </div>
              <button
                type="button"
                className={`btn ${local.order === 'asc' ? 'btn-primary' : 'btn-ghost'}`}
                style={{
                  width: '100%',
                  height: '44px',
                  padding: '0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  boxShadow: local.order === 'asc' ? 'none' : 'var(--box-shadow-brutalist-sm)',
                  transform: local.order === 'asc' ? 'translate(2px, 2px)' : 'none',
                  transition: 'all 0.1s',
                }}
                onClick={() => setLocal((l) => ({ ...l, order: l.order === 'asc' ? 'desc' : 'asc' }))}
                title={`Order is ${local.order === 'asc' ? 'Ascending' : 'Descending'}. Click to toggle.`}
                aria-label={`Toggle order. Currently ${local.order === 'asc' ? 'Ascending' : 'Descending'}`}
              >
                {local.order === 'asc' ? <ArrowUp style={{ width: 14, height: 14, strokeWidth: 3 }} /> : <ArrowDown style={{ width: 14, height: 14, strokeWidth: 3 }} />}
                {local.order === 'asc' ? 'Asc' : 'Desc'}
              </button>
            </div>
          </div>
        </div>

        <div className="filter-sort-footer">
          <button
            type="button"
            className="btn btn-ghost"
            style={{ flex: 1, height: '44px', justifyContent: 'center' }}
            onClick={reset}
          >
            Reset
          </button>
          <button
            type="button"
            className="btn btn-primary"
            style={{
              flex: 2,
              height: '44px',
              justifyContent: 'center',
              ...(dateRangeError ? { opacity: 0.45, cursor: 'not-allowed' } : {}),
            }}
            onClick={apply}
            disabled={Boolean(dateRangeError)}
            title={dateRangeError || undefined}
          >
            {activeCount > 0 ? `Apply Filters (${activeCount})` : 'Apply Filters'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
