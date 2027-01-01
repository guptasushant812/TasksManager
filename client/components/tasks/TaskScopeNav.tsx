'use client';
import { useState, useRef, useEffect, useMemo } from 'react';
import { TaskFilters } from '@/types/task';
import {
  SHORT_MONTHS,
  getWeeksInMonth,
  toIsoDate,
  formatDate,
  formatWeekRange,
  getDayName,
  getShortDayName,
} from '@/lib/dates';
import { Calendar, ChevronDown, Check, ArrowRight, RotateCw } from 'lucide-react';

interface ScopeDropdownOption {
  value: string;
  label: string;
}

interface ScopeDropdownProps {
  value: string;
  placeholder: string;
  options: ScopeDropdownOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  className?: string;
  style?: React.CSSProperties;
  disabled?: boolean;
}

function ScopeDropdown({
  value,
  placeholder,
  options,
  onChange,
  ariaLabel,
  className = '',
  style,
  disabled = false,
}: ScopeDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = options.find((opt) => opt.value === value);
  const displayText = selectedOption ? selectedOption.label : placeholder;

  useEffect(() => {
    if (disabled && isOpen) {
      setIsOpen(false);
    }
  }, [disabled, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]') || []);
    if (items.length === 0) return;
    const currentIndex = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      items[(currentIndex + 1) % items.length]?.focus();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      items[(currentIndex - 1 + items.length) % items.length]?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      items[items.length - 1]?.focus();
    }
  };

  return (
    <div ref={containerRef} className={`scope-dropdown-wrapper ${className}`} style={style}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!disabled) setIsOpen(!isOpen);
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && !isOpen) {
            e.preventDefault();
            setIsOpen(true);
            requestAnimationFrame(() => {
              const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="option"]');
              first?.focus();
            });
          }
        }}
        className={`scope-dropdown-trigger ${isOpen ? 'active' : ''} ${Boolean(value) && !disabled ? 'is-filtered' : ''} ${disabled ? 'disabled' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        style={disabled ? {
          opacity: 0.55,
          cursor: 'not-allowed',
          background: 'rgba(255, 255, 255, 0.04)',
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        } : undefined}
        title={disabled ? "Month & Year filters are locked in this preset mode" : undefined}
      >
        <span className="scope-dropdown-selected-text">{displayText}</span>
        <ChevronDown
          className="scope-dropdown-chevron"
          style={{
            transform: isOpen ? 'rotate(180deg)' : 'rotate(0deg)',
            opacity: disabled ? 0.35 : 1,
          }}
        />
      </button>

      {isOpen && !disabled && (
        <div ref={menuRef} className="scope-dropdown-menu" role="listbox" aria-label={ariaLabel} onKeyDown={handleMenuKeyDown}>
          <button
            type="button"
            role="option"
            aria-selected={!value}
            onClick={() => {
              onChange('');
              setIsOpen(false);
              triggerRef.current?.focus();
            }}
            className={`scope-dropdown-item ${!value ? 'active' : ''}`}
          >
            <span>{placeholder}</span>
            {!value && <Check style={{ width: 12, height: 12 }} />}
          </button>
          {options.map((opt) => {
            const isSelected = value === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                  triggerRef.current?.focus();
                }}
                className={`scope-dropdown-item ${isSelected ? 'active' : ''}`}
              >
                <span>{opt.label}</span>
                {isSelected && <Check style={{ width: 12, height: 12 }} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface TaskScopeNavProps {
  filters: TaskFilters;
  onFiltersChange: (partial: Partial<TaskFilters>) => void;
  availableYears: number[];
  entityName?: string;
  onRefresh?: () => void | Promise<void>;
  isRefreshing?: boolean;
  totalTasks?: number;
  totalTasksLoading?: boolean;
}

export default function TaskScopeNav({
  filters,
  onFiltersChange,
  availableYears,
  entityName = 'tasks',
  onRefresh,
  isRefreshing = false,
  totalTasks,
  totalTasksLoading = false,
}: TaskScopeNavProps) {
  const [internalRefreshing, setInternalRefreshing] = useState(false);

  const handleSyncClick = async () => {
    if (isSpinning) return;
    setInternalRefreshing(true);
    try {
      if (onRefresh) {
        await onRefresh();
      }
    } finally {
      setTimeout(() => {
        setInternalRefreshing(false);
      }, 600);
    }
  };

  const isSpinning = isRefreshing || internalRefreshing;

  const today = new Date();
  const currentYearStr = today.getFullYear().toString();
  const currentMonthStr = (today.getMonth() + 1).toString();
  const todayIso = toIsoDate(today);
  const todayDayName = getDayName(today);
  const todayFormattedDate = formatDate(today);

  const isToday =
    filters.day === todayIso &&
    !filters.weekStart &&
    !filters.dateFrom &&
    !filters.dateTo;

  const isCurrentMonth =
    !isToday &&
    filters.year === currentYearStr &&
    filters.month === currentMonthStr;

  const isAllTime = !isToday && !isCurrentMonth;

  const isDropdownDisabled = isToday || isCurrentMonth;

  const isDefaultState =
    filters.year === currentYearStr &&
    filters.month === currentMonthStr &&
    !filters.day &&
    !filters.weekIndex &&
    !filters.weekStart &&
    !filters.dateFrom &&
    !filters.dateTo &&
    !filters.status &&
    !filters.priority &&
    !filters.givenBy?.trim() &&
    !filters.search?.trim() &&
    filters.overdueOnly !== 'true' &&
    filters.escalatedOnly !== 'true' &&
    (!filters.sort || filters.sort === 'taskId') &&
    (!filters.order || filters.order === 'desc');

  const formattedActiveDay = filters.day
    ? (!Number.isNaN(new Date(filters.day).getTime()) ? formatDate(filters.day) : filters.day)
    : '';

  const weeks = useMemo(() => {
    if (!filters.year || !filters.month) return [];
    return getWeeksInMonth(parseInt(filters.year, 10), parseInt(filters.month, 10));
  }, [filters.year, filters.month]);

  const selectedWeek = weeks.find((w) => w.index === filters.weekIndex);

  const currentMonthWeeks = useMemo(() => {
    return getWeeksInMonth(today.getFullYear(), today.getMonth() + 1);
  }, []);

  const todayWeek = useMemo(() => {
    return currentMonthWeeks.find((w) => w.days.some((d) => toIsoDate(d) === todayIso));
  }, [currentMonthWeeks, todayIso]);

  const handleSelectToday = () => {
    onFiltersChange({
      year: currentYearStr,
      month: currentMonthStr,
      weekIndex: undefined,
      weekStart: undefined,
      day: todayIso,
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  };

  const handleSelectThisMonth = () => {
    onFiltersChange({
      year: currentYearStr,
      month: currentMonthStr,
      weekIndex: undefined,
      weekStart: undefined,
      day: '',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  };

  const handleSelectAllTime = () => {
    onFiltersChange({
      year: '',
      month: '',
      weekIndex: undefined,
      weekStart: undefined,
      day: '',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  };

  const handleMonthChange = (val: string) => {
    onFiltersChange({
      month: val,
      year: filters.year || '',
      weekIndex: undefined,
      weekStart: undefined,
      day: '',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  };

  const handleYearChange = (val: string) => {
    onFiltersChange({
      year: val,
      month: filters.month || '',
      weekIndex: undefined,
      weekStart: undefined,
      day: '',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  };

  const handleReset = () => {
    onFiltersChange({
      year: currentYearStr,
      month: currentMonthStr,
      weekIndex: undefined,
      weekStart: undefined,
      day: '',
      dateFrom: '',
      dateTo: '',
      status: '',
      priority: '',
      givenBy: '',
      search: '',
      overdueOnly: undefined,
      escalatedOnly: undefined,
      sort: 'taskId',
      order: 'desc',
      page: 1,
    });
  };

  const handleClearTimeFilters = () => {
    onFiltersChange({
      year: '',
      month: '',
      weekIndex: undefined,
      weekStart: undefined,
      day: '',
      dateFrom: '',
      dateTo: '',
      page: 1,
    });
  };

  const handleWeekSelect = (index: number, start: Date, end: Date) => {
    const isSelected = filters.weekIndex === index;
    onFiltersChange({
      weekIndex: isSelected ? undefined : index,
      dateFrom: isSelected ? '' : toIsoDate(start),
      dateTo: isSelected ? '' : toIsoDate(end),
      day: '',
      page: 1,
    });
  };

  const handleDaySelect = (iso: string) => {
    const isSelected = filters.day === iso;
    onFiltersChange({
      day: isSelected ? '' : iso,
      dateFrom: isSelected && selectedWeek ? toIsoDate(selectedWeek.start) : '',
      dateTo: isSelected && selectedWeek ? toIsoDate(selectedWeek.end) : '',
      page: 1,
    });
  };

  const monthOptions: ScopeDropdownOption[] = SHORT_MONTHS.map((name, idx) => ({
    value: String(idx + 1),
    label: name,
  }));

  const yearOptions: ScopeDropdownOption[] = [...availableYears]
    .sort((a, b) => b - a)
    .map((y) => ({
      value: String(y),
      label: String(y),
    }));

  const renderTotalTasks = () => {
    if (totalTasks === undefined) return null;
    return (
      <span
        data-testid="scope-total-tasks"
        className={`scope-total-tasks${totalTasksLoading ? ' is-loading' : ''}`}
      >
        <span className="scope-total-label">Total Tasks:</span>
        <span className="scope-total-value">{totalTasks}</span>
      </span>
    );
  };

  return (
    <div className="task-scope-nav-container" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="dashboard-scope-container">
        <div className="dashboard-scope-bar">
          <div className="scope-bar-left">
            <div className="scope-bar-label">
              <Calendar className="scope-bar-icon" />
              <span className="scope-bar-label-text">
                TIME SCOPE:
              </span>
            </div>

            <div className="scope-toggle-group" role="group" aria-label="Time scope preset">
              <button
                type="button"
                onClick={handleSelectToday}
                className={`scope-toggle-btn brutalist-hover ${isToday ? 'active' : ''}`}
              >
                Today
              </button>

              <button
                type="button"
                onClick={handleSelectThisMonth}
                className={`scope-toggle-btn brutalist-hover ${isCurrentMonth ? 'active' : ''}`}
              >
                This Month
              </button>

              <button
                type="button"
                onClick={handleSelectAllTime}
                className={`scope-toggle-btn brutalist-hover ${isAllTime ? 'active' : ''}`}
              >
                All Time
              </button>
            </div>

            <div className="scope-selects-group">
              <ScopeDropdown
                value={filters.month || ''}
                placeholder="All Months"
                options={monthOptions}
                onChange={handleMonthChange}
                ariaLabel="Filter by month"
                className="scope-dropdown-month"
                style={{ minWidth: 104 }}
                disabled={isDropdownDisabled}
              />

              <ScopeDropdown
                value={filters.year || ''}
                placeholder="All Years"
                options={yearOptions}
                onChange={handleYearChange}
                ariaLabel="Filter by year"
                className="scope-dropdown-year"
                style={{ minWidth: 96 }}
                disabled={isDropdownDisabled}
              />
            </div>
          </div>

          <div className="scope-bar-right">
            <button
              type="button"
              onClick={handleReset}
              disabled={isDefaultState}
              aria-disabled={isDefaultState}
              title={isDefaultState ? 'Filters are already at default' : 'Reset all filters to default'}
              className="scope-btn-reset"
            >
              Reset
            </button>

            {onRefresh && (
              <button
                type="button"
                onClick={handleSyncClick}
                disabled={isSpinning}
                aria-busy={isSpinning}
                aria-label={isSpinning ? 'Syncing tasks' : 'Sync tasks'}
                className="scope-btn-sync brutalist-hover"
                title="Refresh task metrics"
              >
                <RotateCw
                  className={`scope-sync-icon ${isSpinning ? 'animate-spin' : ''}`}
                />
                <span>Sync</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {isToday && (
        <div
          className="animate-slide-down card"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '10px 16px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--box-shadow-brutalist-sm)',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <Calendar
              style={{
                width: 15,
                height: 15,
                color: 'var(--text-muted)',
                flexShrink: 0,
              }}
            />

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', fontSize: 13 }}>
              <span style={{ fontWeight: 800, color: 'var(--text-primary)' }}>
                Today
              </span>
              <span style={{ color: 'var(--text-muted)', opacity: 0.5 }}>•</span>
              <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>
                {todayDayName}, {todayFormattedDate}
              </span>
              {todayWeek && (
                <>
                  <span style={{ color: 'var(--text-muted)', opacity: 0.5 }}>•</span>
                  <span style={{ color: 'var(--text-secondary)', fontWeight: 600, fontSize: 12 }}>
                    Week {todayWeek.index}
                  </span>
                </>
              )}
              <span style={{ color: 'var(--text-muted)', opacity: 0.5 }}>•</span>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--text-muted)', fontSize: 12 }}>
                <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
                Showing today&apos;s {entityName} only
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', fontSize: 12 }}>
            {renderTotalTasks()}
            {totalTasks !== undefined && <span className="scope-active-divider" aria-hidden="true" />}
            <button
              type="button"
              onClick={handleSelectThisMonth}
              className="brutalist-hover"
              style={{
                background: 'var(--bg-hover)',
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm)',
                color: 'var(--text-secondary)',
                fontSize: 12,
                fontWeight: 700,
                padding: '4px 10px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                transition: 'all 0.15s ease',
              }}
              title="Switch to This Month to view weekly filters"
            >
              <span>View This Month</span>
              <ArrowRight style={{ width: 12, height: 12 }} />
            </button>
          </div>
        </div>
      )}

      {!isToday && filters.month && (
        <div className="card animate-slide-down scope-weeks-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="scope-active-bar">
            <div className="scope-active-bar-left">
              <span className="scope-active-label">Active Range:</span>
              <span className="scope-active-value">
                {SHORT_MONTHS[parseInt(filters.month, 10) - 1]} {filters.year || '(All Years)'}
              </span>
              {selectedWeek && (
                <span className="scope-active-sub">
                  · Week {selectedWeek.index} ({formatWeekRange(selectedWeek.start, selectedWeek.end)})
                </span>
              )}
              {formattedActiveDay && (
                <span className="scope-active-sub scope-active-day">
                  · Day: {formattedActiveDay}
                </span>
              )}
            </div>

            <div className="scope-active-bar-right">
              {renderTotalTasks()}
              {totalTasks !== undefined && <span className="scope-active-divider" aria-hidden="true" />}
              <button
                type="button"
                onClick={handleClearTimeFilters}
                className="scope-clear-btn"
              >
                <span>Clear Time Filters</span>
                <span className="scope-clear-btn-icon" aria-hidden="true">✕</span>
              </button>
            </div>
          </div>

          {weeks.length > 0 && (
            <>
              <div className="scope-weeks-header">
                <span className="scope-weeks-title">
                  Select a Week (Optional)
                </span>
              </div>

              <div className="scope-weeks-grid">
                {weeks.map((week) => {
                  const isSelected = filters.weekIndex === week.index;
                  const dateRange = `${formatDate(week.start)} – ${formatDate(week.end)}`;
                  const conciseRange = formatWeekRange(week.start, week.end);

                  return (
                    <button
                      key={week.index}
                      type="button"
                      className={`scope-week-btn brutalist-hover ${isSelected ? 'active' : ''}`}
                      onClick={() => handleWeekSelect(week.index, week.start, week.end)}
                      aria-pressed={isSelected}
                    >
                      <span className="scope-week-label">Week {week.index}</span>
                      <span className="scope-week-dates scope-week-dates-full">{dateRange}</span>
                      <span className="scope-week-dates scope-week-dates-compact">{conciseRange}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {selectedWeek && (
            <div className="scope-days-section animate-slide-down">
              <div className="scope-days-grid">
                {selectedWeek.days.map((day) => {
                  const iso = toIsoDate(day);
                  const isSelected = filters.day === iso;
                  const dayNum = day.getDate();
                  const dayName = getShortDayName(day);

                  return (
                    <button
                      key={iso}
                      type="button"
                      className={`scope-day-btn brutalist-hover ${isSelected ? 'active' : ''}`}
                      onClick={() => handleDaySelect(iso)}
                      aria-pressed={isSelected}
                    >
                      <span className="scope-day-name">{dayName}</span>
                      <span className="scope-day-num">{dayNum}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {!isToday && !filters.month && (
        <div className="card animate-slide-down scope-weeks-card" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="scope-active-bar scope-active-bar--standalone">
            <div className="scope-active-bar-left">
              <span className="scope-active-label">Active Range:</span>
              <span className="scope-active-value">
                {filters.year ? `All Months ${filters.year}` : 'All Time'}
              </span>
            </div>

            <div className="scope-active-bar-right">
              {renderTotalTasks()}
              {totalTasks !== undefined && <span className="scope-active-divider" aria-hidden="true" />}
              {filters.year ? (
                <button
                  type="button"
                  onClick={handleClearTimeFilters}
                  className="scope-clear-btn"
                >
                  <span>Clear Time Filters</span>
                  <span className="scope-clear-btn-icon" aria-hidden="true">✕</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSelectThisMonth}
                  className="scope-clear-btn"
                  title="Switch to This Month to view weekly filters"
                >
                  <span>View This Month</span>
                  <ArrowRight style={{ width: 12, height: 12 }} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}




    </div>
  );
}
