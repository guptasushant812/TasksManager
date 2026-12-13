'use client';

// Shared form fields for manual, edit, and AI preview forms.
import { useState, useEffect } from 'react';
import { Priority, WorkStatus } from '@/types/task';
import { Plus } from 'lucide-react';
import AutoResizeTextarea from '@/components/ui/AutoResizeTextarea';
import { normalizeGivenBy, getGivenBySuggestions } from '@/lib/normalizeGivenBy';
import { useGivenByOptions } from '@/hooks/useGivenByOptions';

const PRIORITIES: Priority[] = ['High', 'Medium', 'Low'];
const STATUSES: WorkStatus[] = ['InProgress', 'Pending', 'Completed'];
const PRIORITY_CONFIG: Record<Priority, {
  color: string;
  bgActive: string;
  borderActive: string;
  bgInactive: string;
  borderInactive: string;
  textInactive: string;
}> = {
  High: {
    color: '#ff4d6d',
    bgActive: 'rgba(255, 77, 109, 0.16)',
    borderActive: 'rgba(255, 77, 109, 0.55)',
    bgInactive: 'rgba(255, 77, 109, 0.04)',
    borderInactive: 'rgba(255, 77, 109, 0.2)',
    textInactive: 'rgba(255, 77, 109, 0.65)',
  },
  Medium: {
    color: '#a78bfa',
    bgActive: 'rgba(167, 139, 250, 0.16)',
    borderActive: 'rgba(167, 139, 250, 0.55)',
    bgInactive: 'rgba(167, 139, 250, 0.04)',
    borderInactive: 'rgba(167, 139, 250, 0.2)',
    textInactive: 'rgba(167, 139, 250, 0.65)',
  },
  Low: {
    color: '#38bdf8',
    bgActive: 'rgba(56, 189, 248, 0.16)',
    borderActive: 'rgba(56, 189, 248, 0.55)',
    bgInactive: 'rgba(56, 189, 248, 0.04)',
    borderInactive: 'rgba(56, 189, 248, 0.2)',
    textInactive: 'rgba(56, 189, 248, 0.65)',
  },
};

interface FormData {
  title: string;
  description: string;
  givenBy: string;
  contactPerson: string;
  priority: Priority | '';
  workStatus: WorkStatus | '';
  reason: string;
  remarks: string;
  inProgressReason?: string;
  pendingReason?: string;
  completedRemarks?: string;
  date: string;
  dueDate: string;
}

interface TaskFormFieldsProps {
  data: FormData;
  onChange: (field: string, value: string) => void;
  errors?: Record<string, string>;
}

export default function TaskFormFields({ data, onChange, errors = {} }: TaskFormFieldsProps) {
  const [localDueDateError, setLocalDueDateError] = useState<string | null>(null);

  const handleDueDateChange = (val: string) => {
    if (val && data.date && val < data.date) {
      setLocalDueDateError('Cannot be before task date');
      onChange('dueDate', '');
      return;
    }
    setLocalDueDateError(null);
    onChange('dueDate', val);
  };

  const handleDateChange = (val: string) => {
    onChange('date', val);
    if (val && data.dueDate && data.dueDate < val) {
      setLocalDueDateError('Cannot be before task date');
      onChange('dueDate', '');
    } else if (localDueDateError && (!data.dueDate || (val && data.dueDate >= val))) {
      setLocalDueDateError(null);
    }
  };

  const effectiveDueDateError = errors.dueDate || localDueDateError;

  const initialStatus = data.workStatus === 'Completed' || data.workStatus === 'InProgress' || data.workStatus === 'Pending' 
    ? data.workStatus 
    : 'Pending';
  const [activeReasonTab, setActiveReasonTab] = useState<WorkStatus>(initialStatus);

  // Sync active reason tab with current work status
  useEffect(() => {
    if (data.workStatus === 'InProgress' || data.workStatus === 'Pending' || data.workStatus === 'Completed') {
      setActiveReasonTab(data.workStatus);
    }
  }, [data.workStatus]);

  const givenByOptions = useGivenByOptions();

  const currentPending = data.pendingReason !== undefined 
    ? data.pendingReason 
    : (data.workStatus === 'Pending' ? data.reason : '');
  const currentInProgress = data.inProgressReason !== undefined 
    ? data.inProgressReason 
    : (data.workStatus === 'InProgress' ? data.reason : '');
  const currentCompleted = data.completedRemarks !== undefined 
    ? data.completedRemarks 
    : (data.workStatus === 'Completed' ? data.remarks : '');

  const hasExistingNotes = Boolean(
    (currentPending && currentPending.trim().length > 0) ||
    (currentInProgress && currentInProgress.trim().length > 0) ||
    (currentCompleted && currentCompleted.trim().length > 0) ||
    (data.reason && data.reason.trim().length > 0) ||
    (data.remarks && data.remarks.trim().length > 0)
  );

  const [isReasonsOpen, setIsReasonsOpen] = useState(hasExistingNotes);

  useEffect(() => {
    if (hasExistingNotes || data.workStatus === 'InProgress') {
      setIsReasonsOpen(true);
    }
  }, [hasExistingNotes, data.workStatus]);

  function handleStatusChange(status: WorkStatus | '') {
    if (data.workStatus === 'Pending' && data.pendingReason === undefined && data.reason) {
      onChange('pendingReason', data.reason);
    } else if (data.workStatus === 'InProgress' && data.inProgressReason === undefined && data.reason) {
      onChange('inProgressReason', data.reason);
    } else if (data.workStatus === 'Completed' && data.completedRemarks === undefined && data.remarks) {
      onChange('completedRemarks', data.remarks);
    }

    onChange('workStatus', status);

    if (status === 'InProgress' || status === 'Pending' || status === 'Completed') {
      setActiveReasonTab(status);
      if (status === 'InProgress') {
        const val = data.inProgressReason !== undefined ? data.inProgressReason : (data.workStatus === 'InProgress' ? data.reason : '');
        onChange('reason', val);
      } else if (status === 'Pending') {
        const val = data.pendingReason !== undefined ? data.pendingReason : (data.workStatus === 'Pending' ? data.reason : '');
        onChange('reason', val);
      } else if (status === 'Completed') {
        const val = data.completedRemarks !== undefined ? data.completedRemarks : (data.workStatus === 'Completed' ? data.remarks : '');
        onChange('remarks', val);
      }
    }
  }

  function handleReasonTabClick(status: WorkStatus) {
    setActiveReasonTab(status);
    if (data.workStatus !== status) {
      handleStatusChange(status);
    }
  }

  function handleReasonChange(status: WorkStatus, val: string) {
    if (status === 'Pending') {
      onChange('pendingReason', val);
      if (data.workStatus === 'Pending') {
        onChange('reason', val);
      }
    } else if (status === 'InProgress') {
      onChange('inProgressReason', val);
      if (data.workStatus === 'InProgress') {
        onChange('reason', val);
      }
    } else if (status === 'Completed') {
      onChange('completedRemarks', val);
      if (data.workStatus === 'Completed') {
        onChange('remarks', val);
      }
    }
  }

  const matchingSuggestions = getGivenBySuggestions(data.givenBy, givenByOptions);

  const hasMultipleNotes = (currentPending ? 1 : 0) + (currentInProgress ? 1 : 0) + (currentCompleted ? 1 : 0) > 1;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}>
      <div>
        <label className="label" htmlFor="field-title" style={{ marginBottom: 4 }}>Task Title *</label>
        <AutoResizeTextarea
          id="field-title"
          rows={1}
          placeholder="Enter a clear, concise task title"
          value={data.title}
          onChange={(e) => onChange('title', e.target.value)}
          minHeight={48}
          maxHeight={120}
          allowManualResize={false}
          style={{ borderColor: errors.title ? 'var(--high)' : undefined }}
        />
        {errors.title && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.title}</span>}
      </div>

      <div>
        <label className="label" htmlFor="field-description" style={{ marginBottom: 4 }}>Description *</label>
        <AutoResizeTextarea
          id="field-description"
          placeholder="Full task description — what needs to be done, references, etc."
          value={data.description}
          onChange={(e) => onChange('description', e.target.value)}
          minHeight={58}
          maxHeight={260}
          allowManualResize={true}
          style={{ borderColor: errors.description ? 'var(--high)' : undefined }}
        />
        {errors.description && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.description}</span>}
      </div>

      <div className="task-form-grid-2col">
        <div>
          <label className="label" htmlFor="field-givenBy" style={{ marginBottom: 4 }}>Given By *</label>
          <input
            id="field-givenBy"
            className="input hide-datalist-arrow"
            type="text"
            list="given-by-options"
            autoComplete="off"
            spellCheck={false}
            placeholder="Who assigned this task"
            value={data.givenBy}
            onChange={(e) => onChange('givenBy', e.target.value)}
            onBlur={() => {
              if (data.givenBy) {
                onChange('givenBy', normalizeGivenBy(data.givenBy));
              }
            }}
            style={{ borderColor: errors.givenBy ? 'var(--high)' : undefined }}
          />
          <datalist id="given-by-options">
            {matchingSuggestions.map((name) => (
              <option key={name} value={name} />
            ))}
          </datalist>
          {errors.givenBy && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.givenBy}</span>}
        </div>
        <div>
          <label className="label" htmlFor="field-contactPerson" style={{ marginBottom: 4 }}>Contact Person</label>
          <input
            id="field-contactPerson"
            className="input"
            type="text"
            placeholder="Person to follow up with"
            value={data.contactPerson}
            onChange={(e) => onChange('contactPerson', e.target.value)}
            style={{ borderColor: errors.contactPerson ? 'var(--high)' : undefined }}
          />
          {errors.contactPerson && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.contactPerson}</span>}
        </div>
      </div>

      <div className="task-form-grid-dates-status">
        <div className="task-form-field-date">
          <label className="label" htmlFor="field-date" style={{ marginBottom: 4 }}>Task Date *</label>
          <input
            id="field-date"
            className="input"
            type="date"
            value={data.date}
            onChange={(e) => handleDateChange(e.target.value)}
            style={{ borderColor: errors.date ? 'var(--high)' : undefined }}
          />
          {errors.date && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.date}</span>}
        </div>
        <div className="task-form-field-duedate">
          <label className="label" htmlFor="field-dueDate" style={{ marginBottom: 4 }}>Due Date</label>
          <input
            id="field-dueDate"
            className="input"
            type="date"
            min={data.date || undefined}
            value={data.dueDate}
            onChange={(e) => handleDueDateChange(e.target.value)}
            style={{ borderColor: effectiveDueDateError ? 'var(--high)' : undefined }}
          />
          {effectiveDueDateError && (
            <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>
              {effectiveDueDateError}
            </span>
          )}
        </div>
        <div className="task-form-field-priority">
          <label className="label" style={{ marginBottom: 4 }}>Priority *</label>
          <div className="priority-button-group" style={{ display: 'flex', gap: 6, width: '100%', minWidth: 0, height: 42, alignItems: 'stretch' }}>
            {PRIORITIES.map((p) => {
              const isSelected = data.priority === p;
              const cfg = PRIORITY_CONFIG[p];
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onChange('priority', isSelected ? '' : p)}
                  className={`pill priority-pill-btn ${isSelected ? 'active' : ''}`}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: '100%',
                    minHeight: 42,
                    padding: '8px 10px',
                    fontSize: 13,
                    fontWeight: 700,
                    textAlign: 'center',
                    textTransform: 'capitalize',
                    borderRadius: 9999,
                    border: isSelected ? `1.5px solid ${cfg.borderActive}` : `1px solid ${cfg.borderInactive}`,
                    background: isSelected ? cfg.bgActive : cfg.bgInactive,
                    color: isSelected ? cfg.color : cfg.textInactive,
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    boxShadow: isSelected ? `0 0 10px ${cfg.bgActive}` : 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    lineHeight: 1,
                    userSelect: 'none',
                  }}
                >
                  {p}
                </button>
              );
            })}
          </div>
          {errors.priority && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.priority}</span>}
        </div>
        <div className="task-form-field-status">
          <label className="label" htmlFor="field-workStatus" style={{ marginBottom: 4 }}>Work Status *</label>
          <select
            id="field-workStatus"
            className="input"
            value={data.workStatus}
            onChange={(e) => handleStatusChange(e.target.value as WorkStatus | '')}
            style={{ borderColor: errors.workStatus ? 'var(--high)' : undefined }}
          >
            <option value="">Select status…</option>
            {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          {errors.workStatus && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>{errors.workStatus}</span>}
        </div>
      </div>

      {!isReasonsOpen ? (
        <div style={{ marginTop: 2 }}>
          <button
            type="button"
            onClick={() => setIsReasonsOpen(true)}
            style={{
              background: 'transparent',
              border: '1px dashed var(--border)',
              borderRadius: 'var(--radius-sm, 6px)',
              padding: '6px 12px',
              color: 'var(--text-muted)',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              transition: 'all 0.15s ease',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = 'var(--accent)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.color = 'var(--text-muted)';
            }}
          >
            <Plus style={{ width: 12, height: 12 }} />
            <span>Add Reason / Remarks (Optional)</span>
          </button>
        </div>
      ) : (
        <div className="animate-fade-in task-reasons-box" style={{
          marginTop: 4,
          padding: '12px 14px',
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-surface)'
        }}>
          <div className="status-tabs-nav-wrap">
            <div className="status-tabs-list">
              {STATUSES.map((status) => {
                const isActiveTab = activeReasonTab === status;
                const isTaskStatus = data.workStatus === status;
                const hasData = status === 'Pending' ? !!currentPending : status === 'InProgress' ? !!currentInProgress : !!currentCompleted;
                const statusColor = status === 'Pending' ? 'var(--pending)' : status === 'InProgress' ? 'var(--inprogress)' : 'var(--completed)';
                const statusBg = status === 'Pending' ? 'var(--pending-bg)' : status === 'InProgress' ? 'var(--inprogress-bg)' : 'var(--completed-bg)';

                return (
                  <button
                    key={status}
                    type="button"
                    onClick={() => handleReasonTabClick(status)}
                    className={`status-tab-btn ${isActiveTab ? 'active' : ''}`}
                    style={{
                      border: isActiveTab ? `1px solid ${statusColor}` : '1px solid var(--border)',
                      background: isActiveTab ? statusBg : 'var(--bg-elevated)',
                      color: isActiveTab ? statusColor : 'var(--text-muted)',
                      fontWeight: isActiveTab ? 700 : 500,
                    }}
                  >
                    <span className="status-tab-full-label">
                      {status === 'Completed' ? 'Reason (Completed)' : `Reason (${status})`}
                    </span>
                    <span className="status-tab-short-label">
                      {status === 'Completed' ? 'Completed' : status}
                    </span>
                    {isTaskStatus && (
                      <span
                        className="status-tab-current-badge"
                        style={{ background: statusColor, color: '#000' }}
                      >
                        Current
                      </span>
                    )}
                    {hasData && !isTaskStatus && (
                      <span style={{ width: 6, height: 6, borderRadius: '50%', background: statusColor, flexShrink: 0 }} title="Saved note exists" />
                    )}
                  </button>
                );
              })}
            </div>
            {!hasExistingNotes && (
              <button
                type="button"
                onClick={() => setIsReasonsOpen(false)}
                className="status-tabs-hide-btn"
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  fontSize: 11,
                  cursor: 'pointer',
                  padding: '2px 4px',
                  flexShrink: 0,
                }}
              >
                Hide
              </button>
            )}
          </div>

        {activeReasonTab === 'Pending' && (
          <div className="animate-fade-in">
            <label className="label" htmlFor="field-reason-pending">
              Reason for Pending
            </label>
            <AutoResizeTextarea
              id="field-reason-pending"
              placeholder="Why is this task pending or delayed?"
              value={currentPending}
              onChange={(e) => handleReasonChange('Pending', e.target.value)}
              minHeight={50}
              maxHeight={200}
              allowManualResize={true}
              style={{
                borderColor: (errors.pendingReason || (data.workStatus === 'Pending' && errors.reason))
                  ? 'var(--high)'
                  : 'var(--pending)',
              }}
            />
            {(errors.pendingReason || (data.workStatus === 'Pending' && errors.reason)) && (
              <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>
                {errors.pendingReason || errors.reason}
              </span>
            )}
          </div>
        )}

        {activeReasonTab === 'InProgress' && (
          <div className="animate-fade-in">
            <label className="label" htmlFor="field-reason-inprogress">
              Reason for InProgress
            </label>
            <AutoResizeTextarea
              id="field-reason-inprogress"
              placeholder="Notes on current progress or blockers"
              value={currentInProgress}
              onChange={(e) => handleReasonChange('InProgress', e.target.value)}
              minHeight={50}
              maxHeight={200}
              allowManualResize={true}
              style={{
                borderColor: (errors.inProgressReason || (data.workStatus === 'InProgress' && errors.reason))
                  ? 'var(--high)'
                  : 'var(--inprogress)',
              }}
            />
            {(errors.inProgressReason || (data.workStatus === 'InProgress' && errors.reason)) && (
              <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>
                {errors.inProgressReason || errors.reason}
              </span>
            )}
          </div>
        )}

        {activeReasonTab === 'Completed' && (
          <div className="animate-fade-in">
            <label className="label" htmlFor="field-remarks-completed">
              Reason for Completed
            </label>
            <AutoResizeTextarea
              id="field-remarks-completed"
              placeholder="What was completed or delivered"
              value={currentCompleted}
              onChange={(e) => handleReasonChange('Completed', e.target.value)}
              minHeight={50}
              maxHeight={200}
              allowManualResize={true}
              style={{
                borderColor: (errors.completedRemarks || (data.workStatus === 'Completed' && errors.remarks))
                  ? 'var(--high)'
                  : 'var(--completed)',
              }}
            />
            {(errors.completedRemarks || (data.workStatus === 'Completed' && errors.remarks)) && (
              <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 4, display: 'block' }}>
                {errors.completedRemarks || errors.remarks}
              </span>
            )}
          </div>
        )}

        {hasMultipleNotes && (
          <div style={{
            marginTop: 12,
            padding: '10px 12px',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 'var(--radius-sm)',
            fontSize: 12,
            lineHeight: 1.5
          }}>
            <div className="unselectable" style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.04em', marginBottom: 4, cursor: 'default' }}>
              Status History & Notes
            </div>
            {currentInProgress && (
              <div style={{ display: 'flex', gap: 6, marginBottom: (currentPending || currentCompleted) ? 2 : 0 }}>
                <span className="unselectable" style={{ color: 'var(--inprogress)', fontWeight: 600, minWidth: 85, cursor: 'default' }}>[InProgress]:</span>
                <span style={{ color: 'var(--text-secondary)' }}>{currentInProgress}</span>
              </div>
            )}
            {currentPending && (
              <div style={{ display: 'flex', gap: 6, marginBottom: currentCompleted ? 2 : 0 }}>
                <span className="unselectable" style={{ color: 'var(--pending)', fontWeight: 600, minWidth: 85, cursor: 'default' }}>[Pending]:</span>
                <span style={{ color: 'var(--text-secondary)' }}>{currentPending}</span>
              </div>
            )}
            {currentCompleted && (
              <div style={{ display: 'flex', gap: 6 }}>
                <span className="unselectable" style={{ color: 'var(--completed)', fontWeight: 600, minWidth: 85, cursor: 'default' }}>[Completed]:</span>
                <span style={{ color: 'var(--text-secondary)' }}>{currentCompleted}</span>
              </div>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
}

