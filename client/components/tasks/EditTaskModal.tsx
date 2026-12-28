'use client';
import { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Task, Priority, WorkStatus } from '@/types/task';
import { useTasks } from '@/hooks/useTasks';
import { toIsoDate } from '@/lib/dates';
import TaskFormFields from './TaskFormFields';
import { normalizeGivenBy } from '@/lib/normalizeGivenBy';
import { validateSingleField, validateTaskForm } from '@/lib/taskValidation';
import { showSuccessToast } from '@/lib/toast';
import { X, Save, Sparkles, RefreshCw, Check, CloudCheck, CheckCircle2, AlertTriangle } from 'lucide-react';
import { useAiDraft } from '@/hooks/useAiDraft';
import AiQuotaModal from './AiQuotaModal';
import { fetchTaskInstruction, saveTaskInstruction } from '@/lib/aiDraftService';

interface EditTaskModalProps {
  task: Task;
  onClose: () => void;
  onSaved: (message?: string) => void;
}

export default function EditTaskModal({ task, onClose, onSaved }: EditTaskModalProps) {
  const initialData = useMemo(() => ({
    title: task.title || '',
    description: task.description || '',
    givenBy: task.givenBy || '',
    contactPerson: task.contactPerson || '',
    priority: (task.priority || '') as Priority | '',
    workStatus: (task.workStatus || '') as WorkStatus | '',
    reason: task.reason || '',
    remarks: task.remarks || '',
    inProgressReason: task.inProgressReason || (task.workStatus === 'InProgress' ? task.reason : '') || '',
    pendingReason: task.pendingReason || (task.workStatus === 'Pending' ? task.reason : '') || '',
    completedRemarks: task.completedRemarks || (task.workStatus === 'Completed' ? task.remarks : '') || '',
    date: toIsoDate(task.date),
    dueDate: task.dueDate ? toIsoDate(task.dueDate) : '',
  }), [task]);

  const editDraftKey = `tasksmanager_edit_draft_${task.taskId || task._id}`;

  const [data, setData] = useState<typeof initialData>(() => {
    if (typeof window === 'undefined') return initialData;
    try {
      const saved = sessionStorage.getItem(editDraftKey);
      if (saved) return { ...initialData, ...JSON.parse(saved) };
    } catch {}
    return initialData;
  });

  const currentTaskIdRef = useRef(task._id);
  useEffect(() => {
    if (task._id !== currentTaskIdRef.current) {
      currentTaskIdRef.current = task._id;
      try {
        const saved = sessionStorage.getItem(editDraftKey);
        setData(saved ? { ...initialData, ...JSON.parse(saved) } : initialData);
      } catch {
        setData(initialData);
      }
    }
  }, [task._id, initialData, editDraftKey]);

  const isDirty = useMemo(() => {
    return (
      (data.title || '') !== initialData.title ||
      (data.description || '') !== initialData.description ||
      (data.givenBy || '') !== initialData.givenBy ||
      (data.contactPerson || '') !== initialData.contactPerson ||
      (data.priority || '') !== initialData.priority ||
      (data.workStatus || '') !== initialData.workStatus ||
      (data.date || '') !== initialData.date ||
      (data.dueDate || '') !== initialData.dueDate ||
      (data.inProgressReason || '') !== initialData.inProgressReason ||
      (data.pendingReason || '') !== initialData.pendingReason ||
      (data.completedRemarks || '') !== initialData.completedRemarks
    );
  }, [data, initialData]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (isDirty) {
        sessionStorage.setItem(editDraftKey, JSON.stringify(data));
      } else {
        sessionStorage.removeItem(editDraftKey);
      }
    } catch {}
  }, [data, isDirty, editDraftKey]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const { updateTask } = useTasks();

  const [isRegenOpen, setIsRegenOpen] = useState(false);
  const [regenSuccess, setRegenSuccess] = useState(false);
  const regenSuccessTimerRef = useRef<NodeJS.Timeout | null>(null);
  const taskKey = task.taskId || task._id;
  const [regenInstruction, setRegenInstruction] = useState(() => {
    if (typeof window === 'undefined') return '';
    return sessionStorage.getItem(`tasksmanager_regen_inst_${taskKey}`) || '';
  });
  const [isRestoringInstruction, setIsRestoringInstruction] = useState(true);
  const [instructionSyncStatus, setInstructionSyncStatus] = useState<'idle' | 'saving' | 'synced' | 'local_only'>('idle');
  const lastSavedInstructionRef = useRef<string>('');
  const saveInstructionTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isInstructionHydratedRef = useRef(false);

  useEffect(() => {
    const key = task.taskId || task._id;
    let active = true;
    setIsRestoringInstruction(true);
    isInstructionHydratedRef.current = false;

    const cached = typeof window !== 'undefined' ? sessionStorage.getItem(`tasksmanager_regen_inst_${key}`) || '' : '';
    setRegenInstruction(cached);
    if (cached) {
      setInstructionSyncStatus('local_only');
    }

    fetchTaskInstruction(key)
      .then((cloudInstruction) => {
        if (!active) return;
        if (typeof cloudInstruction === 'string' && cloudInstruction) {
          setRegenInstruction(cloudInstruction);
          lastSavedInstructionRef.current = cloudInstruction;
          setInstructionSyncStatus('synced');
          if (typeof window !== 'undefined') {
            sessionStorage.setItem(`tasksmanager_regen_inst_${key}`, cloudInstruction);
          }
        } else {
          if (!cached) {
            setRegenInstruction('');
            lastSavedInstructionRef.current = '';
            setInstructionSyncStatus('idle');
          }
        }
      })
      .catch(() => {
        if (!active) return;
        if (!cached) setInstructionSyncStatus('idle');
      })
      .finally(() => {
        if (active) {
          setIsRestoringInstruction(false);
          isInstructionHydratedRef.current = true;
        }
      });

    return () => {
      active = false;
      if (saveInstructionTimerRef.current) {
        clearTimeout(saveInstructionTimerRef.current);
      }
      if (regenSuccessTimerRef.current) {
        clearTimeout(regenSuccessTimerRef.current);
      }
    };
  }, [task.taskId, task._id]);

  useEffect(() => {
    if (!isInstructionHydratedRef.current || isRestoringInstruction) return;

    const key = task.taskId || task._id;
    const trimmed = regenInstruction.trim();

    if (!trimmed) {
      if (lastSavedInstructionRef.current) {
        saveTaskInstruction(key, '');
        if (typeof window !== 'undefined') {
          sessionStorage.removeItem(`tasksmanager_regen_inst_${key}`);
        }
        lastSavedInstructionRef.current = '';
      }
      setInstructionSyncStatus('idle');
      return;
    }

    if (trimmed === lastSavedInstructionRef.current) {
      return;
    }

    if (typeof window !== 'undefined') {
      sessionStorage.setItem(`tasksmanager_regen_inst_${key}`, regenInstruction);
    }

    setInstructionSyncStatus('saving');
    if (saveInstructionTimerRef.current) {
      clearTimeout(saveInstructionTimerRef.current);
    }

    saveInstructionTimerRef.current = setTimeout(async () => {
      const saved = await saveTaskInstruction(key, trimmed);
      if (saved) {
        lastSavedInstructionRef.current = trimmed;
        setInstructionSyncStatus('synced');
      } else {
        setInstructionSyncStatus('local_only');
      }
    }, 700);

    return () => {
      if (saveInstructionTimerRef.current) {
        clearTimeout(saveInstructionTimerRef.current);
      }
    };
  }, [regenInstruction, task.taskId, task._id, isRestoringInstruction]);

  const instructionValidation = useMemo(() => {
    const trimmed = regenInstruction.trim();
    if (!trimmed) {
      return {
        isValid: false,
        hint: '',
      };
    }
    const words = trimmed.split(/\s+/).filter(Boolean);

    if (words.length < 2 || trimmed.length < 5) {
      return {
        isValid: false,
        hint: 'Minimum 2 words required',
      };
    }

    return {
      isValid: true,
      hint: '',
    };
  }, [regenInstruction]);
  const [showUpdateConfirm, setShowUpdateConfirm] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const aiNoticeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const contentScrollRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const savingRef = useRef(saving);
  savingRef.current = saving;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const showUpdateConfirmRef = useRef(showUpdateConfirm);
  showUpdateConfirmRef.current = showUpdateConfirm;
  const showDiscardConfirmRef = useRef(showDiscardConfirm);
  showDiscardConfirmRef.current = showDiscardConfirm;
  const isRegenOpenRef = useRef(isRegenOpen);
  isRegenOpenRef.current = isRegenOpen;
  const isRegeneratingRef = useRef(false);

  const requestClose = () => {
    if (savingRef.current || isRegeneratingRef.current) return;
    if (isDirtyRef.current) {
      setShowDiscardConfirm(true);
      return;
    }
    onCloseRef.current();
  };

  useEffect(() => {
    setMounted(true);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    if (contentScrollRef.current) {
      contentScrollRef.current.scrollTop = 0;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingRef.current && !isRegeneratingRef.current) {
        if (isRegenOpenRef.current) {
          setIsRegenOpen(false);
        } else if (showUpdateConfirmRef.current) {
          setShowUpdateConfirm(false);
        } else if (showDiscardConfirmRef.current) {
          setShowDiscardConfirm(false);
        } else {
          requestClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      if (aiNoticeTimeoutRef.current) clearTimeout(aiNoticeTimeoutRef.current);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const {
    regeneratingIndex,
    error: aiError,
    rateLimitInfo,
    selectedModel,
    customApiKey,
    updateSelectedModel,
    updateCustomApiKey,
    clearRateLimit,
    regenerateSingleDraft,
    setError: setAiError,
  } = useAiDraft();

  const isRegenerating = regeneratingIndex === 0;
  isRegeneratingRef.current = isRegenerating;
  const canRegenerate = instructionValidation.isValid && !isRegenerating;

  function handleChange(field: string, value: string) {
    if (field === 'dueDate' && value && data.date && value < data.date) {
      setData((d) => ({ ...d, dueDate: '' }));
      setErrors((e) => ({ ...e, dueDate: 'Cannot be before task date' }));
      return;
    }
    if (field === 'date' && value && data.dueDate && data.dueDate < value) {
      setData((d) => ({ ...d, date: value, dueDate: '' }));
      setErrors((e) => ({ ...e, dueDate: 'Cannot be before task date' }));
      return;
    }

    setData((d) => ({ ...d, [field]: value }));

    const updatedData = { ...data, [field]: value };
    const err = validateSingleField(field, value, updatedData);
    setErrors((e) => {
      const n = { ...e };
      if (err) {
        n[field] = err;
        if (field === 'pendingReason' && updatedData.workStatus === 'Pending') n.reason = err;
        if (field === 'inProgressReason' && updatedData.workStatus === 'InProgress') n.reason = err;
        if (field === 'completedRemarks' && updatedData.workStatus === 'Completed') n.remarks = err;
      } else {
        delete n[field];
        if (field === 'pendingReason') delete n.reason;
        if (field === 'inProgressReason') delete n.reason;
        if (field === 'completedRemarks') delete n.remarks;
      }
      if (field === 'dueDate' && !err) {
        delete n.dueDate;
      }
      if (field === 'date' && (!updatedData.dueDate || (value && updatedData.dueDate >= value))) {
        delete n.dueDate;
      }
      return n;
    });
  }

  function validate(): boolean {
    const errs = validateTaskForm(data);
    setErrors(errs);
    return Object.keys(errs).length === 0;
  }

  async function handleRegenerate(keyOverride?: string, providerOverride?: string) {
    if (!canRegenerate) return;
    const key = task.taskId || task._id;
    const trimmed = regenInstruction.trim();

    saveTaskInstruction(key, trimmed);
    lastSavedInstructionRef.current = trimmed;
    setInstructionSyncStatus('synced');
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(`tasksmanager_regen_inst_${key}`, trimmed);
    }

    const result = await regenerateSingleDraft(
      data,
      0,
      trimmed,
      data.description,
      keyOverride,
      providerOverride
    );
    if (result) {
      setData((prev) => ({
        ...prev,
        ...result,
        date: result.date ? toIsoDate(result.date) : prev.date,
        dueDate: result.dueDate ? toIsoDate(result.dueDate) : prev.dueDate,
      }));
      setErrors({});
      setRegenSuccess(true);

      setAiNotice('AI suggestions applied');
      showSuccessToast('AI suggestions applied to your task');
      if (aiNoticeTimeoutRef.current) clearTimeout(aiNoticeTimeoutRef.current);
      aiNoticeTimeoutRef.current = setTimeout(() => {
        setAiNotice(null);
      }, 3500);
    }
  }

  function handleTriggerUpdate() {
    if (!isDirty || saving) return;
    if (!validate()) {
      setTimeout(() => {
        const firstErr = contentScrollRef.current?.querySelector('span[style*="var(--high)"]');
        if (firstErr) {
          firstErr.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 20);
      return;
    }
    setShowUpdateConfirm(true);
  }

  async function handleSave() {
    setSaving(true);
    const status = (data.workStatus || 'Pending') as WorkStatus;
    const ipReason = data.inProgressReason !== undefined ? data.inProgressReason : (status === 'InProgress' ? data.reason : '');
    const pReason = data.pendingReason !== undefined ? data.pendingReason : (status === 'Pending' ? data.reason : '');
    const cRemarks = data.completedRemarks !== undefined ? data.completedRemarks : (status === 'Completed' ? data.remarks : '');

    try {
      await updateTask(task._id, {
        ...data,
        givenBy: normalizeGivenBy(data.givenBy),
        priority: (data.priority || 'Medium') as Priority,
        workStatus: status,
        inProgressReason: ipReason,
        pendingReason: pReason,
        completedRemarks: cRemarks,
        reason: status === 'InProgress' ? ipReason : status === 'Pending' ? pReason : '',
        remarks: status === 'Completed' ? cRemarks : '',
        date: new Date(data.date).toISOString(),
        dueDate: data.dueDate ? new Date(data.dueDate).toISOString() : undefined,
      });

      const key = task.taskId || task._id;
      saveTaskInstruction(key, '');
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem(`tasksmanager_regen_inst_${key}`);
        sessionStorage.removeItem(editDraftKey);
      }
      setRegenInstruction('');
      lastSavedInstructionRef.current = '';
      setInstructionSyncStatus('idle');

      setShowUpdateConfirm(false);
      onSaved(`Task ${task.taskId} updated successfully`);
    } catch (err) {
      setErrors({ submit: err instanceof Error ? err.message : 'Failed to update task' });
      setShowUpdateConfirm(false);
    } finally {
      setSaving(false);
    }
  }

  const renderUpdateConfirmModal = () => (
    <div
      className="app-dialog-overlay"
      style={{ zIndex: 1100 }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-task-update-title"
    >
      <div 
        className="app-dialog-box animate-slide-up" 
        onClick={(e) => e.stopPropagation()} 
        style={{
          maxWidth: 420,
          width: 'min(420px, calc(100vw - 24px))',
          marginInline: 'clamp(12px, 3vw, 16px)',
          borderRadius: 14,
          overflow: 'hidden',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border)',
          boxShadow: '0 20px 48px -12px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.05)',
        }}
      >
        <div className="app-dialog-accent-bar app-dialog-accent-success" style={{ height: 2.5 }} />
        
        <div
          className="app-dialog-header"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
          }}
        >
          <h3
            id="confirm-task-update-title"
            className="app-dialog-title"
            style={{
              fontSize: 16,
              fontWeight: 600,
              color: 'var(--text-primary)',
              margin: 0,
              letterSpacing: '-0.01em',
            }}
          >
            Confirm Task Update?
          </h3>
          <button 
            type="button" 
            onClick={() => !saving && setShowUpdateConfirm(false)} 
            className="app-dialog-close-btn"
            aria-label="Close confirmation dialog"
            disabled={saving}
            style={{ padding: 4 }}
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <div style={{ padding: '16px 20px', background: 'var(--bg-surface)' }}>
          <div
            className="app-dialog-card"
            style={{
              margin: 0,
              padding: '12px 14px',
              borderRadius: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              background: 'rgba(255, 255, 255, 0.03)',
              border: '1px solid var(--border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Task ID</span>
              <span style={{
                fontFamily: 'var(--font-mono, JetBrains Mono, monospace)',
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--accent, #10b981)',
                background: 'var(--accent-subtle, rgba(16, 185, 129, 0.12))',
                padding: '2px 8px',
                borderRadius: 4,
                letterSpacing: '0.02em',
              }}>
                {task.taskId}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', paddingTop: 1 }}>Title</span>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  textAlign: 'right',
                  maxWidth: '260px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                title={data.title}
              >
                {data.title}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Status</span>
              <span style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12.5,
                fontWeight: 600,
                color: data.workStatus === 'Completed' ? '#34d399' : data.workStatus === 'InProgress' ? '#60a5fa' : '#fbbf24',
              }}>
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: data.workStatus === 'Completed' ? '#34d399' : data.workStatus === 'InProgress' ? '#60a5fa' : '#fbbf24',
                  }}
                />
                {data.workStatus || 'Pending'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Priority</span>
              <span style={{
                fontSize: 12,
                fontWeight: 600,
                color: data.priority === 'High' ? '#f43f5e' : data.priority === 'Medium' ? '#a78bfa' : '#38bdf8',
                background: data.priority === 'High' ? 'rgba(244, 63, 94, 0.12)' : data.priority === 'Medium' ? 'rgba(167, 139, 250, 0.12)' : 'rgba(56, 189, 248, 0.12)',
                padding: '2px 8px',
                borderRadius: 4,
              }}>
                {data.priority || 'Medium'}
              </span>
            </div>
          </div>
        </div>

        <div
          className="app-dialog-footer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 10,
            padding: '12px 20px 16px',
            borderTop: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
          }}
        >
          <button 
            type="button" 
            className="app-dialog-btn-cancel" 
            onClick={() => setShowUpdateConfirm(false)}
            disabled={saving}
            style={{
              height: 38,
              minHeight: 38,
              padding: '0 16px',
              fontSize: 13,
              borderRadius: 8,
              cursor: 'pointer',
            }}
          >
            Cancel
          </button>
          <button 
            type="button" 
            className="app-dialog-btn-action" 
            style={{
              height: 38,
              minHeight: 38,
              padding: '0 18px',
              fontSize: 13,
              fontWeight: 600,
              background: 'var(--accent, #10b981)',
              color: '#042416',
              borderRadius: 8,
              border: 'none',
              cursor: saving ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }} 
            onClick={handleSave}
            disabled={saving}
          >
            {saving ? (
              <>
                <div className="animate-spin" style={{ width: 14, height: 14, border: '2px solid rgba(0,0,0,0.2)', borderTopColor: '#000', borderRadius: '50%' }} />
                <span>Saving…</span>
              </>
            ) : (
              <span>Save Changes</span>
            )}
          </button>
        </div>
      </div>
    </div>
  );

  const renderDiscardConfirmModal = () => (
    <div
      className="app-dialog-overlay"
      style={{ zIndex: 1150 }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-discard-edit-title"
    >
      <div
        className="app-dialog-box animate-slide-up"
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
              <h3 id="confirm-discard-edit-title" className="app-dialog-title">
                Discard unsaved changes?
              </h3>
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
            You have unsaved edits for task {task.taskId}. Closing now will discard all changes you made.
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
              try {
                sessionStorage.removeItem(editDraftKey);
              } catch {}
              setShowDiscardConfirm(false);
              onCloseRef.current();
            }}
          >
            Discard Changes
          </button>
        </div>
      </div>
    </div>
  );

  const renderRegenModal = () => (
    <div
      className="app-dialog-overlay"
      style={{
        zIndex: 1200,
        background: 'rgba(3, 7, 18, 0.88)',
        backdropFilter: 'blur(16px)',
        WebkitBackdropFilter: 'blur(16px)',
      }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="regen-dialog-title"
    >
      <div
        className="app-dialog-box animate-slide-up"
        onClick={(e) => e.stopPropagation()}
        style={{
          maxWidth: 720,
          width: 'min(720px, calc(100vw - 28px))',
          marginInline: 'clamp(12px, 3vw, 16px)',
          borderRadius: 14,
          overflow: 'hidden',
          background: 'var(--bg-elevated)',
          border: '1px solid var(--border)',
          boxShadow: '0 24px 64px -12px rgba(0, 0, 0, 0.75), 0 0 0 1px rgba(255, 255, 255, 0.06)',
        }}
      >
        <div className="app-dialog-accent-bar app-dialog-accent-success" style={{ height: 2.5 }} />

        {regenSuccess ? (
          <div
            className="animate-fade-in"
            style={{
              padding: '44px 24px',
              background: 'var(--bg-surface)',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 14,
            }}
          >
            <div
              className="animate-slide-up"
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'rgba(16, 185, 129, 0.14)',
                border: '1px solid rgba(16, 185, 129, 0.35)',
                color: '#34d399',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                boxShadow: '0 0 24px rgba(16, 185, 129, 0.25)',
              }}
            >
              <CheckCircle2 style={{ width: 28, height: 28 }} />
            </div>
            <div className="animate-slide-up">
              <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-primary)' }}>
                Regenerated Successfully
              </h3>
              <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>
                AI suggestions have been applied to <strong style={{ color: '#34d399' }}>{task.taskId}</strong>.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary animate-fade-in"
              onClick={() => {
                if (regenSuccessTimerRef.current) clearTimeout(regenSuccessTimerRef.current);
                setIsRegenOpen(false);
                setRegenSuccess(false);
              }}
              style={{ marginTop: 4, minWidth: 110 }}
            >
              Done
            </button>
          </div>
        ) : (
          <>
        <div
          className="app-dialog-header"
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            padding: '16px 20px 14px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-elevated)',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
            <div
              style={{
                width: 38,
                height: 38,
                borderRadius: 10,
                background: 'rgba(16, 185, 129, 0.14)',
                color: 'var(--accent, #10b981)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Sparkles style={{ width: 18, height: 18 }} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <h3
                id="regen-dialog-title"
                style={{
                  fontSize: 16,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  margin: 0,
                  letterSpacing: '-0.01em',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Regenerate with AI
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, flexWrap: 'wrap' }}>
                <span
                  style={{
                    fontSize: 11,
                    color: 'var(--accent)',
                    fontFamily: 'JetBrains Mono, monospace',
                    fontWeight: 600,
                  }}
                >
                  {task.taskId}
                </span>

                {isRestoringInstruction ? (
                  <span className="ai-sync-chip saving">
                    <RefreshCw style={{ width: 11, height: 11, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                    Checking cloud draft…
                  </span>
                ) : regenInstruction.trim().length > 0 ? (
                  <span
                    className={`ai-sync-chip ${instructionSyncStatus === 'saving' ? 'saving' : instructionSyncStatus === 'synced' ? 'synced' : 'local'}`}
                    title={instructionSyncStatus === 'synced' ? 'Instruction synced across devices' : undefined}
                  >
                    {instructionSyncStatus === 'saving' ? (
                      <>
                        <RefreshCw style={{ width: 11, height: 11, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                        Syncing to cloud…
                      </>
                    ) : instructionSyncStatus === 'synced' ? (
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
            </div>
          </div>

          <button
            type="button"
            onClick={() => !isRegenerating && setIsRegenOpen(false)}
            className="app-dialog-close-btn"
            aria-label="Close regeneration dialog"
            disabled={isRegenerating}
            style={{
              padding: 8,
              borderRadius: 8,
              minWidth: 36,
              minHeight: 36,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        <div style={{ padding: '18px 20px', background: 'var(--bg-surface)', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <label
              htmlFor="regen-instruction-textarea"
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                margin: 0,
              }}
            >
              Instructions or Guidance
            </label>
            {instructionValidation.hint ? (
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 500,
                  color: '#f59e0b',
                  transition: 'color 0.15s ease',
                }}
              >
                {instructionValidation.hint}
              </span>
            ) : null}
          </div>

          <textarea
            id="regen-instruction-textarea"
            value={regenInstruction}
            onChange={(e) => setRegenInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                if (canRegenerate) handleRegenerate();
              }
            }}
            placeholder="Please note add the point of counting, clarify next steps..."
            rows={6}
            className="input"
            style={{
              width: '100%',
              minHeight: 'clamp(120px, 24vh, 180px)',
              maxHeight: 'min(42vh, 320px)',
              fontSize: 14,
              lineHeight: 1.55,
              padding: '12px 14px',
              borderRadius: 8,
              border: `1px solid ${regenInstruction.trim() && !instructionValidation.isValid ? 'rgba(245, 158, 11, 0.45)' : 'var(--border)'}`,
              background: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              resize: 'vertical',
            }}
            disabled={isRegenerating}
            autoFocus
          />

          <p className="regen-desktop-tip" style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: 0, lineHeight: 1.4 }}>
            Tip: Press <kbd style={{ padding: '2px 6px', borderRadius: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 10 }}>Ctrl</kbd> + <kbd style={{ padding: '2px 6px', borderRadius: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border)', fontSize: 10 }}>Enter</kbd> to regenerate quickly.
          </p>

          {aiError && (
            <div
              role="alert"
              style={{
                padding: '10px 14px',
                background: 'var(--high-bg)',
                border: '1px solid rgba(239, 68, 68, 0.25)',
                borderRadius: 8,
                fontSize: 12.5,
                color: 'var(--high)',
              }}
            >
              {aiError}
            </div>
          )}
        </div>

        <div className="regen-modal-footer">
          <button
            type="button"
            className="app-dialog-btn-cancel"
            onClick={() => setIsRegenOpen(false)}
            disabled={isRegenerating}
            style={{
              height: 38,
              minHeight: 38,
              padding: '0 18px',
              fontSize: 13,
              borderRadius: 8,
              cursor: isRegenerating ? 'not-allowed' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            className="app-dialog-btn-action"
            onClick={() => canRegenerate && handleRegenerate()}
            disabled={!canRegenerate}
            style={{
              height: 38,
              minHeight: 38,
              padding: '0 20px',
              fontSize: 13,
              fontWeight: 600,
              background: canRegenerate ? 'var(--accent, #10b981)' : 'var(--bg-hover, #242738)',
              color: canRegenerate ? '#042416' : 'var(--text-muted, #8b92a5)',
              borderRadius: 8,
              border: 'none',
              cursor: canRegenerate ? 'pointer' : 'not-allowed',
              opacity: canRegenerate ? 1 : 0.45,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              transition: 'all 0.15s ease',
            }}
            title={!canRegenerate ? (instructionValidation.hint || 'Minimum 2 words required') : 'Regenerate with AI'}
          >
            {isRegenerating ? (
              <>
                <RefreshCw className="animate-spin" style={{ width: 14, height: 14 }} />
                <span>Regenerating…</span>
              </>
            ) : (
              <>
                <Sparkles style={{ width: 14, height: 14 }} />
                <span>Regenerate</span>
              </>
            )}
          </button>
        </div>
          </>
        )}
      </div>
    </div>
  );

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div className="modal-overlay">
      {showUpdateConfirm && renderUpdateConfirmModal()}
      {showDiscardConfirm && renderDiscardConfirmModal()}
      {isRegenOpen && renderRegenModal()}
      {rateLimitInfo && (
        <AiQuotaModal
          rateLimitInfo={rateLimitInfo}
          selectedModel={selectedModel}
          onSelectModel={updateSelectedModel}
          customApiKey={customApiKey}
          onSaveCustomKey={updateCustomApiKey}
          onRetry={(keyOverride, providerOverride) => {
            clearRateLimit();
            handleRegenerate(keyOverride, providerOverride);
          }}
          onClose={clearRateLimit}
        />
      )}
      
      <div 
        className="modal-box new-task-modal-box animate-slide-up" 
        style={{ 
          maxWidth: 780, 
          width: 'min(780px, 96vw)', 
          maxHeight: 'min(92dvh, 880px)', 
          display: 'flex', 
          flexDirection: 'column', 
          overflow: 'hidden', 
          padding: 0,
          margin: 'auto 0',
          marginInline: 0,
        }}
      >
        <div className="new-task-modal-header">
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingInlineEnd: 8, flexWrap: 'wrap', gap: 10, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
              <div>
                <h2 className="new-task-modal-title">Edit Task</h2>
                <p
                  className="new-task-modal-subtitle"
                  style={{ fontSize: 12, color: 'var(--accent)', marginTop: 2, fontFamily: 'JetBrains Mono, monospace', fontWeight: 600 }}
                >
                  {task.taskId}
                </p>
              </div>
              {aiNotice && (
                <span className="animate-fade-in" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500, color: '#34d399', background: 'rgba(16, 185, 129, 0.12)', padding: '3px 8px', borderRadius: 'var(--radius-sm, 6px)', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                  <Check style={{ width: 12, height: 12, strokeWidth: 2.5 }} />
                  {aiNotice}
                </span>
              )}
            </div>
            
            <div>
              <button
                type="button"
                onClick={() => {
                  if (regenSuccessTimerRef.current) clearTimeout(regenSuccessTimerRef.current);
                  setRegenSuccess(false);
                  setIsRegenOpen(true);
                }}
                className="btn btn-ghost"
                style={{ 
                  fontSize: 12, 
                  color: 'var(--accent)', 
                  display: 'flex', 
                  alignItems: 'center', 
                  gap: 6,
                  padding: '6px 12px',
                  border: '1px dashed var(--accent)',
                  borderRadius: 6,
                  cursor: isRegenerating ? 'not-allowed' : 'pointer',
                  whiteSpace: 'nowrap',
                }}
                disabled={isRegenerating}
                title="Regenerate task fields with AI"
              >
                {isRegenerating ? (
                  <RefreshCw className="animate-spin" style={{ width: 14, height: 14 }} />
                ) : (
                  <Sparkles style={{ width: 14, height: 14 }} />
                )}
                <span>Regenerate with AI</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={requestClose}
            disabled={saving || isRegenerating}
            className="new-task-close-btn"
            aria-label="Close edit task modal"
            title="Close"
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <div ref={contentScrollRef} className="modal-body-content scroll-area" style={{ padding: '16px 24px', flex: 1, minHeight: 0, overflowY: 'auto' }}>

          {aiError && (
            <div role="alert" style={{ marginBottom: 16, padding: '10px 14px', background: 'var(--high-bg)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: 'var(--radius-md)', fontSize: 13, color: 'var(--high)' }}>
              {aiError}
            </div>
          )}

          <div style={{ opacity: isRegenerating ? 0.6 : 1, transition: 'opacity 0.2s', pointerEvents: isRegenerating ? 'none' : 'auto' }}>
            <TaskFormFields data={data} onChange={handleChange} errors={errors} />
          </div>

          {errors.submit && (
            <div role="alert" style={{ marginTop: 16, padding: '10px 14px', background: 'var(--high-bg)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: 'var(--radius-md)', fontSize: 13, color: 'var(--high)' }}>
              {errors.submit}
            </div>
          )}
        </div>

        <div className="edit-task-modal-footer" style={{ padding: '14px 24px', borderTop: 'var(--border-width-layout) solid var(--border)', background: 'var(--bg-elevated)', display: 'flex', gap: 10, justifyContent: 'flex-end', flexShrink: 0 }}>
          <button type="button" className="btn btn-ghost" onClick={requestClose} disabled={saving || isRegenerating}>Cancel</button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleTriggerUpdate}
            disabled={saving || !isDirty}
            title={!isDirty ? 'No changes made' : 'Update Task'}
          >
            {saving ? (
              <><div className="animate-spin" style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%' }} /> Saving…</>
            ) : (
              <><Save style={{ width: 14, height: 14 }} /> Update Task</>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
