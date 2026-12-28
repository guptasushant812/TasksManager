'use client';
import Link from 'next/link';
import Image from 'next/image';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, CheckSquare, PhoneCall, Share2, Settings, HelpCircle, Menu, X } from 'lucide-react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { useAnimatedPresence } from '@/hooks/useAnimatedPresence';

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ style?: React.CSSProperties; className?: string }>;
  nofollow?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/', icon: LayoutDashboard },
  { label: 'Tasks', href: '/tasks', icon: CheckSquare, nofollow: true },
  { label: 'Follow-Ups', href: '/follow-ups', icon: PhoneCall, nofollow: true },
  { label: 'Share & Access', href: '/sharing', icon: Share2, nofollow: true },
];

const BOTTOM_ITEMS: NavItem[] = [
  { label: 'Settings', href: '/settings', icon: Settings, nofollow: true },
  { label: 'Help', href: '/help', icon: HelpCircle },
];

function isRouteActive(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === '/') return pathname === '/';
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDesktop, setIsDesktop] = useState(true);
  const { shouldRender: showMobileBackdrop, isClosing: backdropClosing } = useAnimatedPresence(mobileOpen, 180);

  const sidebarRef = useRef<HTMLElement>(null);
  const toggleButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const restoreFocusOnCloseRef = useRef(false);

  const closeDrawer = useCallback((restoreFocus: boolean) => {
    restoreFocusOnCloseRef.current = restoreFocus;
    setMobileOpen(false);
  }, []);

  // Track lg breakpoint so mobile modal/inert attributes never apply on desktop
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mediaQuery = window.matchMedia('(min-width: 1024px)');
    const syncBreakpoint = (matches: boolean) => {
      setIsDesktop(matches);
      if (matches) {
        restoreFocusOnCloseRef.current = false;
        setMobileOpen(false);
      }
    };

    syncBreakpoint(mediaQuery.matches);
    const handleChange = (e: MediaQueryListEvent) => syncBreakpoint(e.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, []);

  // Close mobile drawer when route changes without stealing focus back to toggle
  useEffect(() => {
    restoreFocusOnCloseRef.current = false;
    setMobileOpen(false);
  }, [pathname]);

  // Prevent background scroll when mobile drawer is open
  useEffect(() => {
    if (mobileOpen && !isDesktop) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileOpen, isDesktop]);

  // Move focus into drawer on open and restore to toggle button on explicit close
  useEffect(() => {
    if (isDesktop) return;

    if (mobileOpen) {
      const frame = requestAnimationFrame(() => {
        closeButtonRef.current?.focus();
      });
      return () => cancelAnimationFrame(frame);
    }

    if (restoreFocusOnCloseRef.current) {
      restoreFocusOnCloseRef.current = false;
      toggleButtonRef.current?.focus();
    }
  }, [mobileOpen, isDesktop]);

  // Handle Escape dismissal and Tab focus containment while mobile drawer is open
  useEffect(() => {
    if (!mobileOpen || isDesktop) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeDrawer(true);
        return;
      }

      if (e.key !== 'Tab' || !sidebarRef.current) return;

      const focusable = Array.from(
        sidebarRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
        )
      ).filter((el) => !el.hasAttribute('disabled') && el.offsetParent !== null);

      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (e.shiftKey && (document.activeElement === first || !sidebarRef.current.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !sidebarRef.current.contains(document.activeElement))) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, isDesktop, closeDrawer]);

  // Hide sidebar on public status pages and status 404s
  if (pathname === '/status' || pathname?.startsWith('/status/')) return null;

  const isMobileDrawer = !isDesktop;
  const isClosedMobileDrawer = isMobileDrawer && !mobileOpen;

  return (
    <>
      <button
        ref={toggleButtonRef}
        type="button"
        className="sidebar-mobile-toggle lg:hidden"
        onClick={() => setMobileOpen(true)}
        aria-label="Open navigation"
        aria-controls="app-sidebar-drawer"
        aria-expanded={mobileOpen}
        aria-hidden={mobileOpen ? true : undefined}
        tabIndex={mobileOpen ? -1 : undefined}
      >
        <Menu className="h-5 w-5" style={{ color: 'var(--text-primary)' }} />
      </button>

      {showMobileBackdrop && (
        <div
          className="sidebar-mobile-overlay lg:hidden"
          data-closing={backdropClosing ? 'true' : 'false'}
          onClick={() => closeDrawer(true)}
          aria-hidden="true"
        />
      )}

      <aside
        id="app-sidebar-drawer"
        ref={sidebarRef}
        aria-label="Primary navigation"
        role={isMobileDrawer && mobileOpen ? 'dialog' : undefined}
        aria-modal={isMobileDrawer && mobileOpen ? true : undefined}
        aria-hidden={isClosedMobileDrawer ? true : undefined}
        inert={isClosedMobileDrawer ? true : undefined}
        className={`app-sidebar scroll-area fixed inset-y-0 left-0 z-[70] transform lg:relative lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="app-sidebar-brand">
          <Link
            href="/"
            className="group/brand"
            style={{ display: 'flex', alignItems: 'center', gap: 12, textDecoration: 'none', flex: 1, minWidth: 0 }}
            onClick={() => closeDrawer(false)}
          >
            <span
              className="relative flex items-center justify-center overflow-hidden"
              style={{
                width: 34,
                height: 34,
                borderRadius: '10px',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                boxShadow: 'var(--shadow-taste-sm)',
                transition: 'transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
                flexShrink: 0,
              }}
            >
              <Image
                src="/icon-192.png"
                alt="TasksManager Logo"
                width={26}
                height={26}
                priority
                className="transition-transform duration-300 group-hover/brand:scale-110"
                style={{
                  width: 26,
                  height: 26,
                  objectFit: 'contain',
                }}
              />
            </span>
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span style={{ fontSize: 15, fontWeight: 750, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
                TasksManager
              </span>
              <span style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)', letterSpacing: '0.02em' }}>
                Workbench
              </span>
            </div>
          </Link>

          <button
            ref={closeButtonRef}
            type="button"
            className="sidebar-drawer-close lg:hidden"
            onClick={() => closeDrawer(true)}
            aria-label="Close navigation"
          >
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        <div className="app-sidebar-nav scroll-area">
          <div className="app-sidebar-eyebrow">
            Navigation
          </div>
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {NAV_ITEMS.map((item) => {
              const isActive = isRouteActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-item ${isActive ? 'active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => closeDrawer(false)}
                  {...(item.nofollow ? { rel: 'nofollow' } : {})}
                >
                  <item.icon style={{ width: 18, height: 18 }} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="app-sidebar-bottom">
          <nav style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
            {BOTTOM_ITEMS.map((item) => {
              const isActive = isRouteActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`nav-item ${isActive ? 'active' : ''}`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => closeDrawer(false)}
                  {...(item.nofollow ? { rel: 'nofollow' } : {})}
                >
                  <item.icon style={{ width: 18, height: 18 }} />
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </aside>
    </>
  );
}
