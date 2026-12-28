'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useAiDraft } from '@/hooks/useAiDraft';
import { useTaskRegenerate } from '@/hooks/useTaskRegenerate';
import { useTasks } from '@/hooks/useTasks';
import { TaskDraft, Priority, WorkStatus } from '@/types/task';
import TaskFormFields from './TaskFormFields';
import TaskRegeneratePanel, { MIN_REGEN_INSTRUCTION_LENGTH } from './TaskRegeneratePanel';
import TaskConfirmationView, { TaskSaveOutcome } from './TaskConfirmationView';
import AiQuotaModal from './AiQuotaModal';
import { 
  Sparkles, AlertCircle, CheckCircle2, Trash2, ArrowLeft, 
  Save, RefreshCw, X, AlertTriangle, Plus, CloudCheck
} from 'lucide-react';
import AutoResizeTextarea from '@/components/ui/AutoResizeTextarea';
import { fetchAiDraftState, saveAiDraftState, deleteAiDraftState } from '@/lib/aiDraftService';
import { normalizeGivenBy } from '@/lib/normalizeGivenBy';
import { validateSingleField, validateTaskForm } from '@/lib/taskValidation';
import { showSuccessToast } from '@/lib/toast';
import { AI_PENDING_DRAFT_KEY, getActiveLoginAt } from '@/lib/appResumeState';

function readPendingAiDraft(): { step?: Step; rawText?: string; drafts?: any[] } | null {
  if (typeof window === 'undefined') return null;
  try {
    const loginAt = getActiveLoginAt();
    if (!loginAt) {
      localStorage.removeItem(AI_PENDING_DRAFT_KEY);
      return null;
    }
    const raw = localStorage.getItem(AI_PENDING_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.loginAt !== loginAt) {
      localStorage.removeItem(AI_PENDING_DRAFT_KEY);
      return null;
    }
    if (parsed.rawText?.trim() || (Array.isArray(parsed.drafts) && parsed.drafts.length > 0)) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writePendingAiDraft(payload: { step: Step; rawText: string; drafts: TaskDraft[] }): void {
  if (typeof window === 'undefined') return;
  try {
    const loginAt = getActiveLoginAt();
    if (!loginAt) return;
    localStorage.setItem(AI_PENDING_DRAFT_KEY, JSON.stringify({ ...payload, loginAt }));
  } catch {}
}

function clearPendingAiDraft(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(AI_PENDING_DRAFT_KEY);
  } catch {}
}

function generateId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `draft_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

interface AiInputFormProps {
  onSaved: () => void;
  onCancel: () => void;
  onSwitchToManual?: () => void;
  onProcessingChange?: (isProcessing: boolean) => void;
  onConfirmationStateChange?: (isConfirmView: boolean, hasPersistedTasks: boolean) => void;
}

type Step = 'input' | 'preview' | 'success';

export default function AiInputForm({
  onSaved,
  onCancel,
  onSwitchToManual,
  onProcessingChange,
  onConfirmationStateChange,
}: AiInputFormProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [step, setStep] = useState<Step>('input');
  const [rawText, setRawText] = useState('');
  const [drafts, setDrafts] = useState<TaskDraft[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState<{ current: number; total: number } | null>(null);
  const [saveOutcome, setSaveOutcome] = useState<TaskSaveOutcome | null>(null);
  const hasCompletedRef = useRef(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [showConfirmGenerate, setShowConfirmGenerate] = useState(false);
  const [removeCardIndex, setRemoveCardIndex] = useState<number | null>(null);
  const [validationSummary, setValidationSummary] = useState<string | null>(null);

  const { 
    loading: aiLoading, 
    error: aiError, 
    warning, 
    rateLimitInfo,
    fallbackNotice,
    modelUsed,
    selectedModel,
    customApiKey,
    customProvider,
    updateSelectedModel,
    updateCustomApiKey,
    clearRateLimit,
    clearFallbackNotice,
    generateDrafts, 
    setError: setAiError
  } = useAiDraft();

  const { createTask } = useTasks();

  const [syncStatus, setSyncStatus] = useState<'idle' | 'saving' | 'synced' | 'local_only'>('idle');
  const [isRestoring, setIsRestoring] = useState<boolean>(true);
  const lastSavedPayloadRef = useRef<string>('');
  const isDeletingRef = useRef<boolean>(false);
  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);

  const {
    activeRegenId,
    instructions: regenInstructions,
    clarificationAnswers,
    setClarificationAnswers,
    loadingTaskId,
    applyingTaskId,
    regenErrors,
    suggestionsByTask,
    getRegenKey,
    setTaskError,
    loadInstruction: loadRegenInstruction,
    changeInstruction,
    flushInstruction,
    resetAllInstructions,
    openRegen,
    closeRegen,
    improveTask,
    applySuggestions,
  } = useTaskRegenerate('ai_preview', setSyncStatus);

  const isProcessing = aiLoading || loadingTaskId !== null || applyingTaskId !== null || saving;

  useEffect(() => {
    onProcessingChange?.(isProcessing);
    return () => {
      onProcessingChange?.(false);
    };
  }, [isProcessing, onProcessingChange]);

  useEffect(() => {
    const hasPersisted = Boolean(saveOutcome && saveOutcome.savedCount > 0);
    onConfirmationStateChange?.(step === 'success', hasPersisted);
    return () => {
      onConfirmationStateChange?.(false, false);
    };
  }, [step, saveOutcome, onConfirmationStateChange]);

  // Restore draft exclusively from MongoDB on mount
  useEffect(() => {
    try {
      localStorage.removeItem('tasksmanager_ai_draft_state_v1');
    } catch {}

    let isMounted = true;
    setIsRestoring(true);

    fetchAiDraftState()
      .then((res) => {
        if (!isMounted || isDeletingRef.current) return;
        const pendingDraft = readPendingAiDraft();
        const serverDraft = res?.draft;
        const sourceDraft = pendingDraft || serverDraft;

        if (sourceDraft && (sourceDraft.rawText?.trim() || (Array.isArray(sourceDraft.drafts) && sourceDraft.drafts.length > 0))) {
          const newText = typeof sourceDraft.rawText === 'string' ? sourceDraft.rawText : '';
          const newDrafts = Array.isArray(sourceDraft.drafts)
            ? sourceDraft.drafts.map((d: any) => {
                const contact = typeof d.contactPerson === 'string' ? d.contactPerson.trim() : '';
                const given = typeof d.givenBy === 'string' ? d.givenBy.trim() : '';
                const resolvedGiven = given || contact || '';
                return {
                  ...d,
                  id: d.id || generateId(),
                  givenBy: resolvedGiven ? normalizeGivenBy(resolvedGiven) : '',
                };
              })
            : [];
          const newStep = sourceDraft.step || (newDrafts.length > 0 ? 'preview' : 'input');

          setRawText(newText);
          setDrafts(newDrafts);
          setStep(newStep);
          lastSavedPayloadRef.current = pendingDraft
            ? ''
            : JSON.stringify({ step: newStep, rawText: newText, drafts: newDrafts });
          setSyncStatus(pendingDraft ? 'local_only' : 'synced');
          newDrafts.forEach((_, idx) => loadRegenInstruction(idx));
        } else {
          setRawText('');
          setDrafts([]);
          setStep('input');
          lastSavedPayloadRef.current = '';
          setSyncStatus('idle');
        }
      })
      .catch((e) => {
        console.error('Failed to load draft from MongoDB:', e);
      })
      .finally(() => {
        if (isMounted) {
          setIsRestoring(false);
          setIsHydrated(true);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Debounce sync draft changes directly to MongoDB
  useEffect(() => {
    if (!isHydrated || isRestoring || isDeletingRef.current || step === 'success') return;

    const hasData = Boolean(rawText.trim() || drafts.length > 0);

    if (!hasData) {
      clearPendingAiDraft();
      deleteAiDraftState();
      lastSavedPayloadRef.current = '';
      setSyncStatus('idle');
      return;
    }

    const currentPayload = JSON.stringify({ step, rawText, drafts });
    if (currentPayload === lastSavedPayloadRef.current) {
      return;
    }

    writePendingAiDraft({ step, rawText, drafts });
    setSyncStatus('saving');
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = setTimeout(async () => {
      if (isDeletingRef.current) return;
      const saved = await saveAiDraftState({ step: step === 'preview' ? 'preview' : 'input', rawText, drafts });
      if (saved) {
        clearPendingAiDraft();
        lastSavedPayloadRef.current = currentPayload;
        setSyncStatus('synced');
      } else {
        setSyncStatus('local_only');
      }
    }, 700);

    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
      }
    };
  }, [step, rawText, drafts, isHydrated, isRestoring]);

  async function handleGenerate() {
    if (!rawText.trim()) {
      setErrors({ rawText: 'Describe your task first.' });
      return;
    }
    setErrors({});
    setShowConfirmGenerate(true);
  }

  async function executeGeneration(keyOverride?: string, providerOverride?: string) {
    setShowConfirmGenerate(false);
    const result = await generateDrafts(rawText, keyOverride, providerOverride);
    if (result && result.length > 0) {
      setDrafts(
        result.map((d) => {
          const contact = typeof d.contactPerson === 'string' ? d.contactPerson.trim() : '';
          const given = typeof d.givenBy === 'string' ? d.givenBy.trim() : '';
          const resolvedGiven = given || contact || '';
          return {
            ...d,
            id: d.id || generateId(),
            givenBy: resolvedGiven ? normalizeGivenBy(resolvedGiven) : '',
          };
        })
      );
      setStep('preview');
      setValidationSummary(null);
    }
  }

  function handleDraftChange(index: number, field: string, value: string) {
    if (field === 'dueDate') {
      const currentDraft = drafts[index];
      if (value && currentDraft?.date && value < currentDraft.date) {
        setDrafts((prev) => {
          const next = [...prev];
          next[index] = { ...next[index], dueDate: '' };
          return next;
        });
        setErrors((prev) => ({
          ...prev,
          [`${index}-dueDate`]: 'Cannot be before task date',
        }));
        return;
      }
    }
    if (field === 'date') {
      const currentDraft = drafts[index];
      if (value && currentDraft?.dueDate && currentDraft.dueDate < value) {
        setDrafts((prev) => {
          const next = [...prev];
          next[index] = { ...next[index], date: value, dueDate: '' };
          return next;
        });
        setErrors((prev) => ({
          ...prev,
          [`${index}-dueDate`]: 'Cannot be before task date',
        }));
        return;
      }
    }

    setDrafts((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });

    const currentDraft = drafts[index];
    const updatedDraft = currentDraft ? { ...currentDraft, [field]: value } : { [field]: value };
    const fieldErr = validateSingleField(field, value, updatedDraft as any);

    if (validationSummary) {
      setValidationSummary(null);
    }

    setErrors((prev) => {
      const next = { ...prev };
      if (fieldErr) {
        next[`${index}-${field}`] = fieldErr;
        if (field === 'pendingReason' && updatedDraft.workStatus === 'Pending') next[`${index}-reason`] = fieldErr;
        if (field === 'inProgressReason' && updatedDraft.workStatus === 'InProgress') next[`${index}-reason`] = fieldErr;
        if (field === 'completedRemarks' && updatedDraft.workStatus === 'Completed') next[`${index}-remarks`] = fieldErr;
      } else {
        delete next[`${index}-${field}`];
        if (field === 'pendingReason') delete next[`${index}-reason`];
        if (field === 'inProgressReason') delete next[`${index}-reason`];
        if (field === 'completedRemarks') delete next[`${index}-remarks`];
      }
      if (field === 'dueDate' && !fieldErr) {
        delete next[`${index}-dueDate`];
      }
      if (field === 'date' && (!updatedDraft.dueDate || (value && updatedDraft.dueDate >= value))) {
        delete next[`${index}-dueDate`];
      }
      return next;
    });
  }

  function validateDrafts(): boolean {
    const errs: Record<string, string> = {};
    drafts.forEach((d, i) => {
      const fieldErrs = validateTaskForm(d);
      Object.entries(fieldErrs).forEach(([field, msg]) => {
        errs[`${i}-${field}`] = msg;
      });
    });
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleSave() {
    if (saving || drafts.length === 0) return;

    const errs: Record<string, string> = {};
    let firstInvalidIndex = -1;
    let firstInvalidField = '';

    drafts.forEach((d, i) => {
      const fieldErrs = validateTaskForm(d);
      Object.entries(fieldErrs).forEach(([field, msg]) => {
        errs[`${i}-${field}`] = msg;
        if (firstInvalidIndex === -1) {
          firstInvalidIndex = i;
          firstInvalidField = field;
        }
      });
    });

    setErrors(errs);

    if (Object.keys(errs).length > 0) {
      const taskNum = firstInvalidIndex + 1;
      const fieldLabel =
        firstInvalidField === 'givenBy'
          ? 'Given By'
          : firstInvalidField === 'title'
          ? 'Task Title'
          : firstInvalidField === 'description'
          ? 'Description'
          : firstInvalidField === 'date'
          ? 'Task Date'
          : 'required fields';

      setValidationSummary(`Please complete ${fieldLabel} for Task ${taskNum} before saving.`);

      setTimeout(() => {
        const cardElem = document.getElementById(`draft-task-card-${firstInvalidIndex}`);
        if (cardElem) {
          cardElem.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const targetInput = cardElem.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
            `#field-${firstInvalidField}, [name="${firstInvalidField}"], input[style*="var(--high)"], textarea[style*="var(--high)"]`
          );
          targetInput?.focus();
        }
      }, 60);
      return;
    }

    setValidationSummary(null);
    setSaving(true);
    setSaveProgress({ current: 0, total: drafts.length });
    isDeletingRef.current = true;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }

    const totalCount = drafts.length;
    const savedList: Array<{ taskId: string; title: string }> = [];
    const failedDrafts: TaskDraft[] = [];
    const unconfirmedDrafts: TaskDraft[] = [];
    let firstError: unknown = null;

    try {
      for (let i = 0; i < drafts.length; i++) {
        const d = drafts[i];
        setSaveProgress({ current: i + 1, total: totalCount });
        const status = (d.workStatus || 'Pending') as WorkStatus;
        const ipReason = d.inProgressReason || (status === 'InProgress' ? d.reason : '');
        const pReason = d.pendingReason || (status === 'Pending' ? d.reason : '');
        const cRemarks = d.completedRemarks || (status === 'Completed' ? d.remarks : '');

        try {
          const created = await createTask({
            ...d,
            givenBy: normalizeGivenBy(d.givenBy),
            priority: (d.priority || 'Medium') as Priority,
            workStatus: status,
            inProgressReason: ipReason,
            pendingReason: pReason,
            completedRemarks: cRemarks,
            reason: status === 'InProgress' ? ipReason : status === 'Pending' ? pReason : '',
            remarks: status === 'Completed' ? cRemarks : '',
            date: d.date ? new Date(d.date).toISOString() : new Date().toISOString(),
            dueDate: d.dueDate ? new Date(d.dueDate).toISOString() : undefined,
            userId: null,
          });

          if (created && typeof created.taskId === 'string' && created.taskId.trim()) {
            savedList.push({ taskId: created.taskId, title: created.title });
          } else {
            unconfirmedDrafts.push(d);
          }
        } catch (err) {
          if (!firstError) firstError = err;
          failedDrafts.push(d);
        }
      }

      const savedCount = savedList.length;
      const failedCount = failedDrafts.length;
      const hasReliableCounts = unconfirmedDrafts.length === 0;

      if (savedCount > 0 && failedCount === 0 && hasReliableCounts) {
        lastSavedPayloadRef.current = '';
        setRawText('');
        setDrafts([]);
        hasCompletedRef.current = false;
        setSaveOutcome({
          kind: 'full_success',
          savedCount,
          failedCount: 0,
          totalCount,
          savedTasks: savedList,
          hasReliableCounts: true,
        });
        setStep('success');
        clearPendingAiDraft();
        showSuccessToast(
          savedCount === 1
            ? 'Task added to your list'
            : `${savedCount} tasks added to your list`
        );
        deleteAiDraftState().catch(() => {});
      } else if (savedCount > 0) {
        // Keep only unsaved drafts so re-opening or retrying never duplicates saved tasks
        const remainingDrafts = [...failedDrafts, ...unconfirmedDrafts];
        isDeletingRef.current = false;
        setDrafts(remainingDrafts);
        if (remainingDrafts.length > 0) {
          writePendingAiDraft({ step: 'preview', rawText, drafts: remainingDrafts });
          lastSavedPayloadRef.current = JSON.stringify({ step: 'preview', rawText, drafts: remainingDrafts });
          saveAiDraftState({ step: 'preview', rawText, drafts: remainingDrafts })
            .then((saved) => {
              if (saved) clearPendingAiDraft();
            })
            .catch(() => {});
        } else {
          clearPendingAiDraft();
          deleteAiDraftState().catch(() => {});
        }
        hasCompletedRef.current = false;
        setSaveOutcome({
          kind: 'partial_success',
          savedCount,
          failedCount,
          totalCount,
          savedTasks: savedList,
          hasReliableCounts,
        });
        setStep('success');
        showSuccessToast(`${savedCount} of ${totalCount} tasks added to your list`);
      } else {
        isDeletingRef.current = false;
        setErrors({
          submit:
            firstError instanceof Error && firstError.message
              ? `${firstError.message} Your drafts are preserved—please check your connection and try again.`
              : 'Unable to save tasks right now. Your drafts are preserved—please check your connection and try again.',
        });
      }
    } finally {
      setSaving(false);
      setSaveProgress(null);
    }
  }

  function removeDraft(index: number) {
    const removed = drafts[index];
    const removedKey = removed ? (removed.id || `ai_preview_${index}`) : `ai_preview_${index}`;
    setDrafts(prev => {
      const updated = prev.filter((_, i) => i !== index);
      if (updated.length === 0) {
        setStep('input');
      }
      return updated;
    });
    if (activeRegenId === removedKey) {
      closeRegen(removedKey, index);
    }
  }

  function handleAddNewTaskManually() {
    const today = new Date().toISOString().split('T')[0];
    setDrafts(prev => [
      ...prev,
      {
        id: generateId(),
        title: '',
        description: '',
        givenBy: '',
        contactPerson: '',
        priority: 'Medium',
        workStatus: 'Pending',
        reason: '',
        remarks: '',
        inProgressReason: '',
        pendingReason: '',
        completedRemarks: '',
        date: today,
        dueDate: '',
      }
    ]);
  }

  async function handleDiscard() {
    isDeletingRef.current = true;
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    lastSavedPayloadRef.current = '';
    setRawText('');
    setDrafts([]);
    setStep('input');
    setErrors({});
    setValidationSummary(null);
    setShowDiscardConfirm(false);
    resetAllInstructions();
    setSyncStatus('idle');
    clearPendingAiDraft();
    await deleteAiDraftState();
    setTimeout(() => {
      isDeletingRef.current = false;
    }, 300);
  }

  async function handlePreviewRegenerateSubmit(
    draft: TaskDraft & { id?: string },
    taskId: string,
    taskIndex: number,
    regenKey: string,
    isDraftComplete: boolean,
    clarificationAnswer?: string
  ) {
    if (!isDraftComplete) {
      setTaskError(regenKey, `Please fill all required (*) fields for Task ${taskIndex + 1} first.`);
      return;
    }

    const trimmed = (regenInstructions[regenKey] || '').trim();
    if (trimmed.length < MIN_REGEN_INSTRUCTION_LENGTH) {
      setTaskError(regenKey, `Enter at least ${MIN_REGEN_INSTRUCTION_LENGTH} characters for Task ${taskIndex + 1}.`);
      return;
    }

    await flushInstruction(taskIndex);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const saved = await saveAiDraftState({ step: step === 'preview' ? 'preview' : 'input', rawText, drafts });
      if (saved) {
        lastSavedPayloadRef.current = JSON.stringify({ step, rawText, drafts });
        setSyncStatus('synced');
      }
    }

    const existing = suggestionsByTask[taskId];
    const previousQuestion = existing?.clarification?.question;
    const { id: _id, ...draftSnapshot } = draft;

    await improveTask({
      taskId,
      taskIndex,
      draftSnapshot,
      instruction: trimmed,
      clarificationAnswer: clarificationAnswer?.trim(),
      previousQuestion,
    });

    if (clarificationAnswer) {
      setClarificationAnswers((prev) => {
        const next = { ...prev };
        delete next[taskId];
        return next;
      });
    }
  }

  async function handleApplyPreviewRegenerate(
    draft: TaskDraft & { id?: string },
    taskId: string,
    taskIndex: number,
    regenKey: string
  ) {
    const suggestion = suggestionsByTask[taskId];
    if (!suggestion || suggestion.isOutdated || suggestion.targetFields.length === 0) return;

    const { id: _id, ...draftSnapshot } = draft;
    const res = await applySuggestions({
      taskId,
      taskIndex,
      draftSnapshot,
      proposedChanges: suggestion.proposedChanges,
      baseHash: suggestion.baseHash,
      instruction: (regenInstructions[regenKey] || '').trim(),
    });

    if (res.applied && res.updatedDraft) {
      const nextDrafts = drafts.map((d, idx) =>
        idx === taskIndex
          ? {
              ...d,
              ...res.updatedDraft,
              priority: (res.updatedDraft?.priority as Priority) || d.priority,
              workStatus: (res.updatedDraft?.workStatus as WorkStatus) || d.workStatus,
              id: d.id || generateId(),
            }
          : d
      );
      setDrafts(nextDrafts);
      lastSavedPayloadRef.current = JSON.stringify({ step, rawText, drafts: nextDrafts });
      setSyncStatus('synced');
      closeRegen(taskId, taskIndex);
      showSuccessToast('Changes Applied Successfully');
    }
  }

  // Discard confirmation dialog
  const renderDiscardModal = () => (
    <div
      className="app-dialog-overlay"
      style={{ zIndex: 1000 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="app-dialog-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 420 }}
      >
        <div className="app-dialog-accent-bar app-dialog-accent-danger" />

        <div className="app-dialog-header">
          <div className="app-dialog-header-left">
            <div className="app-dialog-icon-wrap app-dialog-icon-danger">
              <AlertTriangle style={{ width: 22, height: 22 }} />
            </div>
            <div>
              <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                Warning
              </div>
              <h3 className="app-dialog-title">Discard this draft?</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDiscardConfirm(false)}
            className="app-dialog-close-btn"
            aria-label="Close"
          >
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        <div className="app-dialog-body">
          <p className="app-dialog-desc" style={{ marginBottom: 0 }}>
            {step === 'preview' 
              ? (drafts.length > 1
                  ? 'All unsaved task drafts and entered details will be cleared.'
                  : 'All unsaved details for this task will be cleared.')
              : 'All entered task notes will be permanently cleared.'}
          </p>
        </div>

        <div className="app-dialog-footer">
          <button 
            type="button" 
            className="app-dialog-btn-cancel" 
            onClick={() => setShowDiscardConfirm(false)}
          >
            {step === 'preview' && drafts.length > 1 ? 'Keep Tasks' : 'Keep Draft'}
          </button>
          <button 
            type="button" 
            className="app-dialog-btn-action app-dialog-btn-danger" 
            onClick={handleDiscard}
          >
            Yes, Discard
          </button>
        </div>
      </div>
    </div>
  );

  const renderRemoveConfirmModal = () => {
    if (removeCardIndex === null || !drafts[removeCardIndex]) return null;
    const taskNum = removeCardIndex + 1;
    const taskTitle = drafts[removeCardIndex].title?.trim();

    return (
      <div
        className="app-dialog-overlay"
        style={{ zIndex: 1000 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="app-dialog-box"
          onClick={(e) => e.stopPropagation()}
          style={{ maxWidth: 420 }}
        >
          <div className="app-dialog-accent-bar app-dialog-accent-danger" />

          <div className="app-dialog-header">
            <div className="app-dialog-header-left">
              <div className="app-dialog-icon-wrap app-dialog-icon-danger">
                <AlertTriangle style={{ width: 22, height: 22 }} />
              </div>
              <div>
                <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                  Warning
                </div>
                <h3 className="app-dialog-title">Remove Task {taskNum}?</h3>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setRemoveCardIndex(null)}
              className="app-dialog-close-btn"
              aria-label="Close"
            >
              <X style={{ width: 18, height: 18 }} />
            </button>
          </div>

          <div className="app-dialog-body">
            <p className="app-dialog-desc" style={{ marginBottom: 0 }}>
              {taskTitle
                ? `Task ${taskNum} ("${taskTitle}") and its entered details will be removed from your list.`
                : `Task ${taskNum} and its entered details will be removed from your list.`}
            </p>
          </div>

          <div className="app-dialog-footer">
            <button
              type="button"
              className="app-dialog-btn-cancel"
              onClick={() => setRemoveCardIndex(null)}
            >
              Keep Task
            </button>
            <button
              type="button"
              className="app-dialog-btn-action app-dialog-btn-danger"
              onClick={() => {
                const idx = removeCardIndex;
                setRemoveCardIndex(null);
                removeDraft(idx);
              }}
            >
              Yes, Remove
            </button>
          </div>
        </div>
      </div>
    );
  };

  const renderGenerateConfirmModal = () => (
    <div
      className="app-dialog-overlay"
      style={{ zIndex: 1000 }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="app-dialog-box"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 420 }}
      >
        <div className="app-dialog-accent-bar" style={{ background: 'var(--accent)' }} />

        <div className="app-dialog-header">
          <div className="app-dialog-header-left">
            <div className="app-dialog-icon-wrap" style={{ background: 'rgba(0, 255, 102, 0.1)', color: 'var(--accent)' }}>
              <Sparkles style={{ width: 22, height: 22 }} />
            </div>
            <div>
              <div className="app-dialog-eyebrow" style={{ color: 'var(--accent)' }}>
                Confirm
              </div>
              <h3 className="app-dialog-title">Process text with AI?</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowConfirmGenerate(false)}
            className="app-dialog-close-btn"
            aria-label="Close"
          >
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        <div className="app-dialog-body">
          <p className="app-dialog-desc" style={{ marginBottom: 0 }}>
            Are you sure you want to structure this text into tasks using AI?
          </p>
        </div>

        <div className="app-dialog-footer">
          <button 
            type="button" 
            className="app-dialog-btn-cancel" 
            onClick={() => setShowConfirmGenerate(false)}
          >
            No
          </button>
          <button 
            type="button" 
            className="app-dialog-btn-action" 
            style={{ background: 'var(--accent)', color: '#000' }}
            onClick={() => executeGeneration()}
          >
            Yes, Process
          </button>
        </div>
      </div>
    </div>
  );

  if (step === 'input') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, flex: 1, overflow: 'hidden' }}>
        {showDiscardConfirm && renderDiscardModal()}
        {showConfirmGenerate && renderGenerateConfirmModal()}

        {rateLimitInfo && (
          <AiQuotaModal
            rateLimitInfo={rateLimitInfo}
            selectedModel={selectedModel}
            onSelectModel={updateSelectedModel}
            customApiKey={customApiKey}
            onSaveCustomKey={updateCustomApiKey}
            onRetry={(keyOverride, providerOverride) => {
              clearRateLimit();
              executeGeneration(keyOverride, providerOverride);
            }}
            onSwitchToManual={onSwitchToManual}
            onClose={clearRateLimit}
          />
        )}

        <div 
          className="ai-modal-content-scroll scroll-area"
          style={{ 
            flex: 1, 
            minHeight: 0, 
            overflowY: 'auto', 
            overflowX: 'hidden', 
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            padding: '16px 20px', 
            display: 'flex', 
            flexDirection: 'column' 
          }}
        >
          <div 
            className="ai-modal-info-banner"
            style={{
              padding: '12px 14px', marginBottom: 14,
              background: 'var(--accent-subtle)', border: '1px solid rgba(139,92,246,0.2)',
              borderRadius: 'var(--radius-lg)', fontSize: 13, color: 'var(--text-secondary)',
              lineHeight: 1.5,
              flexShrink: 0,
            }}
          >
            <div 
              className="ai-modal-banner-header"
              style={{ 
                display: 'flex', 
                justifyContent: 'space-between', 
                alignItems: 'center', 
                flexWrap: 'wrap', 
                gap: '6px 12px', 
                marginBottom: 6 
              }}
            >
              <strong style={{ color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}>
                <Sparkles style={{ width: 14, height: 14, flexShrink: 0 }} /> AI Task Structuring
              </strong>
              {isRestoring ? (
                <span className="ai-sync-chip saving">
                  <RefreshCw style={{ width: 11, height: 11, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                  Checking cloud draft…
                </span>
              ) : (rawText.trim().length > 0 || drafts.length > 0) ? (
                <span 
                  className={`ai-sync-chip ${syncStatus === 'saving' ? 'saving' : syncStatus === 'synced' ? 'synced' : 'local'}`}
                  title={syncStatus === 'synced' ? 'Draft synced across devices' : undefined}
                >
                  {syncStatus === 'saving' ? (
                    <>
                      <RefreshCw style={{ width: 11, height: 11, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                      Syncing to cloud…
                    </>
                  ) : syncStatus === 'synced' ? (
                    <>
                      <CloudCheck style={{ width: 12, height: 12, flexShrink: 0 }} />
                      Synced across devices
                    </>
                  ) : (
                    <>
                      <CheckCircle2 style={{ width: 11, height: 11, flexShrink: 0 }} />
                      Draft saved locally
                    </>
                  )}
                </span>
              ) : null}
            </div>
            Describe tasks in plain English, Marathi, or Hinglish. AI will organize the fields for you.
          </div>

          <div style={{ marginBottom: 4, flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginBottom: 6, flexShrink: 0 }}>
              <label className="label" htmlFor="ai-raw-input" style={{ margin: 0 }}>Describe your task(s)</label>
              {!isRestoring && !aiLoading && rawText.trim().length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowDiscardConfirm(true)}
                  disabled={aiLoading}
                  style={{
                    background: 'none', border: 'none', color: 'var(--text-muted)',
                    fontSize: 11, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                    whiteSpace: 'nowrap',
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--high)'; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-muted)'; }}
                >
                  <Trash2 style={{ width: 12, height: 12 }} /> Discard draft
                </button>
              )}
            </div>

            <AutoResizeTextarea
              id="ai-raw-input"
              placeholder={
                isRestoring
                  ? 'Checking and restoring draft from cloud...'
                  : `Examples (English, Marathi, or Hinglish):

1. HOD sir ni sangitla exam timetable tayar karaycha aahe. Subtasks: a) batch count b) room allocation. Aaj submit kela.
2. Follow up with IT floor router repair sathi. Pending aahe karan technician udya yenar.
3. Attach 2 notices to Department Communication ISO File — given by Sachin Oak sir, date 10-07-2026.`
              }
              value={
                isRestoring
                  ? ''
                  : aiLoading
                  ? 'Please wait, structuring your tasks...'
                  : rawText
              }
              onChange={(e) => setRawText(e.target.value)}
              disabled={aiLoading || isRestoring}
              minHeight={240}
              maxHeight={260}
              allowManualResize={true}
              style={{ lineHeight: 1.6, opacity: aiLoading || isRestoring ? 0.6 : 1 }}
            />
            {errors.rawText && <span style={{ fontSize: 11, color: 'var(--high)', marginTop: 6, display: 'block', flexShrink: 0 }}>{errors.rawText}</span>}
            {aiError && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--high)', marginTop: 8, padding: '8px 12px', background: 'var(--high-bg)', borderRadius: 'var(--radius-sm)', flexShrink: 0 }}>
                <AlertCircle style={{ width: 14, height: 14 }} /> {aiError}
              </div>
            )}
          </div>
        </div>

        <div 
          className="ai-modal-bottom-bar"
          style={{ 
            display: 'flex', 
            gap: 12, 
            padding: '14px 20px', 
            borderTop: '1px solid var(--border-subtle)', 
            justifyContent: 'space-between', 
            alignItems: 'center', 
            background: 'var(--bg-surface)', 
            flexShrink: 0,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            Closing will preserve your draft automatically.
          </span>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button 
              className="btn btn-primary" 
              onClick={() => handleGenerate()} 
              disabled={aiLoading || isRestoring} 
              style={{ 
                background: 'var(--accent, #00ff66)',
                color: '#000000',
                fontWeight: 800,
                minHeight: 40,
                padding: '8px 20px',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              {aiLoading ? (
                <><div className="animate-spin" style={{ width: 14, height: 14, border: '2px solid rgba(0,0,0,0.3)', borderTopColor: '#000000', borderRadius: '50%' }} /> Structuring…</>
              ) : (
                <><Sparkles style={{ width: 14, height: 14 }} /> Structure with AI</>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (step === 'success' && saveOutcome) {
    const completeAndClose = () => {
      if (!hasCompletedRef.current) {
        hasCompletedRef.current = true;
        onSaved();
      }
    };

    const handleViewTasks = () => {
      completeAndClose();
      if (pathname !== '/tasks') {
        router.push('/tasks?allTime=true&sort=taskId&order=desc');
      }
    };

    return (
      <TaskConfirmationView
        outcome={saveOutcome}
        onClose={completeAndClose}
        onViewTasks={handleViewTasks}
      />
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0, flex: 1, overflow: 'hidden' }}>
      {showDiscardConfirm && renderDiscardModal()}
      {renderRemoveConfirmModal()}

      {rateLimitInfo && (
        <AiQuotaModal
          rateLimitInfo={rateLimitInfo}
          selectedModel={selectedModel}
          onSelectModel={updateSelectedModel}
          customApiKey={customApiKey}
          onSaveCustomKey={updateCustomApiKey}
          onRetry={(keyOverride, providerOverride) => {
            clearRateLimit();
            executeGeneration(keyOverride, providerOverride);
          }}
          onSwitchToManual={onSwitchToManual}
          onClose={clearRateLimit}
        />
      )}

      <div className="ai-modal-content-scroll scroll-area" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '16px 24px', display: 'flex', flexDirection: 'column', gap: 16 }}>

      <div 
        className="ai-tasks-ready-banner"
        style={{
          display: 'flex', alignItems: 'center', gap: 12,
          padding: '16px', marginBottom: 20,
          background: 'var(--completed-bg)', border: '1px solid rgba(34,197,94,0.2)',
          borderRadius: 'var(--radius-lg)', fontSize: 13,
        }}
      >
        <div className="ai-tasks-ready-main" style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
          <CheckCircle2 className="ai-tasks-ready-icon" style={{ width: 24, height: 24, color: 'var(--completed)', flexShrink: 0 }} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="ai-tasks-ready-title-row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, color: 'var(--completed)' }}>Tasks Ready</span>
              {syncStatus === 'saving' && (
                <span className="ai-sync-chip saving">
                  <RefreshCw style={{ width: 11, height: 11, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                  Syncing to cloud…
                </span>
              )}
              {syncStatus === 'synced' && (
                <span className="ai-sync-chip synced">
                  <CloudCheck style={{ width: 12, height: 12, flexShrink: 0 }} />
                  Synced across devices
                </span>
              )}
              {syncStatus === 'local_only' && (
                <span className="ai-sync-chip local">
                  <CheckCircle2 style={{ width: 11, height: 11, flexShrink: 0 }} />
                  Draft saved locally
                </span>
              )}
            </div>
            <div className="ai-tasks-ready-desc" style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
              Review or edit details before saving.
            </div>
          </div>
        </div>

        <div className="ai-tasks-ready-actions" style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
          <button
            type="button"
            className="ai-btn-edit-prompt"
            onClick={() => setStep('input')}
            style={{
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 'var(--radius-sm, 6px)',
              cursor: 'pointer',
              color: 'var(--text-primary)',
              fontSize: 12,
              fontWeight: 600,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '4px 10px',
              transition: 'all 0.15s ease',
              whiteSpace: 'nowrap',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'var(--bg-hover)';
              e.currentTarget.style.borderColor = 'var(--accent)';
              e.currentTarget.style.color = 'var(--accent)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'var(--bg-elevated)';
              e.currentTarget.style.borderColor = 'var(--border)';
              e.currentTarget.style.color = 'var(--text-primary)';
            }}
            title="Edit the original raw prompt"
          >
            <ArrowLeft style={{ width: 13, height: 13 }} /> Edit Prompt
          </button>
          <button
            type="button"
            className="ai-btn-discard-all"
            onClick={() => setShowDiscardConfirm(true)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              color: 'var(--high)', fontSize: 12, display: 'flex', alignItems: 'center', gap: 4,
              whiteSpace: 'nowrap',
            }}
            title="Discard this draft"
          >
            <Trash2 style={{ width: 12, height: 12 }} /> Discard
          </button>
        </div>
      </div>

      {warning && (
        <div style={{ marginBottom: 20, padding: '12px 16px', background: 'var(--pending-bg)', border: '1px solid rgba(245,158,11,0.2)', borderRadius: 'var(--radius-md)', fontSize: 13, color: 'var(--pending)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertCircle style={{ width: 16, height: 16 }} /> {warning}
        </div>
      )}

      {aiError && (
        <div style={{ marginBottom: 20, padding: '12px 16px', background: 'var(--high-bg)', border: '1px solid rgba(239,68,68,0.2)', borderRadius: 'var(--radius-md)', fontSize: 13, color: 'var(--high)', display: 'flex', alignItems: 'center', gap: 8 }}>
          <AlertCircle style={{ width: 16, height: 16 }} /> {aiError}
        </div>
      )}

      {validationSummary && (
        <div 
          style={{ 
            marginBottom: 20, 
            padding: '12px 16px', 
            background: 'var(--high-bg)', 
            border: '1px solid rgba(239,68,68,0.3)', 
            borderRadius: 'var(--radius-md)', 
            fontSize: 13, 
            color: 'var(--high)', 
            display: 'flex', 
            alignItems: 'center', 
            justifyContent: 'space-between',
            gap: 8 
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle style={{ width: 16, height: 16, flexShrink: 0 }} />
            <span>{validationSummary}</span>
          </div>
          <button
            type="button"
            onClick={() => setValidationSummary(null)}
            style={{ background: 'none', border: 'none', color: 'var(--high)', cursor: 'pointer', padding: 2 }}
            aria-label="Dismiss message"
          >
            <X style={{ width: 14, height: 14 }} />
          </button>
        </div>
      )}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 24, marginBottom: 24 }}>
        {drafts.map((draft, i) => {
          const fieldNames = [
            'title',
            'description',
            'givenBy',
            'contactPerson',
            'date',
            'dueDate',
            'priority',
            'workStatus',
            'reason',
            'remarks',
            'pendingReason',
            'inProgressReason',
            'completedRemarks',
          ];
          const draftErrors: Record<string, string> = {};
          fieldNames.forEach((f) => {
            if (errors[`${i}-${f}`]) {
              draftErrors[f] = errors[`${i}-${f}`];
            }
          });

          const draftKey = draft.id || `ai_preview_${i}`;
          const regenKey = getRegenKey(i);
          const isRegenBoxOpen = activeRegenId === draftKey;
          const isDraftCompleteForAi = Object.keys(validateTaskForm(draft)).length === 0;
          const currentRegenText = regenInstructions[regenKey] || '';
          const regenError = regenErrors[regenKey] || regenErrors[draftKey];
          const regenSuggestion = suggestionsByTask[draftKey];
          const isThisImproving = loadingTaskId === draftKey;
          const isThisApplying = applyingTaskId === draftKey;
          const isRegenBusy = isThisImproving || isThisApplying;

          return (
            <div 
              key={draft.id || i} 
              id={`draft-task-card-${i}`}
              className="card ai-task-draft-card animate-fade-in" 
              style={{ 
                padding: 20, 
                position: 'relative',
                borderTop: '1px solid var(--accent)',
                borderLeft: isRegenBusy ? '2px solid var(--accent)' : undefined,
                transition: 'border 0.2s ease',
                width: '100%',
                maxWidth: '100%',
                minWidth: 0,
                boxSizing: 'border-box',
              }}
            >
              <div 
                style={{ 
                  display: 'flex', 
                  justifyContent: 'space-between', 
                  alignItems: 'center', 
                  marginBottom: 16,
                  paddingBottom: 10,
                  borderBottom: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <h3 
                    style={{ 
                      fontFamily: "'JetBrains Mono', monospace", 
                      fontSize: 13.5, 
                      fontWeight: 900, 
                      letterSpacing: '0.06em', 
                      textTransform: 'uppercase', 
                      color: 'var(--text-primary)', 
                      margin: 0 
                    }}
                  >
                    TASK {i + 1}
                  </h3>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => {
                      if (!isRegenBoxOpen) {
                        openRegen(draftKey, i);
                      }
                    }}
                    disabled={!isDraftCompleteForAi || isRegenBoxOpen || saving || isRegenBusy}
                    style={{
                      background: isRegenBoxOpen && isDraftCompleteForAi ? 'var(--accent-subtle)' : 'transparent',
                      border: '1px solid var(--border)',
                      borderRadius: 'var(--radius-sm, 4px)',
                      padding: '4px 10px',
                      cursor: (!isDraftCompleteForAi || saving || isRegenBusy) ? 'not-allowed' : isRegenBoxOpen ? 'default' : 'pointer',
                      color: !isDraftCompleteForAi ? 'var(--text-muted)' : 'var(--accent)',
                      opacity: (!isDraftCompleteForAi || saving || isRegenBusy) ? 0.45 : 1,
                      fontSize: 12,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      transition: 'all 0.15s ease'
                    }}
                    title={!isDraftCompleteForAi ? 'Fill all required (*) fields to enable Regenerate' : isRegenBoxOpen ? 'Use the × button to close Regenerate' : 'Open Regenerate instruction box'}
                  >
                    <RefreshCw style={{ width: 12, height: 12, animation: isThisImproving ? 'spin 1s linear infinite' : 'none' }} />
                    <span>{isThisImproving ? 'Improving…' : 'Regenerate'}</span>
                  </button>

                  {drafts.length > 1 && (
                    <button 
                      type="button"
                      onClick={() => setRemoveCardIndex(i)}
                      disabled={isRegenBusy || saving}
                      style={{ 
                        background: 'none', 
                        border: 'none', 
                        cursor: 'pointer', 
                        color: 'var(--high)', 
                        fontSize: 12, 
                        fontWeight: 600,
                        display: 'inline-flex', 
                        alignItems: 'center', 
                        gap: 4,
                        padding: '4px 6px',
                        borderRadius: 'var(--radius-sm)',
                        transition: 'opacity 0.15s ease'
                      }}
                      title={`Remove Task ${i + 1}`}
                    >
                      <Trash2 style={{ width: 14, height: 14 }} />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {isRegenBoxOpen && (
                <TaskRegeneratePanel
                  taskNumber={i + 1}
                  inputId={`ai-regen-input-${draftKey}`}
                  instruction={currentRegenText}
                  onInstructionChange={(val) => changeInstruction(draftKey, i, val)}
                  onCancel={() => closeRegen(draftKey, i)}
                  onImprove={(ans) => handlePreviewRegenerateSubmit(draft, draftKey, i, regenKey, isDraftCompleteForAi, ans)}
                  onApply={() => handleApplyPreviewRegenerate(draft, draftKey, i, regenKey)}
                  error={regenError}
                  suggestion={regenSuggestion}
                  clarificationAnswer={clarificationAnswers[draftKey] || ''}
                  onClarificationAnswerChange={(val) =>
                    setClarificationAnswers((prev) => ({ ...prev, [draftKey]: val }))
                  }
                  isImproving={isThisImproving}
                  isApplying={isThisApplying}
                  isDraftComplete={isDraftCompleteForAi}
                />
              )}

              <fieldset
                disabled={isRegenBoxOpen}
                style={{
                  border: 'none',
                  padding: 0,
                  margin: 0,
                  opacity: isRegenBoxOpen ? 0.55 : 1,
                  transition: 'opacity 0.2s ease',
                }}
              >
                <TaskFormFields
                  data={{ ...draft, priority: draft.priority as Priority | '', workStatus: draft.workStatus as WorkStatus | '' }}
                  onChange={(field, val) => handleDraftChange(i, field, val)}
                  errors={draftErrors}
                />
              </fieldset>
            </div>
          );
        })}

        <button
          type="button"
          onClick={handleAddNewTaskManually}
          style={{
            width: '100%',
            padding: '14px 20px',
            background: 'var(--bg-surface)',
            border: '2px dashed var(--border)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            fontSize: 13,
            fontWeight: 700,
            letterSpacing: '0.04em',
            fontFamily: "'JetBrains Mono', monospace",
            textTransform: 'uppercase',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            transition: 'all 0.15s ease'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.borderColor = 'var(--accent)';
            e.currentTarget.style.color = 'var(--accent)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.borderColor = 'var(--border)';
            e.currentTarget.style.color = 'var(--text-secondary)';
          }}
        >
          <Plus style={{ width: 15, height: 15 }} /> Add Another Task
        </button>
      </div>

      {errors.submit && (
        <div style={{ marginBottom: 16, padding: '10px 14px', background: 'var(--high-bg)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: 'var(--radius-md)', fontSize: 13, color: 'var(--high)' }}>
          {errors.submit}
        </div>
      )}

      </div>

      <div 
        className="ai-modal-bottom-bar"
        style={{
          display: 'flex', gap: 10,
          padding: '14px 24px',
          borderTop: '1px solid var(--border-subtle)', justifyContent: 'space-between',
          alignItems: 'center', background: 'var(--bg-elevated)',
          flexShrink: 0,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
          {saving && saveProgress ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, width: '100%', maxWidth: 280 }}>
              <span style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 600 }}>
                Saving {saveProgress.current} of {saveProgress.total} task{saveProgress.total !== 1 ? 's' : ''}…
              </span>
              <div style={{ height: 4, borderRadius: 999, background: 'var(--bg-elevated)', overflow: 'hidden' }}>
                <div
                  style={{
                    height: '100%',
                    width: `${Math.round((saveProgress.current / saveProgress.total) * 100)}%`,
                    background: 'var(--accent)',
                    transition: 'width 0.2s ease',
                  }}
                />
              </div>
            </div>
          ) : errors.submit ? (
            <span role="alert" style={{ fontSize: 12, color: 'var(--high)', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
              <AlertCircle style={{ width: 14, height: 14, flexShrink: 0 }} />
              {errors.submit}
            </span>
          ) : validationSummary ? (
            <span style={{ fontSize: 12, color: 'var(--high)', display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
              <AlertTriangle style={{ width: 14, height: 14, flexShrink: 0 }} />
              {validationSummary}
            </span>
          ) : (
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Closing will preserve your draft automatically.
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button 
            type="button" 
            className="btn btn-ghost" 
            onClick={() => setShowDiscardConfirm(true)} 
            disabled={saving || loadingTaskId !== null || applyingTaskId !== null}
            style={{ color: 'var(--high)' }}
          >
            Discard
          </button>
          <button 
            type="button" 
            className="btn btn-primary" 
            onClick={handleSave} 
            disabled={saving || loadingTaskId !== null || applyingTaskId !== null}
          >
            {saving && saveProgress ? (
              <><div className="animate-spin" style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%' }} /> Saving {saveProgress.current}/{saveProgress.total}…</>
            ) : (
              <><Save style={{ width: 14, height: 14 }} /> Save {drafts.length} Task{drafts.length !== 1 ? 's' : ''}</>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

