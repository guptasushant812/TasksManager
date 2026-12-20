'use client';
import { Check, AlertCircle, X, ArrowRight } from 'lucide-react';

export interface TaskSaveOutcome {
  kind: 'full_success' | 'partial_success';
  savedCount: number;
  failedCount: number;
  totalCount: number;
  savedTasks: Array<{ taskId: string; title: string }>;
  hasReliableCounts: boolean;
}

interface TaskConfirmationViewProps {
  outcome: TaskSaveOutcome;
  onClose: () => void;
  onViewTasks: () => void;
}

export default function TaskConfirmationView({
  outcome,
  onClose,
  onViewTasks,
}: TaskConfirmationViewProps) {
  const { kind, savedCount, failedCount, totalCount, hasReliableCounts } = outcome;
  const isPartial = kind === 'partial_success';

  return (
    <div
      className="ai-confirm-body"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <div className="ai-confirm-content">
        <div
          className={`ai-confirm-icon-ring ${isPartial ? 'partial' : 'success'}`}
          aria-hidden="true"
        >
          {isPartial ? (
            <AlertCircle className="ai-confirm-icon" />
          ) : (
            <Check className="ai-confirm-icon" strokeWidth={2.5} />
          )}
        </div>

        <h3 className="ai-confirm-title">
          {isPartial
            ? 'Partial success'
            : `${savedCount} ${savedCount === 1 ? 'task' : 'tasks'} added successfully`}
        </h3>

        {isPartial ? (
          <>
            <p className="ai-confirm-primary-result">
              {hasReliableCounts ? (
                <>
                  <span className="ai-confirm-amber-highlight">
                    {savedCount} of {totalCount} {totalCount === 1 ? 'task' : 'tasks'}
                  </span>{' '}
                  {savedCount === 1 ? 'was' : 'were'} added to your workspace.
                </>
              ) : (
                <>
                  <span className="ai-confirm-amber-highlight">
                    {savedCount} {savedCount === 1 ? 'task' : 'tasks'}
                  </span>{' '}
                  confirmed saved to your workspace.
                </>
              )}
            </p>
            <p className="ai-confirm-desc">
              {hasReliableCounts
                ? 'Some tasks could not be saved. Your successfully saved tasks are available in your workspace.'
                : 'Some tasks could not be confirmed by the server. Please check your workspace before retrying.'}
            </p>

            {hasReliableCounts && (
              <div className="ai-confirm-summary-card" aria-label="Task creation summary">
                <div className="ai-confirm-metric">
                  <div className="ai-confirm-metric-badge saved" aria-hidden="true">
                    <Check size={16} strokeWidth={2.5} />
                  </div>
                  <div className="ai-confirm-metric-text">
                    <span className="ai-confirm-metric-value saved">{savedCount}</span>
                    <span className="ai-confirm-metric-label">Tasks saved</span>
                  </div>
                </div>

                <div className="ai-confirm-summary-divider" aria-hidden="true" />

                <div className="ai-confirm-metric">
                  <div className="ai-confirm-metric-badge failed" aria-hidden="true">
                    <X size={16} strokeWidth={2.5} />
                  </div>
                  <div className="ai-confirm-metric-text">
                    <span className="ai-confirm-metric-value failed">{failedCount}</span>
                    <span className="ai-confirm-metric-label">Tasks not saved</span>
                  </div>
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="ai-confirm-desc">
            {savedCount === 1
              ? 'Your task is saved and ready to review in your workspace.'
              : 'Your tasks are saved and ready to review in your workspace.'}
          </p>
        )}

        <div className="ai-confirm-actions">
          <button
            type="button"
            className="ai-confirm-btn ai-confirm-btn-secondary"
            onClick={onClose}
          >
            {isPartial ? 'Close' : 'Done'}
          </button>
          <button
            type="button"
            className="ai-confirm-btn ai-confirm-btn-primary"
            onClick={onViewTasks}
          >
            <span>{isPartial ? 'View Saved Tasks' : 'View Tasks'}</span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
