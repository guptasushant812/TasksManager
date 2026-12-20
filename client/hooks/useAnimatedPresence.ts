'use client';
import { useEffect, useState, useRef, useCallback } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function useAnimatedPresence(open: boolean, exitDurationMs = 180) {
  const [shouldRender, setShouldRender] = useState(open);
  const [isClosing, setIsClosing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    if (open) {
      setShouldRender(true);
      setIsClosing(false);
      return;
    }

    if (!shouldRender) return;

    if (prefersReducedMotion() || exitDurationMs <= 0) {
      setShouldRender(false);
      setIsClosing(false);
      return;
    }

    setIsClosing(true);
    timerRef.current = setTimeout(() => {
      setShouldRender(false);
      setIsClosing(false);
      timerRef.current = null;
    }, exitDurationMs);

    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open, exitDurationMs, shouldRender]);

  return { shouldRender, isClosing };
}

export function useAnimatedClose(onClose: () => void, exitDurationMs = 180) {
  const [isClosing, setIsClosing] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const triggerClose = useCallback(() => {
    if (isClosing) return;
    if (prefersReducedMotion() || exitDurationMs <= 0) {
      onCloseRef.current();
      return;
    }
    setIsClosing(true);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      onCloseRef.current();
    }, exitDurationMs);
  }, [isClosing, exitDurationMs]);

  return { isClosing, triggerClose };
}
