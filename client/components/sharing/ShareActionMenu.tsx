'use client';
import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';

export interface ShareActionMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  variant?: 'default' | 'danger' | 'accent';
  disabled?: boolean;
  onSelect: () => void;
}

interface ShareActionMenuProps {
  label: string;
  items: ShareActionMenuItem[];
}

export default function ShareActionMenu({ label, items }: ShareActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<'bottom' | 'top'>('bottom');
  const openedByKeyboardRef = useRef(false);
  const { shouldRender, isClosing: menuClosing } = useAnimatedPresence(open, 150);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    let focusFirst: number | undefined;
    if (openedByKeyboardRef.current) {
      focusFirst = window.setTimeout(() => {
        const firstItem = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not([disabled])');
        firstItem?.focus();
      }, 10);
    }

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        setOpen(false);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        const menuItems = Array.from(
          menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])') || []
        );
        if (menuItems.length === 0) return;
        e.preventDefault();
        const currentIdx = menuItems.indexOf(document.activeElement as HTMLButtonElement);
        let nextIdx = 0;
        if (e.key === 'ArrowDown') {
          nextIdx = currentIdx < 0 ? 0 : (currentIdx + 1) % menuItems.length;
        } else if (e.key === 'ArrowUp') {
          nextIdx = currentIdx <= 0 ? menuItems.length - 1 : currentIdx - 1;
        } else if (e.key === 'End') {
          nextIdx = menuItems.length - 1;
        }
        menuItems[nextIdx]?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside, { passive: true });
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      if (focusFirst !== undefined) window.clearTimeout(focusFirst);
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (items.length === 0) return null;

  const toggleMenu = (fromKeyboard: boolean) => {
    if (!open && triggerRef.current && typeof window !== 'undefined') {
      const rect = triggerRef.current.getBoundingClientRect();
      const estimatedHeight = items.length * 36 + 16;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      setPlacement(spaceBelow < estimatedHeight + 12 && spaceAbove > spaceBelow ? 'top' : 'bottom');
    }
    openedByKeyboardRef.current = fromKeyboard;
    setOpen((prev) => !prev);
  };

  return (
    <div ref={containerRef} className="share-action-menu-wrap">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => toggleMenu(e.detail === 0)}
        className="btn btn-ghost share-action-menu-trigger"
      >
        <MoreHorizontal size={16} />
      </button>

      {shouldRender && (
        <div
          ref={menuRef}
          role="menu"
          aria-label={label}
          className="share-action-menu-dropdown animate-slide-down"
          data-placement={placement}
          data-closing={menuClosing ? 'true' : 'false'}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              data-variant={item.variant || 'default'}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className="share-action-menu-item"
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
