import { TaskDraft } from '@/types/task';
import { apiFetch } from './api';

export interface AiDraftServerState {
  rawText: string;
  step: 'input' | 'preview';
  drafts: TaskDraft[];
  updatedAt?: string;
}

export interface AiDraftResponse {
  draft: AiDraftServerState | null;
  clearedAt?: string | null;
}

/**
 * Counts non-empty numbered tasks (e.g. "1) ..." or "1. ...") in raw AI draft text,
 * falling back to 1 when non-empty unnumbered notes are present.
 */
export function countRawTextTasks(rawText: string): number {
  const trimmed = rawText?.trim();
  if (!trimmed) return 0;

  const lines = rawText.split(/\r?\n/);
  const numberedPrefix = /^\s*\d+\s*[.)]\s*(.*)$/;
  let foundNumbered = false;
  let count = 0;
  let currentHasContent = false;

  for (const line of lines) {
    const match = line.match(numberedPrefix);
    if (match) {
      if (foundNumbered && currentHasContent) {
        count++;
      }
      foundNumbered = true;
      currentHasContent = match[1].trim().length > 0;
    } else if (foundNumbered && line.trim().length > 0) {
      currentHasContent = true;
    }
  }

  if (foundNumbered) {
    if (currentHasContent) count++;
    return count;
  }

  return 1;
}

export async function fetchAiDraftState(): Promise<AiDraftResponse | null> {
  try {
    const res = await apiFetch<AiDraftResponse>('/api/ai-draft/state');
    return res;
  } catch (err) {
    console.warn('Could not fetch AI draft state from server:', err);
    return null;
  }
}

export async function saveAiDraftState(state: {
  rawText: string;
  step: 'input' | 'preview';
  drafts: TaskDraft[];
}): Promise<AiDraftServerState | null> {
  try {
    const res = await apiFetch<{ success: boolean; draft: AiDraftServerState | null }>('/api/ai-draft/state', {
      method: 'PUT',
      body: state,
    });
    return res.draft;
  } catch (err) {
    console.warn('Could not sync AI draft state to server:', err);
    return null;
  }
}

export async function deleteAiDraftState(): Promise<boolean> {
  try {
    await apiFetch('/api/ai-draft/state', {
      method: 'DELETE',
    });
    return true;
  } catch (err) {
    console.warn('Could not delete AI draft state from server:', err);
    return false;
  }
}

export async function fetchManualDraftState(): Promise<{ drafts: TaskDraft[] } | null> {
  try {
    const res = await apiFetch<{ drafts: TaskDraft[] }>('/api/ai-draft/manual-state');
    return res;
  } catch (err) {
    console.warn('Could not fetch manual draft state from server:', err);
    return null;
  }
}

export async function saveManualDraftState(drafts: TaskDraft[]): Promise<boolean> {
  try {
    const res = await apiFetch<{ success: boolean; drafts: TaskDraft[] }>('/api/ai-draft/manual-state', {
      method: 'PUT',
      body: { drafts },
    });
    return !!res?.success;
  } catch (err) {
    console.warn('Could not sync manual draft state to server:', err);
    return false;
  }
}

export async function deleteManualDraftState(): Promise<boolean> {
  try {
    await apiFetch('/api/ai-draft/manual-state', {
      method: 'DELETE',
    });
    return true;
  } catch (err) {
    console.warn('Could not delete manual draft state from server:', err);
    return false;
  }
}

export async function fetchTaskInstruction(taskId: string): Promise<string> {
  if (!taskId) return '';
  try {
    const res = await apiFetch<{ instruction?: string }>(`/api/ai-draft/instruction/${encodeURIComponent(taskId)}`);
    return typeof res?.instruction === 'string' ? res.instruction : '';
  } catch {
    return '';
  }
}

export async function saveTaskInstruction(taskId: string, instruction: string): Promise<boolean> {
  if (!taskId) return false;
  try {
    await apiFetch(`/api/ai-draft/instruction/${encodeURIComponent(taskId)}`, {
      method: 'PUT',
      body: { instruction },
    });
    return true;
  } catch {
    return false;
  }
}
