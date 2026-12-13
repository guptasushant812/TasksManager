'use client';
import { useState, useCallback, useEffect, useRef } from 'react';
import { TaskDraft } from '@/types/task';
import { apiFetch } from '@/lib/api';
import { fetchTaskInstruction, saveTaskInstruction } from '@/lib/aiDraftService';

export type RegenOutcome = 'direct_improvement' | 'clarification_required' | 'review_changes';
export type RegenSource = 'manual' | 'ai_preview';
export type RegenSyncStatus = 'idle' | 'saving' | 'synced' | 'local_only';

export interface RegenSuggestionState {
  outcome: RegenOutcome;
  intent: string;
  targetFields: string[];
  proposedChanges: Partial<TaskDraft>;
  reasoning: string;
  clarification?: {
    question: string;
    options?: string[];
  };
  baseHash: string;
  isOutdated?: boolean;
}

interface ImproveResponse extends RegenSuggestionState {
  rateLimitExceeded?: boolean;
  apiKeyError?: boolean;
  message?: string;
  error?: string;
}

interface RegenAiPrefs {
  preferredModel: string;
  customProvider: string;
  customApiKey: string;
}

const REGEN_PREFS_TTL_MS = 60_000;
let cachedRegenAiPrefs: RegenAiPrefs | null = null;
let cachedRegenAiPrefsAt = 0;
let inFlightRegenAiPrefs: Promise<RegenAiPrefs | null> | null = null;

async function loadRegenAiPrefs(): Promise<RegenAiPrefs | null> {
  if (cachedRegenAiPrefs && Date.now() - cachedRegenAiPrefsAt < REGEN_PREFS_TTL_MS) {
    return cachedRegenAiPrefs;
  }
  if (!inFlightRegenAiPrefs) {
    inFlightRegenAiPrefs = apiFetch<any>('/api/settings')
      .then((data) => {
        const prov = (data?.activeAiProvider || 'gemini') as string;
        const key = data?.aiKeys && typeof data.aiKeys === 'object'
          ? (data.aiKeys[prov] || data.aiKeys.gemini || data.aiKeys.groq || data.aiKeys.grok || '')
          : '';
        const prefs: RegenAiPrefs = {
          preferredModel: data?.preferredAiModel || 'auto',
          customProvider: prov,
          customApiKey: key,
        };
        cachedRegenAiPrefs = prefs;
        cachedRegenAiPrefsAt = Date.now();
        return prefs;
      })
      .catch(() => null)
      .finally(() => {
        inFlightRegenAiPrefs = null;
      });
  }
  return inFlightRegenAiPrefs;
}

interface ApplyResponse {
  success?: boolean;
  updatedDraft?: Partial<TaskDraft>;
  appliedFields?: string[];
  reconciled?: boolean;
  requiresReview?: boolean;
  outcome?: RegenOutcome;
  intent?: string;
  targetFields?: string[];
  proposedChanges?: Partial<TaskDraft>;
  reasoning?: string;
  clarification?: {
    question: string;
    options?: string[];
  };
  baseHash?: string;
  error?: string;
}

export function useTaskRegenerate(
  source: RegenSource = 'manual',
  onSyncStatus?: (status: RegenSyncStatus) => void
) {
  const [activeRegenId, setActiveRegenId] = useState<string | null>(null);
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<string, string>>({});
  const [loadingTaskId, setLoadingTaskId] = useState<string | null>(null);
  const [applyingTaskId, setApplyingTaskId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [suggestionsByTask, setSuggestionsByTask] = useState<Record<string, RegenSuggestionState>>({});
  const [aiPrefs, setAiPrefs] = useState<{
    preferredModel?: string;
    customProvider?: string;
    customApiKey?: string;
  }>({});

  const saveTimerRef = useRef<NodeJS.Timeout | null>(null);
  const loadedKeysRef = useRef<Set<string>>(new Set());

  const getRegenKey = useCallback(
    (index: number) => (source === 'ai_preview' ? `ai_preview_task_${index}` : `manual_task_${index}`),
    [source]
  );

  useEffect(() => {
    let mounted = true;
    loadRegenAiPrefs().then((prefs) => {
      if (mounted && prefs) {
        setAiPrefs(prefs);
      }
    });

    return () => {
      mounted = false;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, []);

  const clearTaskError = useCallback((key: string) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const setTaskError = useCallback((key: string, msg: string) => {
    setErrors((prev) => ({ ...prev, [key]: msg }));
  }, []);

  const clearSuggestions = useCallback((taskId: string) => {
    setSuggestionsByTask((prev) => {
      if (!prev[taskId]) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    clearTaskError(taskId);
  }, [clearTaskError]);

  const markOutdated = useCallback((taskId: string) => {
    setSuggestionsByTask((prev) => {
      const existing = prev[taskId];
      if (!existing || existing.isOutdated) return prev;
      return {
        ...prev,
        [taskId]: { ...existing, isOutdated: true },
      };
    });
  }, []);

  const loadInstruction = useCallback((index: number) => {
    const key = getRegenKey(index);
    if (loadedKeysRef.current.has(key)) return;
    loadedKeysRef.current.add(key);
    fetchTaskInstruction(key).then((saved) => {
      if (saved) {
        setInstructions((prev) => ({
          ...prev,
          [key]: prev[key] !== undefined ? prev[key] : saved,
        }));
      }
    });
  }, [getRegenKey]);

  const changeInstruction = useCallback((taskId: string, index: number, value: string) => {
    const key = getRegenKey(index);
    setInstructions((prev) => ({ ...prev, [key]: value }));
    markOutdated(taskId);
    clearTaskError(key);
    onSyncStatus?.('saving');

    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(async () => {
      saveTimerRef.current = null;
      const ok = await saveTaskInstruction(key, value);
      if (ok) {
        onSyncStatus?.('synced');
      } else {
        onSyncStatus?.('local_only');
        setTaskError(key, 'Could not sync instruction to cloud. Please check your connection.');
      }
    }, 400);
  }, [getRegenKey, markOutdated, clearTaskError, onSyncStatus, setTaskError]);

  const flushInstruction = useCallback(async (index: number) => {
    const key = getRegenKey(index);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const current = instructions[key];
      if (current !== undefined) {
        onSyncStatus?.('saving');
        const ok = await saveTaskInstruction(key, current);
        onSyncStatus?.(ok ? 'synced' : 'local_only');
      }
    }
  }, [getRegenKey, instructions, onSyncStatus]);

  const clearInstruction = useCallback((index: number) => {
    const key = getRegenKey(index);
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setInstructions((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    clearTaskError(key);
    onSyncStatus?.('saving');
    saveTaskInstruction(key, '').then((ok) => {
      onSyncStatus?.(ok ? 'synced' : 'local_only');
    });
  }, [getRegenKey, clearTaskError, onSyncStatus]);

  const resetAllInstructions = useCallback(() => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    setInstructions({});
    setErrors({});
    setClarificationAnswers({});
    setSuggestionsByTask({});
    setActiveRegenId(null);
  }, []);

  const openRegen = useCallback((taskId: string, index: number) => {
    loadInstruction(index);
    setActiveRegenId(taskId);
  }, [loadInstruction]);

  const closeRegen = useCallback((taskId: string, index: number) => {
    const key = getRegenKey(index);
    flushInstruction(index);
    clearSuggestions(taskId);
    setClarificationAnswers((prev) => {
      if (!prev[taskId]) return prev;
      const next = { ...prev };
      delete next[taskId];
      return next;
    });
    clearTaskError(key);
    setActiveRegenId(null);
  }, [getRegenKey, flushInstruction, clearSuggestions, clearTaskError]);

  const improveTask = useCallback(async ({
    taskId,
    taskIndex,
    draftSnapshot,
    instruction,
    clarificationAnswer,
    previousQuestion,
  }: {
    taskId: string;
    taskIndex: number;
    draftSnapshot: Partial<TaskDraft>;
    instruction: string;
    clarificationAnswer?: string;
    previousQuestion?: string;
  }): Promise<RegenSuggestionState | null> => {
    setLoadingTaskId(taskId);
    clearTaskError(taskId);

    try {
      const res = await apiFetch<ImproveResponse>('/api/regenerate/improve', {
        method: 'POST',
        body: {
          taskIndex,
          source,
          draftSnapshot,
          instruction,
          clarificationAnswer,
          previousQuestion,
          preferredModel: aiPrefs.preferredModel,
          customProvider: aiPrefs.customProvider,
          customApiKey: aiPrefs.customApiKey,
        },
      });

      if (res.apiKeyError || res.rateLimitExceeded) {
        setTaskError(taskId, res.message || 'AI service is temporarily unavailable. Please try again.');
        return null;
      }

      const nextState: RegenSuggestionState = {
        outcome: res.outcome,
        intent: res.intent,
        targetFields: res.targetFields || [],
        proposedChanges: res.proposedChanges || {},
        reasoning: res.reasoning || '',
        clarification: res.clarification,
        baseHash: res.baseHash || '',
        isOutdated: false,
      };

      setSuggestionsByTask((prev) => ({ ...prev, [taskId]: nextState }));
      return nextState;
    } catch (err: any) {
      setTaskError(taskId, err?.message || 'Could not generate improvements. Please try again.');
      return null;
    } finally {
      setLoadingTaskId((prev) => (prev === taskId ? null : prev));
    }
  }, [source, aiPrefs, clearTaskError, setTaskError]);

  const applySuggestions = useCallback(async ({
    taskId,
    taskIndex,
    draftSnapshot,
    proposedChanges,
    baseHash,
    instruction,
  }: {
    taskId: string;
    taskIndex: number;
    draftSnapshot: Partial<TaskDraft>;
    proposedChanges: Partial<TaskDraft>;
    baseHash: string;
    instruction: string;
  }): Promise<{ applied: boolean; updatedDraft?: Partial<TaskDraft> }> => {
    setApplyingTaskId(taskId);
    clearTaskError(taskId);

    try {
      const res = await apiFetch<ApplyResponse>('/api/regenerate/apply', {
        method: 'POST',
        body: {
          taskIndex,
          source,
          draftSnapshot,
          proposedChanges,
          baseHash,
          instruction,
          preferredModel: aiPrefs.preferredModel,
          customProvider: aiPrefs.customProvider,
          customApiKey: aiPrefs.customApiKey,
        },
      });

      if (res.reconciled && res.requiresReview) {
        setSuggestionsByTask((prev) => ({
          ...prev,
          [taskId]: {
            outcome: res.outcome || 'review_changes',
            intent: res.intent || 'reconciled_update',
            targetFields: res.targetFields || [],
            proposedChanges: res.proposedChanges || {},
            reasoning: res.reasoning || 'Updated suggestions to match the latest task details.',
            clarification: res.clarification,
            baseHash: res.baseHash || '',
            isOutdated: false,
          },
        }));
        return { applied: false };
      }

      if (res.success && res.updatedDraft) {
        clearSuggestions(taskId);
        const key = getRegenKey(taskIndex);
        setInstructions((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
        return { applied: true, updatedDraft: res.updatedDraft };
      }

      setTaskError(taskId, res.error || 'Could not apply changes. Please try again.');
      return { applied: false };
    } catch (err: any) {
      setTaskError(taskId, err?.message || 'Could not apply changes. Please try again.');
      return { applied: false };
    } finally {
      setApplyingTaskId((prev) => (prev === taskId ? null : prev));
    }
  }, [source, aiPrefs, clearSuggestions, clearTaskError, getRegenKey, setTaskError]);

  return {
    activeRegenId,
    setActiveRegenId,
    instructions,
    clarificationAnswers,
    setClarificationAnswers,
    loadingTaskId,
    applyingTaskId,
    regenErrors: errors,
    suggestionsByTask,
    getRegenKey,
    setTaskError,
    loadInstruction,
    changeInstruction,
    flushInstruction,
    clearInstruction,
    resetAllInstructions,
    openRegen,
    closeRegen,
    improveTask,
    applySuggestions,
  };
}
