'use client';
import { AlertTriangle, Lock, RefreshCw, ServerCrash, WifiOff } from 'lucide-react';
import { ApiErrorKind } from '@/lib/api';
import { lockSession } from '@/lib/sessionManager';

interface TaskErrorStateProps {
  error: string;
  errorKind?: ApiErrorKind | null;
  loading?: boolean;
  onRetry: () => void;
  itemLabel?: string;
}

function getErrorCopy(error: string, errorKind?: ApiErrorKind | null, itemLabel = 'tasks') {
  const lower = error.toLowerCase();
  const isAuth =
    errorKind === 'auth' ||
    lower.includes('passcode') ||
    lower.includes('locked') ||
    lower.includes('session');

  if (isAuth) {
    return {
      kind: 'auth' as const,
      title: 'Session expired',
      description: `Your workspace session has expired or is locked. Unlock your workspace to view your ${itemLabel}.`,
    };
  }

  const isOffline =
    (typeof navigator !== 'undefined' && !navigator.onLine) ||
    errorKind === 'network';

  if (isOffline) {
    return {
      kind: 'network' as const,
      title: 'Unable to connect',
      description: `We couldn't reach your workspace right now. Please check your internet connection and try again.`,
    };
  }

  if (errorKind === 'server') {
    return {
      kind: 'server' as const,
      title: `Unable to load ${itemLabel}`,
      description: `We're having trouble loading your ${itemLabel} right now. Please try again in a moment.`,
    };
  }

  return {
    kind: 'generic' as const,
    title: `Unable to load ${itemLabel}`,
    description: `Something interrupted loading your ${itemLabel}. Please try again.`,
  };
}

export default function TaskErrorState({
  error,
  errorKind,
  loading = false,
  onRetry,
  itemLabel = 'tasks',
}: TaskErrorStateProps) {
  const copy = getErrorCopy(error, errorKind, itemLabel);

  const Icon =
    copy.kind === 'auth'
      ? Lock
      : copy.kind === 'network'
        ? WifiOff
        : copy.kind === 'server'
          ? ServerCrash
          : AlertTriangle;

  return (
    <div
      role="alert"
      style={{
        padding: '48px 24px',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 12,
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: '50%',
          background: copy.kind === 'auth' ? 'rgba(99, 102, 241, 0.12)' : 'rgba(239, 68, 68, 0.12)',
          color: copy.kind === 'auth' ? 'var(--accent-primary, #6366f1)' : 'var(--high)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon style={{ width: 22, height: 22 }} />
      </div>

      <div style={{ maxWidth: 420 }}>
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
          {copy.title}
        </h3>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.55 }}>
          {copy.description}
        </p>
      </div>

      {copy.kind === 'auth' ? (
        <button
          type="button"
          onClick={() => lockSession('manual')}
          className="btn btn-primary"
          style={{
            marginTop: 6,
            padding: '8px 18px',
            fontSize: 13,
            fontWeight: 600,
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Lock style={{ width: 14, height: 14 }} />
          <span>Unlock Workspace</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          style={{
            marginTop: 6,
            padding: '8px 18px',
            fontSize: 13,
            fontWeight: 600,
            borderRadius: 'var(--radius-sm, 6px)',
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            color: 'var(--text-primary)',
            cursor: loading ? 'wait' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            opacity: loading ? 0.7 : 1,
          }}
        >
          <RefreshCw style={{ width: 14, height: 14 }} className={loading ? 'animate-spin' : ''} />
          <span>{loading ? 'Trying again...' : 'Try Again'}</span>
        </button>
      )}
    </div>
  );
}
