import { getSecurityConfig, lockSession, STORAGE_KEYS, TIMEOUT_GRACE_MS } from './sessionManager';

function resolveBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_API_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    const trimmed = envUrl.trim();
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      if (!trimmed.includes('localhost') && !trimmed.includes('127.0.0.1')) {
        return trimmed.replace(/\/+$/, '').replace(/\/api$/, '');
      }
    }
  }
  return '';
}

const BASE_URL = resolveBaseUrl();

let warmUpStarted = false;

export function warmUpBackend(): void {
  if (typeof window === 'undefined' || warmUpStarted) return;
  warmUpStarted = true;
  fetch(`${BASE_URL}/api/health`).catch(() => {});
}

export type ApiErrorKind = 'network' | 'auth' | 'server' | 'client';

export class ApiError extends Error {
  kind: ApiErrorKind;
  status?: number;

  constructor(message: string, kind: ApiErrorKind, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

type FetchOptions = {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  silent?: boolean;
};

export async function apiFetch<T>(path: string, options: FetchOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {}, signal, silent = false } = options;

  const sessionToken = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN) : null;
  const passwordUpdatedAt = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.PASSWORD_UPDATED_AT) : null;
  const isFormData = body instanceof FormData;
  const config: RequestInit = {
    method,
    headers: {
      ...(!isFormData && { 'Content-Type': 'application/json' }),
      'x-requested-with': 'XMLHttpRequest',
      ...(sessionToken && { 'x-session-token': sessionToken }),
      ...(passwordUpdatedAt && { 'x-password-updated-at': passwordUpdatedAt }),
      ...headers,
    },
    credentials: 'include',
    signal,
  };

  if (body !== undefined) {
    config.body = isFormData ? (body as any) : JSON.stringify(body);
  }

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, config);
  } catch (networkErr) {
    if (!silent) console.warn('[API Network Error]', { path, error: networkErr });
    throw new ApiError(
      'Unable to reach your workspace right now. Please check your internet connection and try again.',
      'network'
    );
  }

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    if (res.status === 401) {
      const isVerifyEndpoint = path.includes('/verify-password');
      if (typeof window !== 'undefined' && !isVerifyEndpoint) {
        const isPasswordChanged = err.error === 'PASSWORD_CHANGED';
        const isSessionExpired = err.error === 'SESSION_EXPIRED';

        // If a newer session token was established while this request was in flight, ignore the stale 401
        const currentStoredToken = localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN);
        if (sessionToken && currentStoredToken && sessionToken !== currentStoredToken) {
          throw new ApiError('Your session was updated. Please try again.', 'auth', 401);
        }

        if (isPasswordChanged) {
          lockSession('manual');
          localStorage.removeItem(STORAGE_KEYS.PASSWORD_UPDATED_AT);
        } else if (isSessionExpired) {
          const { timeoutMs } = getSecurityConfig();
          const rawLastActive = localStorage.getItem(STORAGE_KEYS.LAST_ACTIVE);
          const lastActive = rawLastActive ? parseInt(rawLastActive, 10) : NaN;
          const pastGraceWindow =
            timeoutMs === 0 ||
            isNaN(lastActive) ||
            Date.now() - lastActive >= timeoutMs + TIMEOUT_GRACE_MS;

          lockSession(pastGraceWindow ? 'max_duration' : 'timeout');
        } else if (err.error === 'INVALID_SESSION' || err.error === 'UNAUTHORIZED' || err.error === 'LOGGED_OUT') {
          lockSession('manual');
        }
      }
      if (!isVerifyEndpoint && !silent) {
        console.warn('[API Auth Error]', { path, status: res.status, detail: err });
      }
      throw new ApiError(
        err.message || err.error || 'Your workspace session has expired or is locked.',
        'auth',
        res.status
      );
    }

    if (res.status >= 500) {
      if (!silent) console.warn('[API Server Error]', { path, status: res.status, detail: err });
      const isProxyUnavailable =
        res.status === 502 ||
        res.status === 503 ||
        res.status === 504 ||
        (res.status === 500 && err?.error === 'Internal Server Error');
      throw new ApiError(
        isProxyUnavailable
          ? 'The workspace is temporarily unavailable. Please try again in a moment.'
          : 'We ran into a problem loading your data. Please try again in a moment.',
        isProxyUnavailable ? 'network' : 'server',
        res.status
      );
    }

    const errorMessage = err.message || err.error || 'Request could not be completed.';
    if (!silent) console.warn('[API Client Error]', { path, status: res.status, detail: err });
    throw new ApiError(errorMessage, 'client', res.status);
  }

  return res.json() as Promise<T>;
}

export async function apiFetchRaw(path: string, options: FetchOptions = {}): Promise<Response> {
  const { method = 'GET', body, headers = {}, signal } = options;

  const sessionToken = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.SESSION_TOKEN) : null;
  const passwordUpdatedAt = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.PASSWORD_UPDATED_AT) : null;
  const isFormData = body instanceof FormData;
  const config: RequestInit = {
    method,
    headers: {
      ...(!isFormData && { 'Content-Type': 'application/json' }),
      'x-requested-with': 'XMLHttpRequest',
      ...(sessionToken && { 'x-session-token': sessionToken }),
      ...(passwordUpdatedAt && { 'x-password-updated-at': passwordUpdatedAt }),
      ...headers,
    },
    credentials: 'include',
    signal,
  };

  if (body !== undefined) {
    config.body = isFormData ? (body as any) : JSON.stringify(body);
  }

  const url = path.startsWith('http://') || path.startsWith('https://') ? path : `${BASE_URL}${path}`;
  return fetch(url, config);
}

export function buildQueryString(params: Record<string, string | number | undefined | null>): string {
  const qs = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return qs ? `?${qs}` : '';
}

export { BASE_URL };
