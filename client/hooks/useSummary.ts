'use client';
import { useState, useCallback, useRef, useEffect } from 'react';
import { Summary, TaskFilters } from '@/types/task';
import { apiFetch, ApiError, ApiErrorKind, buildQueryString } from '@/lib/api';
import { subscribeToSessionEvents } from '@/lib/sessionManager';

const EMPTY_SUMMARY: Summary = {
  inProgress: 0,
  pending: 0,
  completed: 0,
  total: 0,
  overdueFollowUps: 0,
  escalatedTasks: 0,
};

export function useSummary() {
  const [summary, setSummary] = useState<Summary>(EMPTY_SUMMARY);
  const [loading, setLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorKind, setErrorKind] = useState<ApiErrorKind | null>(null);
  const lastPayloadRef = useRef('');
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribe = subscribeToSessionEvents((type) => {
      if (type === 'lock') {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        requestIdRef.current += 1;
        lastPayloadRef.current = '';
        setSummary(EMPTY_SUMMARY);
        setHasLoaded(false);
        setError(null);
        setErrorKind(null);
      }
    });
    return () => {
      mountedRef.current = false;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      unsubscribe();
    };
  }, []);

  const fetchSummary = useCallback(async (filters: TaskFilters = {}, silent = false) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++requestIdRef.current;

    if (!silent) {
      setLoading(true);
      setError(null);
      setErrorKind(null);
    }
    try {
      const qs = buildQueryString(filters as Record<string, string | number | undefined | null>);
      const data = await apiFetch<Summary>(`/api/summary${qs}`, {
        silent,
        signal: controller.signal,
      });
      if (!mountedRef.current || reqId !== requestIdRef.current || controller.signal.aborted) {
        return;
      }
      const serialized = JSON.stringify(data);
      if (serialized !== lastPayloadRef.current) {
        lastPayloadRef.current = serialized;
        setSummary(data);
      }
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
      if (!silent) {
        if (err instanceof ApiError) {
          setError(err.message);
          setErrorKind(err.kind);
        } else {
          setError('Unable to load summary right now. Please try again.');
          setErrorKind('server');
        }
      }
    } finally {
      if (!silent && mountedRef.current && reqId === requestIdRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, []);

  return { summary, loading, hasLoaded, error, errorKind, fetchSummary };
}
