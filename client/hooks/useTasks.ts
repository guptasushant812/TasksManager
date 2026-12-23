'use client';
import { useState, useCallback, useRef, useEffect } from 'react';
import { Task, TaskFilters, TasksResponse, Pagination } from '@/types/task';
import { apiFetch, ApiError, ApiErrorKind, buildQueryString } from '@/lib/api';
import { subscribeToSessionEvents, getSessionToken } from '@/lib/sessionManager';

interface CachedTaskPage {
  data: Task[];
  pagination: Pagination;
  cachedAt: number;
}

const TASKS_CACHE_TTL_MS = 30_000;
const TASKS_CACHE_MAX_ENTRIES = 30;
const tasksCache = new Map<string, CachedTaskPage>();
let tasksCacheToken: string | null = null;

function clearTasksCache(): void {
  tasksCache.clear();
  tasksCacheToken = null;
}

function getCachedTasks(qs: string): CachedTaskPage | null {
  const token = getSessionToken();
  if (!token || token !== tasksCacheToken) {
    clearTasksCache();
    return null;
  }
  const entry = tasksCache.get(qs);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > TASKS_CACHE_TTL_MS) {
    tasksCache.delete(qs);
    return null;
  }
  return entry;
}

function setCachedTasks(qs: string, data: Task[], pagination: Pagination): void {
  const token = getSessionToken();
  if (!token) return;
  if (tasksCacheToken !== token) {
    tasksCache.clear();
    tasksCacheToken = token;
  }
  if (tasksCache.size >= TASKS_CACHE_MAX_ENTRIES) {
    const oldestKey = tasksCache.keys().next().value;
    if (oldestKey !== undefined) tasksCache.delete(oldestKey);
  }
  tasksCache.set(qs, { data, pagination, cachedAt: Date.now() });
}

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 1 });
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ApiErrorKind | null>(null);
  const lastPayloadRef = useRef('');
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);
  const hasLoadedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribe = subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        requestIdRef.current += 1;
        lastPayloadRef.current = '';
        hasLoadedRef.current = false;
        setHasLoaded(false);
        setLoading(false);
        setTasks([]);
        setPagination({ page: 1, limit: 50, total: 0, pages: 1 });
        setError(null);
        setErrorKind(null);
        clearTasksCache();
      }
    });
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      unsubscribe();
    };
  }, []);

  const fetchTasks = useCallback(async (filters: TaskFilters = {}, silent = false) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++requestIdRef.current;

    const qs = buildQueryString(filters as Record<string, string | number | undefined | null>);
    const cached = getCachedTasks(qs);
    const effectiveSilent = silent || Boolean(cached);

    if (cached) {
      const cachedSerialized = JSON.stringify({ data: cached.data, pagination: cached.pagination });
      if (cachedSerialized !== lastPayloadRef.current) {
        lastPayloadRef.current = cachedSerialized;
        setTasks(cached.data);
        setPagination(cached.pagination);
      }
      hasLoadedRef.current = true;
      setHasLoaded(true);
      setLoading(false);
      setError(null);
      setErrorKind(null);
    }

    if (!effectiveSilent) {
      setLoading(true);
      setError(null);
      setErrorKind(null);
    }
    try {
      const res = await apiFetch<TasksResponse>(`/api/tasks${qs}`, {
        silent: effectiveSilent,
        signal: controller.signal,
      });
      if (!mountedRef.current || reqId !== requestIdRef.current || controller.signal.aborted) {
        return;
      }
      setCachedTasks(qs, res.data, res.pagination);
      const serialized = JSON.stringify(res);
      if (serialized !== lastPayloadRef.current) {
        lastPayloadRef.current = serialized;
        setTasks(res.data);
        setPagination(res.pagination);
      }
      hasLoadedRef.current = true;
      setHasLoaded(true);
      setError(null);
      setErrorKind(null);
    } catch (err) {
      if (
        (err instanceof Error && err.name === 'AbortError') ||
        controller.signal.aborted ||
        !mountedRef.current ||
        reqId !== requestIdRef.current
      ) {
        return;
      }
      if (!effectiveSilent && !hasLoadedRef.current) {
        if (err instanceof ApiError) {
          setError(err.message);
          setErrorKind(err.kind);
        } else {
          console.warn('[useTasks Error]', err);
          setError('Unable to load tasks right now. Please try again.');
          setErrorKind('server');
        }
      }
    } finally {
      if (mountedRef.current && reqId === requestIdRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  const createTask = useCallback(async (data: Partial<Task>): Promise<Task> => {
    const task = await apiFetch<Task>('/api/tasks', { method: 'POST', body: data });
    clearTasksCache();
    return task;
  }, []);

  const updateTask = useCallback(async (id: string, data: Partial<Task>): Promise<Task> => {
    const task = await apiFetch<Task>(`/api/tasks/${id}`, { method: 'PUT', body: data });
    clearTasksCache();
    return task;
  }, []);

  const deleteTask = useCallback(async (id: string): Promise<void> => {
    await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
    clearTasksCache();
  }, []);

  const deleteManyTasks = useCallback(async (ids: string[]): Promise<void> => {
    await apiFetch('/api/tasks/bulk', { method: 'DELETE', body: { ids } });
    clearTasksCache();
  }, []);

  const escalateTask = useCallback(async (id: string, retry = false): Promise<void> => {
    await apiFetch(`/api/tasks/${id}/escalate`, {
      method: 'POST',
      body: retry ? { retry: true } : undefined,
    });
    clearTasksCache();
  }, []);

  return { tasks, pagination, loading, hasLoaded, error, errorKind, fetchTasks, createTask, updateTask, deleteTask, deleteManyTasks, escalateTask };
}
