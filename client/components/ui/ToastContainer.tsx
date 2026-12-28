'use client';
import { useEffect, useRef, useState, useCallback } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';
import type { ToastPayload, ToastVariant } from '@/lib/toast';

interface ToastState {
  id: number;
  message: string;
  variant: ToastVariant;
  closing: boolean;
}

const DEFAULT_DURATION_MS = 3500;
const EXIT_DURATION_MS = 180;

export default function ToastContainer() {
  const [toast, setToast] = useState<ToastState | null>(null);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextIdRef = useRef(1);
  const durationRef = useRef(DEFAULT_DURATION_MS);

  const clearTimers = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clearTimers();
    setToast((prev) => (prev ? { ...prev, closing: true } : null));
    exitTimerRef.current = setTimeout(() => {
      setToast(null);
      exitTimerRef.current = null;
    }, EXIT_DURATION_MS);
  }, [clearTimers]);

  const pauseAutoDismiss = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
  }, []);

  const resumeAutoDismiss = useCallback(() => {
    if (!toast || toast.closing || dismissTimerRef.current) return;
    dismissTimerRef.current = setTimeout(() => {
      dismiss();
    }, durationRef.current);
  }, [toast, dismiss]);

  useEffect(() => {
    const handleToast = (e: Event) => {
      const detail = (e as CustomEvent<ToastPayload>).detail;
      if (!detail?.message) return;

      clearTimers();
      const id = nextIdRef.current++;
      const variant: ToastVariant = detail.variant || 'success';
      const duration = detail.durationMs ?? DEFAULT_DURATION_MS;
      durationRef.current = duration;

      setToast({ id, message: detail.message, variant, closing: false });
      dismissTimerRef.current = setTimeout(() => {
        dismiss();
      }, duration);
    };

    window.addEventListener('app:toast', handleToast);
    return () => {
      window.removeEventListener('app:toast', handleToast);
      clearTimers();
    };
  }, [clearTimers, dismiss]);

  if (!toast) return null;

  const variantClass =
    toast.variant === 'error'
      ? 'app-toast-danger'
      : toast.variant === 'info'
      ? 'app-toast-info'
      : 'app-toast-success';

  const Icon =
    toast.variant === 'error'
      ? AlertTriangle
      : toast.variant === 'info'
      ? Info
      : CheckCircle2;

  return (
    <div
      key={toast.id}
      className={`app-toast ${variantClass}`}
      data-closing={toast.closing ? 'true' : 'false'}
      role={toast.variant === 'error' ? 'alert' : 'status'}
      aria-live={toast.variant === 'error' ? 'assertive' : 'polite'}
      onMouseEnter={pauseAutoDismiss}
      onMouseLeave={resumeAutoDismiss}
      onFocus={pauseAutoDismiss}
      onBlur={resumeAutoDismiss}
    >
      <div className="app-toast-icon">
        <Icon style={{ width: 16, height: 16 }} />
      </div>
      <span className="app-toast-text">{toast.message}</span>
      <button
        type="button"
        className="app-toast-dismiss"
        onClick={dismiss}
        aria-label="Dismiss notification"
      >
        <X style={{ width: 14, height: 14 }} />
      </button>
    </div>
  );
}
