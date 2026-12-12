'use client';
import { useState, useCallback, useRef } from 'react';
import { Task, TaskFilters, TasksResponse } from '@/types/task';
import { apiFetch, ApiError, ApiErrorKind, buildQueryString } from '@/lib/api';

export function useTasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, pages: 1 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ApiErrorKind | null>(null);
  const lastPayloadRef = useRef('');

  const fetchTasks = useCallback(async (filters: TaskFilters = {}, silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
      setErrorKind(null);
    }
    try {
      const qs = buildQueryString(filters as Record<string, string | number | undefined | null>);
      const res = await apiFetch<TasksResponse>(`/api/tasks${qs}`, { silent });
      const serialized = JSON.stringify(res);
      if (serialized !== lastPayloadRef.current) {
        lastPayloadRef.current = serialized;
        setTasks(res.data);
        setPagination(res.pagination);
      }
      setError(null);
      setErrorKind(null);
    } catch (err) {
      if (!silent) {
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
      if (!silent) setLoading(false);
    }
  }, []);

  const createTask = useCallback(async (data: Partial<Task>): Promise<Task> => {
    const task = await apiFetch<Task>('/api/tasks', { method: 'POST', body: data });
    return task;
  }, []);

  const updateTask = useCallback(async (id: string, data: Partial<Task>): Promise<Task> => {
    const task = await apiFetch<Task>(`/api/tasks/${id}`, { method: 'PUT', body: data });
    return task;
  }, []);

  const deleteTask = useCallback(async (id: string): Promise<void> => {
    await apiFetch(`/api/tasks/${id}`, { method: 'DELETE' });
  }, []);

  const deleteManyTasks = useCallback(async (ids: string[]): Promise<void> => {
    await apiFetch('/api/tasks/bulk', { method: 'DELETE', body: { ids } });
  }, []);

  const escalateTask = useCallback(async (id: string): Promise<void> => {
    await apiFetch(`/api/tasks/${id}/escalate`, { method: 'POST' });
  }, []);

  return { tasks, pagination, loading, error, errorKind, fetchTasks, createTask, updateTask, deleteTask, deleteManyTasks, escalateTask };
}
