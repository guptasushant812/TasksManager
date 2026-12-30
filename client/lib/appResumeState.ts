import { Task, TaskFilters } from '@/types/task';
import { readSharedSession } from '@/lib/sessionManager';

export type NewTaskModalMode = 'manual' | 'ai' | null;
export type FilterScopeKey = 'dashboard' | 'tasks' | 'followUps';
export type TaskPanelScope = 'dashboard' | 'tasks' | 'followup';
export type TaskPanelType = 'edit' | 'followup' | 'followupAdd';

const STORAGE_KEYS = {
  ROUTE: 'tasksmanager_resume_route_v1',
  MODAL: 'tasksmanager_resume_modal_v1',
  FILTERS: 'tasksmanager_resume_filters_v1',
  SETTINGS_TAB: 'tasksmanager_resume_settings_tab_v1',
  SHARING_TAB: 'tasksmanager_resume_sharing_tab_v1',
  TASK_PANEL: 'tasksmanager_resume_task_panel_v1',
} as const;

export const AI_PENDING_DRAFT_KEY = 'tasksmanager_ai_draft_pending_v1';
export const MANUAL_DRAFT_LOCAL_KEY = 'tasksmanager_manual_draft_local';

const ALL_RESUME_AND_DRAFT_KEYS = [
  STORAGE_KEYS.ROUTE,
  STORAGE_KEYS.MODAL,
  STORAGE_KEYS.FILTERS,
  STORAGE_KEYS.SETTINGS_TAB,
  STORAGE_KEYS.SHARING_TAB,
  STORAGE_KEYS.TASK_PANEL,
  AI_PENDING_DRAFT_KEY,
  MANUAL_DRAFT_LOCAL_KEY,
] as const;

const RUNTIME_RESTORED_KEY = 'tasksmanager_runtime_restored_v1';

interface SessionScopedPayload {
  loginAt: number;
  updatedAt: number;
}

interface SavedRoutePayload extends SessionScopedPayload {
  path: string;
}

interface SavedModalPayload extends SessionScopedPayload {
  isOpen: boolean;
  mode: NewTaskModalMode;
}

interface SavedFiltersPayload extends SessionScopedPayload {
  dashboard?: TaskFilters;
  tasks?: TaskFilters;
  followUps?: TaskFilters;
}

interface SavedSettingsTabPayload extends SessionScopedPayload {
  tab: string;
}

interface SavedTaskPanelPayload extends SessionScopedPayload {
  scope: TaskPanelScope;
  type: TaskPanelType;
  task: Task;
}

export function getActiveLoginAt(): number | null {
  if (typeof window === 'undefined') return null;
  const session = readSharedSession();
  if (!session || !session.token || !session.loginAt) return null;
  return session.loginAt;
}

function readJson<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

function removeKey(key: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(key);
  } catch {}
}

function isMatchingSession(payload: SessionScopedPayload | null): boolean {
  if (!payload || typeof payload.loginAt !== 'number') return false;
  const loginAt = getActiveLoginAt();
  if (!loginAt) return false;
  return payload.loginAt === loginAt;
}

export function isPublicAppPath(path?: string | null): boolean {
  if (!path) return false;
  return (
    path === '/status' ||
    path.startsWith('/status/') ||
    path === '/_not-found' ||
    path.startsWith('/_not-found')
  );
}

export function hasRestoredRouteInRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return sessionStorage.getItem(RUNTIME_RESTORED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markRouteRestoredInRuntime(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.setItem(RUNTIME_RESTORED_KEY, '1');
  } catch {}
}

export function getSavedRouteForSession(): string | null {
  const payload = readJson<SavedRoutePayload>(STORAGE_KEYS.ROUTE);
  if (!payload) return null;
  if (!isMatchingSession(payload) || !payload.path || isPublicAppPath(payload.path)) {
    removeKey(STORAGE_KEYS.ROUTE);
    return null;
  }
  return payload.path;
}

export function saveRouteForSession(path: string): void {
  const loginAt = getActiveLoginAt();
  if (!loginAt || !path || isPublicAppPath(path)) return;
  writeJson(STORAGE_KEYS.ROUTE, {
    path,
    loginAt,
    updatedAt: Date.now(),
  } satisfies SavedRoutePayload);
}

export function getSavedNewTaskModal(): { isOpen: boolean; mode: NewTaskModalMode } | null {
  const payload = readJson<SavedModalPayload>(STORAGE_KEYS.MODAL);
  if (!payload) return null;
  if (!isMatchingSession(payload) || !payload.isOpen) {
    removeKey(STORAGE_KEYS.MODAL);
    return null;
  }
  return {
    isOpen: true,
    mode: payload.mode === 'manual' || payload.mode === 'ai' ? payload.mode : null,
  };
}

export function saveNewTaskModal(isOpen: boolean, mode: NewTaskModalMode): void {
  if (!isOpen) {
    removeKey(STORAGE_KEYS.MODAL);
    return;
  }
  const loginAt = getActiveLoginAt();
  if (!loginAt) return;
  writeJson(STORAGE_KEYS.MODAL, {
    isOpen: true,
    mode,
    loginAt,
    updatedAt: Date.now(),
  } satisfies SavedModalPayload);
}

export function getSavedFiltersForSession(scope: FilterScopeKey): TaskFilters | null {
  const payload = readJson<SavedFiltersPayload>(STORAGE_KEYS.FILTERS);
  if (!payload) return null;
  if (!isMatchingSession(payload)) {
    removeKey(STORAGE_KEYS.FILTERS);
    return null;
  }
  return payload[scope] ?? null;
}

export function saveFiltersForSession(scope: FilterScopeKey, filters: TaskFilters): void {
  const loginAt = getActiveLoginAt();
  if (!loginAt) return;
  const existing = readJson<SavedFiltersPayload>(STORAGE_KEYS.FILTERS);
  const base: SavedFiltersPayload = isMatchingSession(existing) && existing
    ? existing
    : { loginAt, updatedAt: Date.now() };
  writeJson(STORAGE_KEYS.FILTERS, {
    ...base,
    [scope]: filters,
    loginAt,
    updatedAt: Date.now(),
  } satisfies SavedFiltersPayload);
}

export function getSavedSettingsTab(): string | null {
  const payload = readJson<SavedSettingsTabPayload>(STORAGE_KEYS.SETTINGS_TAB);
  if (!payload) return null;
  if (!isMatchingSession(payload) || !payload.tab) {
    removeKey(STORAGE_KEYS.SETTINGS_TAB);
    return null;
  }
  return payload.tab;
}

export function saveSettingsTab(tab: string): void {
  const loginAt = getActiveLoginAt();
  if (!loginAt || !tab) return;
  writeJson(STORAGE_KEYS.SETTINGS_TAB, {
    tab,
    loginAt,
    updatedAt: Date.now(),
  } satisfies SavedSettingsTabPayload);
}

export function getSavedSharingTab(): string | null {
  const payload = readJson<SavedSettingsTabPayload>(STORAGE_KEYS.SHARING_TAB);
  if (!payload) return null;
  if (!isMatchingSession(payload) || !payload.tab) {
    removeKey(STORAGE_KEYS.SHARING_TAB);
    return null;
  }
  return payload.tab;
}

export function saveSharingTab(tab: string): void {
  const loginAt = getActiveLoginAt();
  if (!loginAt || !tab) return;
  writeJson(STORAGE_KEYS.SHARING_TAB, {
    tab,
    loginAt,
    updatedAt: Date.now(),
  } satisfies SavedSettingsTabPayload);
}

export function getSavedTaskPanel(scope: TaskPanelScope): { type: TaskPanelType; task: Task } | null {
  const payload = readJson<SavedTaskPanelPayload>(STORAGE_KEYS.TASK_PANEL);
  if (!payload) return null;
  if (!isMatchingSession(payload)) {
    removeKey(STORAGE_KEYS.TASK_PANEL);
    return null;
  }
  if (payload.scope !== scope || !payload.task?._id) return null;
  return { type: payload.type, task: payload.task };
}

export function clearAllResumeAndDraftState(): void {
  if (typeof window === 'undefined') return;
  for (const key of ALL_RESUME_AND_DRAFT_KEYS) {
    removeKey(key);
  }
  try {
    sessionStorage.removeItem(RUNTIME_RESTORED_KEY);
  } catch {}
}

export function pruneStaleResumeState(): void {
  if (typeof window === 'undefined') return;
  const activeLoginAt = getActiveLoginAt();
  if (!activeLoginAt) {
    clearAllResumeAndDraftState();
    return;
  }
  for (const key of ALL_RESUME_AND_DRAFT_KEYS) {
    const payload = readJson<Partial<SessionScopedPayload>>(key);
    if (payload && payload.loginAt !== activeLoginAt) {
      removeKey(key);
    }
  }
}

export function saveTaskPanel(scope: TaskPanelScope, type: TaskPanelType, task: Task): void {
  const loginAt = getActiveLoginAt();
  if (!loginAt || !task?._id) return;
  writeJson(STORAGE_KEYS.TASK_PANEL, {
    scope,
    type,
    task,
    loginAt,
    updatedAt: Date.now(),
  } satisfies SavedTaskPanelPayload);
}

export function clearTaskPanel(scope: TaskPanelScope): void {
  const payload = readJson<SavedTaskPanelPayload>(STORAGE_KEYS.TASK_PANEL);
  if (payload && payload.scope === scope) {
    removeKey(STORAGE_KEYS.TASK_PANEL);
  }
}

const ROUTE_TO_PANEL_SCOPE: Record<string, TaskPanelScope> = {
  '/': 'dashboard',
  '/tasks': 'tasks',
  '/follow-ups': 'followup',
};

export function clearTaskPanelIfRouteMismatch(pathname: string | null): void {
  if (!pathname) return;
  const payload = readJson<SavedTaskPanelPayload>(STORAGE_KEYS.TASK_PANEL);
  if (!payload) return;
  const expectedScope = ROUTE_TO_PANEL_SCOPE[pathname];
  if (!expectedScope || payload.scope !== expectedScope) {
    removeKey(STORAGE_KEYS.TASK_PANEL);
  }
}
