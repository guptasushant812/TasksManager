'use client';
import { Loader2, Sparkles, X } from 'lucide-react';
import AutoResizeTextarea from '@/components/ui/AutoResizeTextarea';
import { RegenSuggestionState } from '@/hooks/useTaskRegenerate';

export const MIN_REGEN_INSTRUCTION_LENGTH = 5;

const FIELD_LABELS: Record<string, string> = {
  title: 'Title',
  description: 'Description',
  givenBy: 'Given By',
  contactPerson: 'Contact Person',
  priority: 'Priority',
  workStatus: 'Status',
  inProgressReason: 'In-Progress Reason',
  pendingReason: 'Pending Reason',
  completedRemarks: 'Completed Remarks',
  date: 'Task Date',
  dueDate: 'Due Date',
};

interface TaskRegeneratePanelProps {
  taskNumber: number;
  inputId: string;
  instruction: string;
  onInstructionChange: (value: string) => void;
  onCancel: () => void;
  onImprove: (clarificationAnswer?: string) => void;
  onApply: () => void;
  error?: string;
  suggestion?: RegenSuggestionState;
  clarificationAnswer: string;
  onClarificationAnswerChange: (value: string) => void;
  isImproving: boolean;
  isApplying: boolean;
  isDraftComplete: boolean;
}

/**
 * Shared inline Regenerate panel used by both Manual Entry and AI Assistant preview cards.
 */
export default function TaskRegeneratePanel({
  taskNumber,
  inputId,
  instruction,
  onInstructionChange,
  onCancel,
  onImprove,
  onApply,
  error,
  suggestion,
  clarificationAnswer,
  onClarificationAnswerChange,
  isImproving,
  isApplying,
  isDraftComplete,
}: TaskRegeneratePanelProps) {
  const isBusy = isImproving || isApplying;
  const trimmedInstruction = instruction.trim();
  const isInstructionValid = trimmedInstruction.length >= MIN_REGEN_INSTRUCTION_LENGTH;
  const showMinLengthHint = trimmedInstruction.length > 0 && trimmedInstruction.length < MIN_REGEN_INSTRUCTION_LENGTH;

  return (
    <div className="regen-panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <span
          style={{
            fontSize: 12.5,
            fontWeight: 700,
            letterSpacing: '-0.01em',
            color: 'var(--accent)',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            minWidth: 0,
          }}
        >
          <Sparkles style={{ width: 13.5, height: 13.5, flexShrink: 0 }} />
          <span>Refine Task {taskNumber}</span>
        </span>
        <button
          type="button"
          className="new-task-close-btn"
          style={{ width: 28, height: 28, minWidth: 28, minHeight: 28 }}
          onClick={onCancel}
          disabled={isBusy}
          aria-label="Close Regenerate panel"
          title="Close Regenerate panel"
        >
          <X style={{ width: 14, height: 14 }} />
        </button>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <label
          className="label"
          htmlFor={inputId}
          style={{ margin: 0, fontSize: 11.5, fontWeight: 600, color: 'var(--text-secondary)', textTransform: 'none', letterSpacing: 'normal' }}
        >
          How should we improve this task?
        </label>
        {showMinLengthHint && (
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>
            Min {MIN_REGEN_INSTRUCTION_LENGTH} chars ({trimmedInstruction.length}/{MIN_REGEN_INSTRUCTION_LENGTH})
          </span>
        )}
      </div>

      <AutoResizeTextarea
        id={inputId}
        className="input regen-instruction-textarea"
        minHeight={36}
        maxHeight={120}
        allowManualResize={false}
        rows={1}
        disabled={isBusy}
        placeholder={`Describe what to update or fix (min ${MIN_REGEN_INSTRUCTION_LENGTH} chars)...`}
        value={instruction}
        onChange={(e) => onInstructionChange(e.target.value)}
        style={error ? { borderColor: 'var(--high)' } : undefined}
      />

      {error && (
        <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: 'var(--high)' }}>
          {error}
        </p>
      )}

      {suggestion && suggestion.outcome === 'clarification_required' && suggestion.clarification && (
        <div
          style={{
            padding: '10px 12px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-primary)' }}>
            {suggestion.clarification.question}
          </div>
          {suggestion.clarification.options && suggestion.clarification.options.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {suggestion.clarification.options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onImprove(opt)}
                  style={{
                    padding: '3px 9px',
                    fontSize: 11.5,
                    fontWeight: 600,
                    borderRadius: 4,
                    border: '1px solid var(--border)',
                    background: 'var(--bg-hover)',
                    color: 'var(--text-primary)',
                    cursor: 'pointer',
                  }}
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              type="text"
              className="input"
              placeholder="Type your answer..."
              value={clarificationAnswer}
              disabled={isBusy}
              onChange={(e) => onClarificationAnswerChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && clarificationAnswer.trim()) {
                  e.preventDefault();
                  onImprove(clarificationAnswer);
                }
              }}
              style={{ flex: '1 1 160px', minWidth: 0, fontSize: 12, padding: '6px 10px' }}
            />
            <button
              type="button"
              className="btn btn-primary"
              style={{ padding: '6px 12px', fontSize: 12 }}
              disabled={isBusy || !clarificationAnswer.trim()}
              onClick={() => onImprove(clarificationAnswer)}
            >
              Continue
            </button>
          </div>
        </div>
      )}

      {suggestion && suggestion.outcome !== 'clarification_required' && (
        <div
          style={{
            padding: '10px 12px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius-sm)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            opacity: suggestion.isOutdated ? 0.65 : 1,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--accent)' }}>
              Suggested Changes
            </span>
            {suggestion.isOutdated && (
              <span style={{ fontSize: 11, color: 'var(--medium)', fontWeight: 600 }}>
                Instruction edited — click Improve Again to refresh
              </span>
            )}
          </div>
          {suggestion.reasoning && (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
              {suggestion.reasoning}
            </p>
          )}
          {suggestion.targetFields.length === 0 ? (
            <p style={{ margin: 0, fontSize: 12, color: 'var(--text-muted)' }}>
              No changes needed — your task details already look clear.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {suggestion.targetFields.map((field) => (
                <div
                  key={field}
                  style={{
                    padding: '6px 8px',
                    borderRadius: 4,
                    background: 'var(--bg-hover)',
                    border: '1px solid var(--border-subtle)',
                    fontSize: 12,
                  }}
                >
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 2 }}>
                    {FIELD_LABELS[field] || field}
                  </div>
                  <div style={{ color: 'var(--text-primary)', whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>
                    {String((suggestion.proposedChanges as Record<string, unknown>)[field] ?? '')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div
        style={{
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          gap: 8,
          flexWrap: 'wrap',
          marginTop: 2,
        }}
      >
        {suggestion && suggestion.outcome !== 'clarification_required' ? (
          <>
            <button
              type="button"
              className="btn btn-ghost"
              style={{
                padding: '6px 14px',
                minHeight: 32,
                fontSize: 12,
                fontWeight: 600,
                border: '1px solid var(--border)',
                borderRadius: 'var(--radius-sm, 6px)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
              disabled={!isDraftComplete || !isInstructionValid || isBusy}
              onClick={() => onImprove()}
            >
              {isImproving && <Loader2 style={{ width: 13, height: 13, animation: 'spin 1s linear infinite' }} />}
              <span>{isImproving ? 'Improving…' : 'Improve Again'}</span>
            </button>
            {suggestion.targetFields.length > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                style={{
                  padding: '6px 16px',
                  minHeight: 32,
                  fontSize: 12,
                  fontWeight: 700,
                  borderRadius: 'var(--radius-sm, 6px)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  opacity: suggestion.isOutdated || isBusy ? 0.5 : 1,
                  cursor: suggestion.isOutdated || isBusy ? 'not-allowed' : 'pointer',
                }}
                disabled={suggestion.isOutdated || isBusy}
                onClick={onApply}
              >
                {isApplying && <Loader2 style={{ width: 13, height: 13, animation: 'spin 1s linear infinite' }} />}
                <span>{isApplying ? 'Applying…' : 'Apply Changes'}</span>
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className="regen-improve-btn"
            onClick={() => onImprove()}
            disabled={!isDraftComplete || !isInstructionValid || isBusy}
            title={
              !isInstructionValid
                ? `Enter at least ${MIN_REGEN_INSTRUCTION_LENGTH} characters to improve Task ${taskNumber}`
                : `Improve Task ${taskNumber} with AI`
            }
          >
            {isImproving ? (
              <Loader2 style={{ width: 13, height: 13, animation: 'spin 1s linear infinite' }} />
            ) : (
              <Sparkles style={{ width: 13, height: 13 }} />
            )}
            <span>{isImproving ? 'Improving…' : 'Improve Task'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
