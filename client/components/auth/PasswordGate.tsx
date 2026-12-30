'use client';
import { useState, useEffect, ReactNode, useRef, useCallback } from 'react';
import { Eye, EyeOff, Clock, Lock } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch, warmUpBackend } from '@/lib/api';
import { applyServerPreferences, ServerAccountPreferences } from '@/lib/accountSync';
import {
  getSessionStatus,
  recordRealActivity,
  recordForegroundPresence,
  lockSession,
  unlockSession,
  subscribeToSessionEvents,
  getSecurityConfig,
  STORAGE_KEYS,
  formatTimeoutDuration,
  LockReason,
  readSharedSession,
  TIMEOUT_RESET_TO_LOGIN_MS,
  PRESENCE_HEARTBEAT_INTERVAL_MS,
  PRESENCE_TIMEOUT_MS,
} from '@/lib/sessionManager';

const isPublicPath = (path?: string | null): boolean => {
  if (!path) return false;
  return (
    path === '/status' ||
    path.startsWith('/status/') ||
    path === '/status/' ||
    path === '/_not-found' ||
    path.startsWith('/_not-found')
  );
};

type AuthState = 'initializing' | 'unlocked' | 'locked';

const TIMEOUT_CHECK_MS = 15_000;
const PRE_LOCK_WARNING_MS = 60_000;
const BACKOFF_STORAGE_KEY = 'tasksmanager_passcode_backoff';

function getLockCopy(reason: LockReason, timeoutMs: number): {
  title: string;
  subtitle: string;
  isTimeout: boolean;
} {
  switch (reason) {
    case 'timeout':
      return {
        title: 'Workspace Locked',
        subtitle: `Locked after ${formatTimeoutDuration(timeoutMs)} of inactivity. Enter passcode to continue.`,
        isTimeout: true,
      };
    case 'presence_timeout':
      return {
        title: 'Workspace Locked',
        subtitle: `Locked after ${formatTimeoutDuration(PRESENCE_TIMEOUT_MS)} away from TasksManager. Enter passcode to continue.`,
        isTimeout: true,
      };
    case 'manual':
      return {
        title: 'Workspace Locked',
        subtitle: 'You locked this workspace.',
        isTimeout: false,
      };
    case 'password_changed':
      return {
        title: 'Passcode Updated',
        subtitle: 'Enter your new passcode.',
        isTimeout: false,
      };
    case 'first_visit':
    default:
      return {
        title: 'Secure Workspace',
        subtitle: 'Enter your passcode to unlock TasksManager.',
        isTimeout: false,
      };
  }
}

export default function PasswordGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const isPublic =
    isPublicPath(pathname) ||
    (typeof window !== 'undefined' && isPublicPath(window.location.pathname));

  const [authState, setAuthState] = useState<AuthState>(() => (isPublic ? 'unlocked' : 'initializing'));
  const [lockReason, setLockReason] = useState<LockReason>('first_visit');
  const [showPreLockWarning, setShowPreLockWarning] = useState(false);
  const [isUnlocking, setIsUnlocking] = useState(false);
  const [showUnlockOverlay, setShowUnlockOverlay] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('Incorrect passcode. Try again.');
  const [showPassword, setShowPassword] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [shake, setShake] = useState(false);
  const [isTextSecuritySupported, setIsTextSecuritySupported] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [backoffUntil, setBackoffUntil] = useState(0);
  const [backoffRemainingSec, setBackoffRemainingSec] = useState(0);

  const authStateRef = useRef<AuthState>(authState);
  authStateRef.current = authState;

  const effectiveLocked = !isPublic && authState === 'locked';

  const inputRef = useRef<HTMLInputElement>(null);
  const timeoutTimerRef = useRef<NodeJS.Timeout | null>(null);
  const presenceTimerRef = useRef<NodeJS.Timeout | null>(null);
  const warningTimerRef = useRef<NodeJS.Timeout | null>(null);
  const resetToLoginTimerRef = useRef<NodeJS.Timeout | null>(null);
  const unlockOverlayTimerRef = useRef<NodeJS.Timeout | null>(null);
  const checkSyncStateRef = useRef<() => void>(() => {});
  const lastThrottleRef = useRef<number>(0);

  const saveCurrentReturnUrl = useCallback(() => {
    if (typeof window === 'undefined') return;
    const currentPath = window.location.pathname + window.location.search;
    if (currentPath && currentPath !== '/' && !sessionStorage.getItem(STORAGE_KEYS.LOCKED_RETURN_URL)) {
      sessionStorage.setItem(STORAGE_KEYS.LOCKED_RETURN_URL, currentPath);
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (timeoutTimerRef.current) {
      clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
    if (presenceTimerRef.current) {
      clearTimeout(presenceTimerRef.current);
      presenceTimerRef.current = null;
    }
    if (warningTimerRef.current) {
      clearTimeout(warningTimerRef.current);
      warningTimerRef.current = null;
    }
    if (resetToLoginTimerRef.current) {
      clearTimeout(resetToLoginTimerRef.current);
      resetToLoginTimerRef.current = null;
    }
  }, []);

  const clearUnlockOverlayTimer = useCallback(() => {
    if (unlockOverlayTimerRef.current) {
      clearTimeout(unlockOverlayTimerRef.current);
      unlockOverlayTimerRef.current = null;
    }
  }, []);

  const triggerSessionTimeout = useCallback(() => {
    clearTimers();
    setShowPreLockWarning(false);
    saveCurrentReturnUrl();
    const session = readSharedSession();
    const { timeoutMs } = getSecurityConfig();
    const lockedAt =
      session?.lastActiveAt && timeoutMs > 0
        ? session.lastActiveAt + timeoutMs
        : Date.now();
    lockSession('timeout', undefined, lockedAt);
    checkSyncStateRef.current();
  }, [clearTimers, saveCurrentReturnUrl]);

  const scheduleTimers = useCallback(
    (remainingMs: number, timeoutMs: number, presenceRemainingMs?: number) => {
      clearTimers();

      if (typeof presenceRemainingMs === 'number' && Number.isFinite(presenceRemainingMs)) {
        if (presenceRemainingMs <= 0) {
          checkSyncStateRef.current();
          return;
        }
        presenceTimerRef.current = setTimeout(() => {
          checkSyncStateRef.current();
        }, presenceRemainingMs);
      }

      if (timeoutMs <= 0 || !Number.isFinite(remainingMs)) {
        setShowPreLockWarning(false);
        return;
      }

      if (remainingMs <= 0) {
        triggerSessionTimeout();
        return;
      }

      timeoutTimerRef.current = setTimeout(() => {
        triggerSessionTimeout();
      }, remainingMs);

      if (timeoutMs > PRE_LOCK_WARNING_MS) {
        if (remainingMs <= PRE_LOCK_WARNING_MS) {
          setShowPreLockWarning(true);
        } else {
          setShowPreLockWarning(false);
          warningTimerRef.current = setTimeout(() => {
            setShowPreLockWarning(true);
          }, remainingMs - PRE_LOCK_WARNING_MS);
        }
      } else {
        setShowPreLockWarning(false);
      }
    },
    [clearTimers, triggerSessionTimeout]
  );

  const checkSyncState = useCallback(() => {
    if (isPublic) {
      setShowPreLockWarning(false);
      setAuthState('unlocked');
      return;
    }

    try {
      const status = getSessionStatus(false);

      if (status.isLocked) {
        clearTimers();
        clearUnlockOverlayTimer();
        setShowUnlockOverlay(false);
        setIsUnlocking(false);
        setShowPreLockWarning(false);
        const nextReason = status.reason || 'first_visit';
        setLockReason(nextReason);
        setAuthState('locked');

        if (nextReason === 'first_visit') {
          try {
            sessionStorage.removeItem(STORAGE_KEYS.LOCKED_RETURN_URL);
          } catch {}
          if (typeof window !== 'undefined' && (window.location.pathname !== '/' || window.location.search !== '')) {
            router.replace('/');
          }
        } else {
          saveCurrentReturnUrl();
          if (
            (nextReason === 'timeout' || nextReason === 'presence_timeout') &&
            typeof status.lockedAt === 'number'
          ) {
            const resetDelay = Math.max(0, status.lockedAt + TIMEOUT_RESET_TO_LOGIN_MS - Date.now());
            resetToLoginTimerRef.current = setTimeout(() => {
              checkSyncStateRef.current();
            }, resetDelay);
          }
        }
        return;
      }

      authStateRef.current = 'unlocked';
      setAuthState('unlocked');
      scheduleTimers(status.remainingMs, status.timeoutMs, status.presenceRemainingMs);
    } catch {
      clearTimers();
      setShowPreLockWarning(false);
      setLockReason('first_visit');
      setAuthState('locked');
    }
  }, [isPublic, saveCurrentReturnUrl, clearTimers, clearUnlockOverlayTimer, scheduleTimers, router]);

  checkSyncStateRef.current = checkSyncState;

  const handleUserActivity = useCallback(() => {
    if (authStateRef.current !== 'unlocked') return;

    const { timeoutMs } = getSecurityConfig();
    if (timeoutMs === 0) return;

    const now = Date.now();
    if (now - lastThrottleRef.current < 1500) return;
    lastThrottleRef.current = now;

    setShowPreLockWarning(false);
    recordRealActivity(now);

    const status = getSessionStatus(false);
    if (!status.isLocked) {
      scheduleTimers(status.remainingMs, status.timeoutMs, status.presenceRemainingMs);
    } else {
      checkSyncStateRef.current();
    }
  }, [scheduleTimers]);

  const sendPresenceHeartbeat = useCallback(() => {
    if (authStateRef.current !== 'unlocked') return;
    if (typeof document === 'undefined') return;
    if (document.visibilityState !== 'visible' || !document.hasFocus()) return;

    const shouldNotifyServer = recordForegroundPresence(Date.now());
    if (shouldNotifyServer) {
      apiFetch('/api/settings/session/presence', { method: 'POST', silent: true }).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (isPublic) {
      setAuthState('unlocked');
      return;
    }

    setIsTextSecuritySupported(
      typeof window !== 'undefined' &&
        ('WebkitTextSecurity' in document.documentElement.style ||
          Boolean(window.CSS && CSS.supports('-webkit-text-security', 'disc')))
    );

    if (typeof window !== 'undefined') {
      try {
        const rawBackoff = sessionStorage.getItem(BACKOFF_STORAGE_KEY);
        if (rawBackoff) {
          const parsed = JSON.parse(rawBackoff);
          if (typeof parsed.failedAttempts === 'number') setFailedAttempts(parsed.failedAttempts);
          if (typeof parsed.backoffUntil === 'number' && parsed.backoffUntil > Date.now()) {
            setBackoffUntil(parsed.backoffUntil);
          }
        }
      } catch {}
    }

    checkSyncState();

    const activityEvents = ['mousemove', 'mousedown', 'keydown', 'wheel', 'scroll', 'touchstart'];
    activityEvents.forEach((ev) => {
      window.addEventListener(ev, handleUserActivity, { passive: true });
    });

    const unsubscribeEvents = subscribeToSessionEvents(() => {
      checkSyncState();
    });

    const intervalId = setInterval(() => {
      checkSyncState();
    }, TIMEOUT_CHECK_MS);

    const presenceIntervalId = setInterval(() => {
      sendPresenceHeartbeat();
    }, PRESENCE_HEARTBEAT_INTERVAL_MS);

    const onVisibilityOrFocus = () => {
      checkSyncState();
      sendPresenceHeartbeat();
    };

    const onBlurOrHide = () => {
      checkSyncState();
    };

    window.addEventListener('visibilitychange', onVisibilityOrFocus);
    window.addEventListener('pagehide', onBlurOrHide);
    window.addEventListener('pageshow', onVisibilityOrFocus);
    window.addEventListener('focus', onVisibilityOrFocus);
    window.addEventListener('blur', onBlurOrHide);

    return () => {
      clearTimers();
      clearUnlockOverlayTimer();
      clearInterval(intervalId);
      clearInterval(presenceIntervalId);
      activityEvents.forEach((ev) => {
        window.removeEventListener(ev, handleUserActivity);
      });
      unsubscribeEvents();
      window.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('pagehide', onBlurOrHide);
      window.removeEventListener('pageshow', onVisibilityOrFocus);
      window.removeEventListener('focus', onVisibilityOrFocus);
      window.removeEventListener('blur', onBlurOrHide);
    };
  }, [isPublic, handleUserActivity, checkSyncState, sendPresenceHeartbeat, clearTimers, clearUnlockOverlayTimer]);

  useEffect(() => {
    if (backoffUntil <= Date.now()) {
      setBackoffRemainingSec(0);
      return;
    }

    const updateRemaining = () => {
      const remaining = Math.ceil((backoffUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setBackoffRemainingSec(0);
      } else {
        setBackoffRemainingSec(remaining);
      }
    };

    updateRemaining();
    const timer = setInterval(updateRemaining, 500);
    return () => clearInterval(timer);
  }, [backoffUntil]);

  useEffect(() => {
    if (effectiveLocked && !isPublic) {
      if (lockReason !== 'first_visit') {
        saveCurrentReturnUrl();
      }
      if (typeof window !== 'undefined') {
        document.body.style.overflow = 'hidden';
      }
    } else if (typeof window !== 'undefined') {
      document.body.style.overflow = '';
    }
  }, [effectiveLocked, isPublic, lockReason, saveCurrentReturnUrl]);

  useEffect(() => {
    if (!effectiveLocked || isPublic) return;

    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 50);

    const handleKeyDown = (e: KeyboardEvent) => {
      const activeInput = inputRef.current;

      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        if (activeInput) {
          e.preventDefault();
          activeInput.focus();
          activeInput.select();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        setPassword('');
        setError(false);
        activeInput?.focus();
        return;
      }

      if (e.key === 'Enter' && document.activeElement !== activeInput) {
        e.preventDefault();
        handlePasswordSubmit();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [effectiveLocked, isPublic]);

  useEffect(() => {
    if (effectiveLocked || isPublic) return;

    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
        const target = e.target as HTMLElement | null;
        const tagName = target?.tagName?.toLowerCase();
        const isInput = tagName === 'input' || tagName === 'textarea' || target?.isContentEditable;
        if (!isInput) {
          const selection = window.getSelection();
          const anchorNode = selection?.anchorNode;
          const tableBody = anchorNode
            ? (anchorNode instanceof HTMLElement ? anchorNode : anchorNode.parentElement)?.closest('tbody')
            : null;
          if (tableBody) {
            e.preventDefault();
            const range = document.createRange();
            range.selectNodeContents(tableBody);
            selection?.removeAllRanges();
            selection?.addRange(range);
            return;
          }
          e.preventDefault();
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
    };
  }, [effectiveLocked, isPublic]);

  const finishUnlockOverlay = useCallback(() => {
    clearUnlockOverlayTimer();
    setShowUnlockOverlay(false);
    setIsUnlocking(false);
  }, [clearUnlockOverlayTimer]);

  const handleUnlockSuccess = (
    passwordUpdatedAt?: string | null,
    sessionToken?: string | null
  ) => {
    clearUnlockOverlayTimer();
    setShowUnlockOverlay(true);
    setIsUnlocking(true);
    setError(false);
    setFailedAttempts(0);
    setBackoffUntil(0);
    setBackoffRemainingSec(0);
    try {
      sessionStorage.removeItem(BACKOFF_STORAGE_KEY);
    } catch {}

    unlockSession(passwordUpdatedAt, sessionToken);

    const status = getSessionStatus(false);
    scheduleTimers(status.remainingMs, status.timeoutMs, status.presenceRemainingMs);

    if (typeof window !== 'undefined') {
      const returnUrl = sessionStorage.getItem(STORAGE_KEYS.LOCKED_RETURN_URL);
      if (returnUrl) {
        sessionStorage.removeItem(STORAGE_KEYS.LOCKED_RETURN_URL);
        if (pathname === '/' && returnUrl !== '/') {
          router.replace(returnUrl);
        } else {
          window.history.replaceState(null, '', returnUrl);
        }
      }
    }

    setAuthState('unlocked');
    setShowPreLockWarning(false);
    setPassword('');

    // Fallback cleanup if CSS transitionend does not fire (e.g. reduced motion)
    unlockOverlayTimerRef.current = setTimeout(() => {
      finishUnlockOverlay();
    }, 260);
  };

  useEffect(() => {
    warmUpBackend();
  }, []);

  const triggerErrorFeedback = useCallback((customMsg?: string, recordClientBackoff: boolean = false) => {
    setError(true);
    setErrorMessage(customMsg || 'Incorrect passcode. Try again.');
    setShake(true);
    setTimeout(() => setShake(false), 380);

    if (recordClientBackoff) {
      setFailedAttempts((prev) => {
        const nextAttempts = prev + 1;
        let nextBackoffUntil = 0;
        if (nextAttempts >= 3) {
          const delaySec = Math.min(30, 3 * Math.pow(2, nextAttempts - 3));
          nextBackoffUntil = Date.now() + delaySec * 1000;
          setBackoffUntil(nextBackoffUntil);
        }
        try {
          sessionStorage.setItem(
            BACKOFF_STORAGE_KEY,
            JSON.stringify({ failedAttempts: nextAttempts, backoffUntil: nextBackoffUntil })
          );
        } catch {}
        return nextAttempts;
      });
    }

    setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
  }, []);

  const handlePasswordSubmit = async (e?: React.FormEvent | React.SyntheticEvent) => {
    if (e && e.preventDefault) e.preventDefault();
    const trimmed = password.trim();
    if (!trimmed || isVerifying || isUnlocking) return;

    if (backoffUntil > Date.now()) {
      const secs = Math.ceil((backoffUntil - Date.now()) / 1000);
      triggerErrorFeedback(`Too many incorrect attempts. Try again in ${secs}s.`);
      return;
    }

    setError(false);
    setIsVerifying(true);

    try {
      const { timeoutMs } = getSecurityConfig();
      const res = await apiFetch<{
        valid: boolean;
        sessionToken?: string;
        passwordUpdatedAt?: string | null;
        preferences?: ServerAccountPreferences | null;
        error?: string;
        locked?: boolean;
        remainingSeconds?: number;
      }>('/api/settings/verify-password', {
        method: 'POST',
        body: { password: trimmed, timeoutMs },
      });

      if (res.valid) {
        if (res.preferences) {
          applyServerPreferences(res.preferences);
        }
        handleUnlockSuccess(res.passwordUpdatedAt || null, res.sessionToken || null);
      } else {
        triggerErrorFeedback(res.error || 'Incorrect passcode. Try again.', true);
      }
    } catch (err: any) {
      const msg = err?.message || 'Verification failed. Please try again.';
      triggerErrorFeedback(msg, true);
    } finally {
      setIsVerifying(false);
      if (authStateRef.current === 'locked') {
        setTimeout(() => {
          inputRef.current?.focus();
          inputRef.current?.select();
        }, 50);
      }
    }
  };

  if (isPublic) return <>{children}</>;

  if (authState === 'initializing') {
    return (
      <div
        data-testid="auth-loading-screen"
        aria-busy="true"
        aria-label="Loading workspace"
        style={{
          position: 'fixed',
          inset: 0,
          background: 'var(--bg-base)',
          zIndex: 99999,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 400,
            padding: '36px 32px',
            borderRadius: '16px',
            boxShadow: 'var(--shadow-taste-lg)',
            border: '1px solid var(--border)',
            background: 'var(--bg-surface)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: '12px',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--accent)',
            }}
          >
            <Lock size={20} />
          </div>
          <p
            style={{
              color: 'var(--text-muted)',
              fontSize: 13,
              margin: 0,
              fontWeight: 500,
            }}
          >
            Verifying workspace session...
          </p>
        </div>
      </div>
    );
  }

  const { timeoutMs } = getSecurityConfig();
  const copy = getLockCopy(lockReason, timeoutMs);
  const isBackoffActive = backoffRemainingSec > 0;

  return (
    <>
      {!effectiveLocked && (
        <div
          suppressHydrationWarning
          style={{
            display: 'flex',
            width: '100%',
            height: '100dvh',
            minWidth: 0,
          }}
        >
          {children}
        </div>
      )}

      {!effectiveLocked && showPreLockWarning && (
        <div
          role="status"
          aria-live="polite"
          data-testid="pre-lock-warning"
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 99998,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 14px',
            borderRadius: '10px',
            background: 'var(--bg-surface)',
            border: '1px solid var(--high)',
            boxShadow: 'var(--shadow-taste-lg)',
            color: 'var(--text-primary)',
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          <Clock size={16} style={{ color: 'var(--high)', flexShrink: 0 }} />
          <span>Workspace will lock in 1 minute.</span>
          <button
            type="button"
            onClick={handleUserActivity}
            className="btn btn-secondary"
            style={{ padding: '4px 10px', fontSize: 12, borderRadius: '6px' }}
          >
            Stay Unlocked
          </button>
        </div>
      )}

      {(effectiveLocked || showUnlockOverlay) && (
        <div
          role={isUnlocking ? undefined : 'dialog'}
          aria-modal={isUnlocking ? undefined : true}
          aria-hidden={isUnlocking || undefined}
          aria-labelledby={isUnlocking ? undefined : 'workspace-lock-title'}
          onTransitionEnd={(e) => {
            if (isUnlocking && e.target === e.currentTarget && e.propertyName === 'opacity') {
              finishUnlockOverlay();
            }
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 999999,
            background: 'var(--bg-base)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            opacity: isUnlocking ? 0 : 1,
            transform: isUnlocking ? 'scale(0.98)' : 'scale(1)',
            transition: 'opacity 0.22s cubic-bezier(0.16, 1, 0.3, 1), transform 0.22s cubic-bezier(0.16, 1, 0.3, 1)',
            pointerEvents: isUnlocking ? 'none' : 'auto',
            userSelect: 'none',
            WebkitUserSelect: 'none',
          }}
        >
          <div
            className={`card animate-slide-up ${shake ? 'animate-shake' : ''}`}
            onCopy={(e: React.ClipboardEvent<HTMLDivElement>) => {
              if (document.activeElement !== inputRef.current) {
                e.preventDefault();
              }
            }}
            style={{
              width: '100%',
              maxWidth: 400,
              padding: '36px 32px',
              borderRadius: '16px',
              boxShadow: 'var(--shadow-taste-lg)',
              border: '1px solid var(--border)',
              background: 'var(--bg-surface)',
              position: 'relative',
              overflow: 'hidden',
              userSelect: 'none',
              WebkitUserSelect: 'none',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: 2,
                background: copy.isTimeout
                  ? 'var(--accent-gradient)'
                  : 'linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.18), transparent)',
                pointerEvents: 'none',
              }}
            />

            <div
              style={{
                textAlign: 'center',
                marginBottom: 28,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                userSelect: 'none',
                WebkitUserSelect: 'none',
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: '12px',
                  background: copy.isTimeout ? 'var(--high-bg)' : 'var(--bg-elevated)',
                  border: copy.isTimeout ? '1px solid var(--high)' : '1px solid var(--border)',
                  boxShadow: 'var(--shadow-taste-sm)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: copy.isTimeout ? 'var(--high)' : 'var(--accent)',
                  marginBottom: 16,
                }}
              >
                {copy.isTimeout ? <Clock size={20} /> : <Lock size={20} />}
              </div>
              <h1
                id="workspace-lock-title"
                style={{
                  fontSize: 22,
                  fontWeight: 750,
                  letterSpacing: '-0.02em',
                  marginBottom: 6,
                  color: 'var(--text-primary)',
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                }}
              >
                {copy.title}
              </h1>
              <p
                style={{
                  color: 'var(--text-muted)',
                  fontSize: 13,
                  margin: 0,
                  lineHeight: 1.45,
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                }}
              >
                {copy.subtitle}
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div>
                <label
                  htmlFor="workspace-passcode"
                  style={{
                    display: 'block',
                    fontSize: 12,
                    fontWeight: 650,
                    color: 'var(--text-secondary)',
                    marginBottom: 6,
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                  }}
                >
                  Passcode
                </label>
                <div style={{ position: 'relative' }}>
                  <input
                    ref={inputRef}
                    id="workspace-passcode"
                    name="workspace-unlock-code"
                    type={isTextSecuritySupported ? 'text' : showPassword ? 'text' : 'password'}
                    placeholder="Enter passcode..."
                    value={password}
                    autoComplete="off"
                    data-1p-ignore="true"
                    data-lpignore="true"
                    data-bwignore="true"
                    data-form-type="other"
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handlePasswordSubmit();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setPassword('');
                        setError(false);
                      }
                    }}
                    disabled={isVerifying || isUnlocking}
                    className={`input ${shake ? 'animate-shake' : ''}`}
                    style={{
                      width: '100%',
                      borderColor: error || isBackoffActive ? 'var(--high)' : undefined,
                      paddingRight: 40,
                      borderRadius: '8px',
                      boxShadow: 'var(--shadow-taste-sm)',
                      cursor: isVerifying || isUnlocking ? 'not-allowed' : undefined,
                      opacity: isVerifying || isUnlocking ? 0.7 : 1,
                      userSelect: 'text',
                      WebkitUserSelect: 'text',
                      WebkitTextSecurity: isTextSecuritySupported && !showPassword ? 'disc' : undefined,
                    } as React.CSSProperties}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    disabled={isVerifying || isUnlocking}
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      cursor: isVerifying || isUnlocking ? 'not-allowed' : 'pointer',
                      color: 'var(--text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      padding: 4,
                      opacity: isVerifying || isUnlocking ? 0.5 : 1,
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                    }}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {(error || isBackoffActive) && (
                  <p
                    style={{
                      color: 'var(--high)',
                      fontSize: 12,
                      margin: '6px 0 0 0',
                      fontWeight: 600,
                      userSelect: 'none',
                      WebkitUserSelect: 'none',
                    }}
                  >
                    {isBackoffActive
                      ? `Too many incorrect attempts. Try again in ${backoffRemainingSec}s.`
                      : errorMessage}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => handlePasswordSubmit()}
                disabled={isVerifying || isUnlocking || isBackoffActive}
                className="btn btn-primary"
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  padding: '11px',
                  borderRadius: '8px',
                  fontWeight: 700,
                  fontSize: 13.5,
                  boxShadow: 'var(--shadow-taste-sm)',
                  cursor: isVerifying || isUnlocking || isBackoffActive ? 'not-allowed' : 'pointer',
                  opacity: isVerifying || isUnlocking || isBackoffActive ? 0.7 : 1,
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                }}
              >
                {isUnlocking
                  ? 'Unlocking...'
                  : isVerifying
                    ? 'Verifying...'
                    : isBackoffActive
                      ? `Wait ${backoffRemainingSec}s`
                      : 'Unlock Workspace'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
