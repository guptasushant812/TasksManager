'use client';
import {
  useRef,
  useEffect,
  useCallback,
  forwardRef,
  useImperativeHandle,
  TextareaHTMLAttributes,
  ChangeEvent,
} from 'react';

export interface AutoResizeTextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  minHeight?: number | string;
  maxHeight?: number | string;
  allowManualResize?: boolean;
}

// Textarea that auto-sizes to its content within optional min and max bounds.
export const AutoResizeTextarea = forwardRef<HTMLTextAreaElement, AutoResizeTextareaProps>(
  (
    {
      value,
      defaultValue,
      minHeight = 54,
      maxHeight = 260,
      allowManualResize = true,
      className = '',
      style,
      onChange,
      onInput,
      ...props
    },
    ref
  ) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => textareaRef.current!);

    // Track manual resizing by the user
    const userResizedRef = useRef(false);
    const lastManualHeightRef = useRef<number>(0);
    const cachedBoundsRef = useRef<{ minPx: number; maxPx: number } | null>(null);

    const parsePx = (val: number | string | undefined, defaultVal: number): number => {
      if (typeof val === 'number') return val;
      if (typeof val === 'string') {
        const parsed = parseInt(val, 10);
        return isNaN(parsed) ? defaultVal : parsed;
      }
      return defaultVal;
    };

    const minPx = parsePx(minHeight, 54);
    const maxPx = parsePx(maxHeight, 260);

    const readBounds = useCallback(
      (textarea: HTMLTextAreaElement) => {
        const computed = window.getComputedStyle(textarea);
        const parsedCssMax = computed.maxHeight && computed.maxHeight !== 'none' ? parseFloat(computed.maxHeight) : null;
        const effectiveMaxPx = parsedCssMax !== null && !isNaN(parsedCssMax) ? Math.min(parsedCssMax, maxPx) : maxPx;

        const parsedCssMin = computed.minHeight && computed.minHeight !== 'none' ? parseFloat(computed.minHeight) : null;
        const effectiveMinPx = parsedCssMin !== null && !isNaN(parsedCssMin) ? parsedCssMin : minPx;

        const bounds = { minPx: effectiveMinPx, maxPx: effectiveMaxPx };
        cachedBoundsRef.current = bounds;
        return bounds;
      },
      [minPx, maxPx]
    );

    const adjustHeight = useCallback(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;

      if (userResizedRef.current) {
        if (textarea.scrollHeight > textarea.clientHeight) {
          textarea.style.overflowY = 'auto';
        }
        return;
      }

      const { minPx: effectiveMinPx, maxPx: effectiveMaxPx } = cachedBoundsRef.current ?? readBounds(textarea);

      // Empty textareas only need their minimum height; skip forced reflow measurement
      if (!textarea.value) {
        textarea.style.height = `${effectiveMinPx}px`;
        textarea.style.overflowY = 'hidden';
        return;
      }

      // Preserve scrollTop of both textarea and nearest scrollable container
      const prevScrollTop = textarea.scrollTop;
      const scrollParent = textarea.closest('.modal-body-content') as HTMLElement | null;
      const parentScrollTop = scrollParent?.scrollTop;

      textarea.style.height = 'auto';
      const scrollH = textarea.scrollHeight;

      const targetHeight = Math.min(Math.max(scrollH + 2, effectiveMinPx), effectiveMaxPx);
      textarea.style.height = `${targetHeight}px`;

      const hasOverflow = scrollH + 2 > effectiveMaxPx;
      const isMobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;

      if (hasOverflow || isMobile) {
        textarea.style.overflowY = 'auto';
        textarea.scrollTop = (value || defaultValue) ? prevScrollTop : 0;
      } else {
        textarea.style.overflowY = 'hidden';
      }

      textarea.style.overflowX = 'auto';

      if (scrollParent && parentScrollTop !== undefined && scrollParent.scrollTop !== parentScrollTop) {
        scrollParent.scrollTop = parentScrollTop;
      }
    }, [readBounds, value, defaultValue]);

    // Defer mount/value resize to next animation frame so modal open animations do not stutter
    useEffect(() => {
      const rafId = window.requestAnimationFrame(() => {
        adjustHeight();
      });
      return () => window.cancelAnimationFrame(rafId);
    }, [adjustHeight]);

    // Recalculate on window resize unless manually sized
    useEffect(() => {
      const handleResize = () => {
        const textarea = textareaRef.current;
        if (textarea) {
          readBounds(textarea);
        }
        if (!userResizedRef.current) {
          adjustHeight();
        }
      };
      window.addEventListener('resize', handleResize);
      return () => window.removeEventListener('resize', handleResize);
    }, [adjustHeight, readBounds]);

    // Detect manual resize drag
    useEffect(() => {
      const textarea = textareaRef.current;
      if (!textarea || !allowManualResize) return;

      let startH = 0;
      let isDragging = false;
      const onMouseDown = () => {
        isDragging = true;
        startH = textarea.offsetHeight;
      };
      const onMouseUp = () => {
        if (!isDragging) return;
        isDragging = false;
        if (textarea.offsetHeight !== startH) {
          userResizedRef.current = true;
          lastManualHeightRef.current = textarea.offsetHeight;
          if (textarea.scrollHeight > textarea.clientHeight) {
            textarea.style.overflowY = 'auto';
          }
        }
      };

      textarea.addEventListener('mousedown', onMouseDown);
      window.addEventListener('mouseup', onMouseUp);
      return () => {
        textarea.removeEventListener('mousedown', onMouseDown);
        window.removeEventListener('mouseup', onMouseUp);
      };
    }, [allowManualResize]);

    const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
      adjustHeight();
      onChange?.(e);
    };

    return (
      <textarea
        ref={textareaRef}
        value={value}
        defaultValue={defaultValue}
        onChange={handleChange}
        onInput={(e) => {
          adjustHeight();
          onInput?.(e);
        }}
        className={`input auto-grow-textarea scroll-area scroll-area--compact ${className}`}
        style={{
          minHeight: `${minPx}px`,
          maxHeight: `${maxPx}px`,
          resize: allowManualResize ? 'vertical' : 'none',
          overflowX: 'auto',
          lineHeight: 1.5,
          boxSizing: 'border-box',
          ...style,
        }}
        {...props}
      />
    );
  }
);

AutoResizeTextarea.displayName = 'AutoResizeTextarea';
export default AutoResizeTextarea;
