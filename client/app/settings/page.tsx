'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import Header from '@/components/layout/Header';
import { useTaskContext } from '@/context/TaskContext';
import { useEscalation } from '@/hooks/useEscalation';
import { apiFetch } from '@/lib/api';
import {
  lockSession,
  getSecurityConfig,
  TIMEOUT_OPTIONS,
  formatTimeoutDuration,
  DEFAULT_TIMEOUT_MS,
} from '@/lib/sessionManager';
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationPreferences,
} from '@/lib/notifications';
import {
  NOTIFICATION_TONES,
  NotificationToneId,
  isAudioPlaybackSupported,
  playNotificationTone,
} from '@/lib/notificationSound';
import {
  getLocalNotificationPreferences,
  getLocalTheme,
  setAccountNotificationPreferences,
  setAccountSecurityTimeout,
  setAccountTheme,
  subscribeToAccountPreferences,
  ThemeId,
} from '@/lib/accountSync';
import EscalationRecipientsManager from '@/components/follow-ups/EscalationRecipientsManager';
import AiEngineConfig from '@/components/settings/AiEngineConfig';
import { RecipientItem } from '@/types/escalation';
import { getSavedSettingsTab, saveSettingsTab } from '@/lib/appResumeState';
import { 
  Settings as SettingsIcon, 
  AlertTriangle, 
  Bell, 
  Shield, 
  Eye, 
  EyeOff, 
  CheckCircle2, 
  X, 
  Palette, 
  Volume2, 
  Mail, 
  Clock, 
  Smartphone,
  Save,
  ChevronLeft,
  ChevronRight,
  SlidersHorizontal,
  LayoutGrid,
  Key,
  Loader2
} from 'lucide-react';

const TABS = [
  { id: 'general', label: 'General', icon: SettingsIcon },
  { id: 'escalation', label: 'Escalation', icon: AlertTriangle },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'security', label: 'Security', icon: Shield },
];

interface ThemeOption {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  font: string;
  primaryColor: string;
  bgColor: string;
  palette: string[];
  gradient: string;
  isLight?: boolean;
}

const LIGHT_THEMES = ['kanso'];

const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'dark',
    name: 'Dark Mode',
    subtitle: 'Obsidian Frosted Glass',
    description: 'Deep obsidian translucent glass surfaces with cyber emerald, electric violet, and neon fuchsia gradient mixer.',
    font: 'Plus Jakarta Sans',
    primaryColor: '#00ff9d',
    bgColor: '#090a10',
    palette: ['#090a10', '#00ff9d', '#a855f7', '#ec4899', '#6366f1'],
    gradient: 'linear-gradient(135deg, #00ff9d 0%, #a855f7 50%, #ec4899 100%)',
    isLight: false,
  },
  {
    id: 'kanso',
    name: 'Light Mode',
    subtitle: 'Zen Washi & Sumi Ink',
    description: 'Japanese architectural minimalism with warm washi paper, artisan sumi ink typography, urushi vermilion accents, and kintsugi gold highlights.',
    font: 'Zen Kaku Gothic',
    primaryColor: '#dc3522',
    bgColor: '#f7f5f0',
    palette: ['#f7f5f0', '#dc3522', '#23201d', '#c59b27', '#2e7d47'],
    gradient: 'linear-gradient(135deg, #dc3522 0%, #c59b27 35%, #2e7d47 70%, #23201d 100%)',
    isLight: true,
  },
];

export default function SettingsPage() {
  const { filters, handleTaskCreated } = useTaskContext();
  const [activeTab, setActiveTabState] = useState('general');
  const [mobileNavMode, setMobileNavMode] = useState<'scroll' | 'grid'>('scroll');

  useEffect(() => {
    const savedTab = getSavedSettingsTab();
    if (savedTab && TABS.some((t) => t.id === savedTab)) {
      setActiveTabState(savedTab);
    }
  }, []);

  const setActiveTab = useCallback((tab: string) => {
    setActiveTabState(tab);
    saveSettingsTab(tab);
  }, []);
  const navListRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  // Check scroll boundary to reveal edge gradient masks & chevron buttons
  const checkNavScroll = useCallback(() => {
    const el = navListRef.current;
    if (!el) return;
    const { scrollLeft, scrollWidth, clientWidth } = el;
    setCanScrollLeft(scrollLeft > 4);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 6);
  }, []);

  // Support direct deep-linking to tabs (e.g. /settings?tab=notifications)
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab');
      const hash = window.location.hash.replace('#', '');
      const initialTab = tabParam || hash;
      if (initialTab && TABS.some(t => t.id === initialTab)) {
        setActiveTab(initialTab);
      }
    }
  }, []);

  useEffect(() => {
    const el = navListRef.current;
    if (!el) return;
    checkNavScroll();
    el.addEventListener('scroll', checkNavScroll, { passive: true });
    window.addEventListener('resize', checkNavScroll);
    return () => {
      el.removeEventListener('scroll', checkNavScroll);
      window.removeEventListener('resize', checkNavScroll);
    };
  }, [checkNavScroll, activeTab, mobileNavMode]);

  const handleSelectTab = (tabId: string) => {
    setActiveTab(tabId);
    if (mobileNavMode === 'scroll') {
      const el = navListRef.current;
      if (!el) return;
      const targetBtn = el.querySelector<HTMLElement>(`[data-tab-id="${tabId}"]`);
      if (targetBtn) {
        const isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        targetBtn.scrollIntoView({
          behavior: isReducedMotion ? 'auto' : 'smooth',
          inline: 'center',
          block: 'nearest',
        });
      }
    }
  };

  const handleScrollNav = (direction: 'left' | 'right') => {
    const el = navListRef.current;
    if (!el) return;
    const offset = direction === 'left' ? -160 : 160;
    const isReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: offset, behavior: isReducedMotion ? 'auto' : 'smooth' });
  };

  const handleKeyDownTab = (e: React.KeyboardEvent, currentIndex: number) => {
    let nextIndex = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % TABS.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + TABS.length) % TABS.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = TABS.length - 1;
    }

    if (nextIndex !== -1) {
      e.preventDefault();
      const nextTab = TABS[nextIndex];
      handleSelectTab(nextTab.id);
      const el = navListRef.current;
      const targetBtn = el?.querySelector<HTMLElement>(`[data-tab-id="${nextTab.id}"]`);
      targetBtn?.focus();
    }
  };

  const { settings, updateSettings, loading } = useEscalation();
  const [isSaving, setIsSaving] = useState(false);
  const [currentTheme, setCurrentTheme] = useState('dark');
  const [pendingTheme, setPendingTheme] = useState<string | null>(null);
  const [themeSuccess, setThemeSuccess] = useState(false);

  // Local settings for escalation
  const [localSettings, setLocalSettings] = useState<{
    enabled: boolean;
    threshold: number;
    toRecipients: RecipientItem[];
    ccRecipients: RecipientItem[];
    bccRecipients: RecipientItem[];
  }>({ 
    enabled: false, 
    threshold: 3,
    toRecipients: [],
    ccRecipients: [],
    bccRecipients: []
  });

  // Security password state
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [passwordError, setPasswordError] = useState('');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);

  // Escalation confirmation & success state
  const [showEscalationConfirmModal, setShowEscalationConfirmModal] = useState(false);
  const [escalationSaved, setEscalationSaved] = useState(false);
  const [escalationSaveError, setEscalationSaveError] = useState<string | null>(null);

  // Inactivity timeout state
  const [timeoutSaved, setTimeoutSaved] = useState(false);
  const [timeoutSavedMsg, setTimeoutSavedMsg] = useState('');
  const [selectedTimeoutMs, setSelectedTimeoutMs] = useState<number>(() => getSecurityConfig().timeoutMs);

  // Notifications preferences state (synced via accountSync)
  const [notifPreferences, setNotifPreferences] = useState<NotificationPreferences>(DEFAULT_NOTIFICATION_PREFERENCES);
  const [notifSaved, setNotifSaved] = useState(false);
  const [desktopNotifBlocked, setDesktopNotifBlocked] = useState(false);
  const [audioStatusMsg, setAudioStatusMsg] = useState<string | null>(null);
  const [audioSupported, setAudioSupported] = useState(true);

  useEffect(() => {
    const syncLocalState = () => {
      setCurrentTheme(getLocalTheme());
      setNotifPreferences(getLocalNotificationPreferences());
      setSelectedTimeoutMs(getSecurityConfig().timeoutMs);
    };

    syncLocalState();

    try {
      setAudioSupported(isAudioPlaybackSupported());
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'denied') {
        setDesktopNotifBlocked(true);
      }
    } catch {}

    return subscribeToAccountPreferences(syncLocalState);
  }, []);

  const handleSelectTheme = (newThemeId: string) => {
    if (newThemeId === currentTheme) return;
    setPendingTheme(newThemeId);
  };

  const handleConfirmTheme = () => {
    if (!pendingTheme) return;
    const themeId = pendingTheme as ThemeId;
    setCurrentTheme(themeId);
    setPendingTheme(null);
    setThemeSuccess(true);
    setTimeout(() => setThemeSuccess(false), 3000);
    void setAccountTheme(themeId);
  };

  const handleCancelTheme = () => {
    setPendingTheme(null);
  };

  const handleToggleNotif = async (key: 'overdueAlerts' | 'escalationAlerts' | 'soundAlerts' | 'desktopAlerts') => {
    const nextVal = !notifPreferences[key];

    if (key === 'desktopAlerts' && nextVal && typeof window !== 'undefined' && 'Notification' in window) {
      if (Notification.permission === 'default') {
        try {
          const perm = await Notification.requestPermission();
          if (perm !== 'granted') {
            setDesktopNotifBlocked(perm === 'denied');
            return;
          }
        } catch {
          return;
        }
      } else if (Notification.permission === 'denied') {
        setDesktopNotifBlocked(true);
        return;
      }
      setDesktopNotifBlocked(false);
    }

    const updated = { ...notifPreferences, [key]: nextVal };
    setNotifPreferences(updated);
    setNotifSaved(true);
    setTimeout(() => setNotifSaved(false), 2500);
    void setAccountNotificationPreferences(updated);
  };

  const handleToneChange = (tone: NotificationToneId) => {
    const updated = { ...notifPreferences, soundTone: tone };
    setNotifPreferences(updated);
    setNotifSaved(true);
    setTimeout(() => setNotifSaved(false), 2500);
    void setAccountNotificationPreferences(updated);
  };

  const handlePreviewTone = async () => {
    setAudioStatusMsg(null);
    const result = await playNotificationTone(notifPreferences.soundTone, { fromUserGesture: true });
    if (!result.played) {
      setAudioStatusMsg(
        result.reason === 'unsupported'
          ? 'Audio playback is not supported in this browser.'
          : 'Browser blocked audio playback. Interact with the page or check site sound permissions.'
      );
    }
  };

  const handlePasswordUpdate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isUpdatingPassword) return;

    const trimmed = newPassword.trim();
    const trimmedConfirm = confirmPassword.trim();

    if (!trimmed) {
      setPasswordError('Please enter a new password first.');
      return;
    }
    if (trimmed.length < 4) {
      setPasswordError('Password must be at least 4 characters long.');
      return;
    }
    if (trimmed !== trimmedConfirm) {
      setPasswordError('Passwords do not match. Please ensure both fields are identical.');
      return;
    }

    setPasswordError('');
    setIsUpdatingPassword(true);

    try {
      const res = await apiFetch<{ success: boolean; passwordUpdatedAt?: string }>('/api/settings/update-password', {
        method: 'POST',
        body: { newPassword: trimmed },
      });

      localStorage.removeItem('tasksmanager_master_hash');
      const rawConf = localStorage.getItem('securityConfig');
      if (rawConf) {
        try {
          const parsed = JSON.parse(rawConf);
          delete parsed.password;
          localStorage.setItem('securityConfig', JSON.stringify(parsed));
        } catch {}
      }

      setNewPassword('');
      setConfirmPassword('');
      setPasswordSaved(true);
      setPasswordError('');

      setTimeout(() => {
        lockSession('password_changed');
      }, 1200);
    } catch (err: any) {
      setPasswordError(err instanceof Error ? err.message : 'Could not save password to server.');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  useEffect(() => {
    if (settings) {
      let toList: RecipientItem[] = [];
      if (Array.isArray(settings.toRecipients) && settings.toRecipients.length > 0) {
        toList = settings.toRecipients;
      } else {
        if (settings.managerEmail) toList.push({ email: settings.managerEmail, tag: 'Manager' });
        if (settings.hodEmail) toList.push({ email: settings.hodEmail, tag: 'HOD' });
        if (settings.dyhodEmail) toList.push({ email: settings.dyhodEmail, tag: 'Dy.HOD' });
      }

      let ccList: RecipientItem[] = [];
      if (Array.isArray(settings.ccRecipients) && settings.ccRecipients.length > 0) {
        ccList = settings.ccRecipients;
      } else if (settings.ccEmail) {
        ccList = settings.ccEmail
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean)
          .map((email) => ({ email, tag: 'CC' }));
      }

      let bccList: RecipientItem[] = [];
      if (Array.isArray(settings.bccRecipients) && settings.bccRecipients.length > 0) {
        bccList = settings.bccRecipients;
      }

      setLocalSettings({ 
        enabled: settings.enabled ?? false, 
        threshold: settings.threshold ?? 3,
        toRecipients: toList,
        ccRecipients: ccList,
        bccRecipients: bccList
      });
    }
  }, [settings]);

  const handleInitiateEscalationSave = () => {
    setEscalationSaveError(null);
    if (localSettings.enabled) {
      if (typeof localSettings.threshold !== 'number' || localSettings.threshold < 1) {
        setEscalationSaveError('Threshold must be at least 1 follow-up.');
        return;
      }

      if (localSettings.toRecipients.length === 0) {
        setEscalationSaveError(
          'At least one primary recipient (Manager, HOD, or Dy.HOD) is required in TO when escalation is enabled.'
        );
        return;
      }

      const hasPrimaryRole = localSettings.toRecipients.some((r) =>
        /manager|hod|dy.*hod|deputy/i.test(r.tag)
      );

      if (!hasPrimaryRole) {
        setEscalationSaveError(
          'Please ensure at least one recipient in TO is assigned the role of Manager, HOD, or Dy.HOD.'
        );
        return;
      }
    }
    setShowEscalationConfirmModal(true);
  };

  const handleConfirmEscalationSave = async () => {
    setIsSaving(true);
    setShowEscalationConfirmModal(false);
    setEscalationSaveError(null);
    try {
      await updateSettings({
        enabled: localSettings.enabled,
        threshold: localSettings.threshold,
        toRecipients: localSettings.toRecipients,
        ccRecipients: localSettings.ccRecipients,
        bccRecipients: localSettings.bccRecipients,
      });
      setEscalationSaved(true);
      setTimeout(() => setEscalationSaved(false), 5000);
    } catch (err: any) {
      setEscalationSaveError(err?.message || 'Failed to update escalation settings.');
    } finally {
      setIsSaving(false);
    }
  };

  const hasChanges = 
    localSettings.enabled !== settings?.enabled || 
    localSettings.threshold !== settings?.threshold ||
    JSON.stringify(localSettings.toRecipients) !== JSON.stringify(settings?.toRecipients || []) ||
    JSON.stringify(localSettings.ccRecipients) !== JSON.stringify(settings?.ccRecipients || []) ||
    JSON.stringify(localSettings.bccRecipients) !== JSON.stringify(settings?.bccRecipients || []);

  return (
    <div className="page-layout">
      <Header filters={filters} onTaskCreated={handleTaskCreated} />

      <main className="page-content" style={{ maxWidth: 1100 }}>
        <div className="settings-layout">

          {/* Settings Navigation Bar (Adaptive Sidebar / Touch Scroll Bar with Visual Affordances) */}
          <aside className="settings-nav" aria-label="Settings Categories">
            <div className="settings-nav-header">
              <h1 className="settings-nav-title">Settings</h1>

              {/* Mobile View Mode Switcher: Scroll ↔ vs 2x2 Grid ⊞ */}
              <div className="settings-nav-mode-toggle" role="group" aria-label="Tab Layout Mode">
                <button
                  type="button"
                  onClick={() => setMobileNavMode('scroll')}
                  className={`settings-mode-btn ${mobileNavMode === 'scroll' ? 'active' : ''}`}
                  title="Horizontal Scroll View"
                  aria-pressed={mobileNavMode === 'scroll'}
                >
                  <SlidersHorizontal size={12} />
                  <span>Scroll</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMobileNavMode('grid')}
                  className={`settings-mode-btn ${mobileNavMode === 'grid' ? 'active' : ''}`}
                  title="2x2 Grid View (All tabs visible)"
                  aria-pressed={mobileNavMode === 'grid'}
                >
                  <LayoutGrid size={12} />
                  <span>Grid (All)</span>
                </button>
              </div>
            </div>

            {/* In Grid Mode (all 4 tabs immediately accessible on mobile without scrolling) */}
            {mobileNavMode === 'grid' ? (
              <nav className="settings-nav-grid" role="tablist" aria-label="Settings Tabs">
                {TABS.map((tab, idx) => {
                  const isActive = activeTab === tab.id;
                  const Icon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      data-tab-id={tab.id}
                      onClick={() => handleSelectTab(tab.id)}
                      onKeyDown={(e) => handleKeyDownTab(e, idx)}
                      className={`settings-nav-btn ${isActive ? 'active' : ''}`}
                      role="tab"
                      aria-selected={isActive}
                      type="button"
                    >
                      <Icon style={{ width: 16, height: 16, flexShrink: 0 }} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </nav>
            ) : (
              /* In Scroll Mode (with dynamic edge gradients, chevrons, and step dots) */
              <>
                <div className="settings-nav-scroll-container">
                  {/* Left scroll chevron */}
                  {canScrollLeft && (
                    <button
                      type="button"
                      onClick={() => handleScrollNav('left')}
                      className="settings-nav-chevron settings-nav-chevron-left"
                      aria-label="Scroll tabs left"
                      title="Previous tabs"
                    >
                      <ChevronLeft size={16} />
                    </button>
                  )}

                  <div 
                    className={`settings-nav-scroll-wrap ${canScrollLeft ? 'has-overflow-left' : ''} ${canScrollRight ? 'has-overflow-right' : ''}`}
                  >
                    <nav 
                      ref={navListRef}
                      className="settings-nav-list" 
                      role="tablist"
                      aria-label="Settings Tabs"
                    >
                      {TABS.map((tab, idx) => {
                        const isActive = activeTab === tab.id;
                        const Icon = tab.icon;
                        return (
                          <button
                            key={tab.id}
                            data-tab-id={tab.id}
                            onClick={() => handleSelectTab(tab.id)}
                            onKeyDown={(e) => handleKeyDownTab(e, idx)}
                            className={`settings-nav-btn ${isActive ? 'active' : ''}`}
                            role="tab"
                            aria-selected={isActive}
                            type="button"
                          >
                            <Icon style={{ width: 16, height: 16, flexShrink: 0 }} />
                            <span>{tab.label}</span>
                          </button>
                        );
                      })}
                    </nav>
                  </div>

                  {/* Right scroll chevron */}
                  {canScrollRight && (
                    <button
                      type="button"
                      onClick={() => handleScrollNav('right')}
                      className="settings-nav-chevron settings-nav-chevron-right"
                      aria-label="Scroll tabs right"
                      title="More tabs"
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>

                {/* Mobile Scroll Meta & Dot Progress Indicator */}
                <div className="settings-nav-meta">
                  <span className="settings-nav-hint">
                    {canScrollRight ? 'Swipe tabs or tap › for more' : 'All tabs visible'}
                  </span>
                  <div className="settings-nav-dots" role="presentation">
                    {TABS.map((tab) => {
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => handleSelectTab(tab.id)}
                          className={`settings-nav-dot ${isActive ? 'active' : ''}`}
                          title={`Go to ${tab.label}`}
                          aria-label={`Go to ${tab.label}`}
                        />
                      );
                    })}
                  </div>
                </div>
              </>
            )}
          </aside>

          {/* Settings Content & Container Query Context */}
          <section className="settings-content">
            {activeTab === 'general' && (
              <div className="animate-fade-in" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div className="settings-header">
                  <h2>General Preferences</h2>
                  <p>Manage application themes, visual appearance, and interface customization.</p>
                </div>

                <div className="settings-card">
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Active Color Theme</div>
                      <p className="settings-row-desc">
                        Select a curated color palette. Switching themes updates your dashboard, typography, and controls.
                      </p>
                    </div>
                    {themeSuccess && (
                      <span style={{ fontSize: 12, color: 'var(--completed)', display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700 }}>
                        <CheckCircle2 size={16} /> Theme applied successfully
                      </span>
                    )}
                  </div>

                  {/* Interactive Theme Selection Grid with Intrinsic Cards */}
                  <div className="settings-theme-grid">
                    {THEME_OPTIONS.map((theme) => {
                      const isSelected = currentTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          onClick={() => handleSelectTheme(theme.id)}
                          className={`settings-theme-card ${isSelected ? 'active' : ''}`}
                          style={{
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 10,
                            padding: '16px',
                            textAlign: 'left',
                            position: 'relative',
                            transition: 'background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out)',
                          }}
                        >
                          <div className="settings-theme-card-header" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                              <span
                                style={{
                                  width: 14,
                                  height: 14,
                                  borderRadius: '50%',
                                  backgroundColor: theme.primaryColor,
                                  display: 'inline-block',
                                  boxShadow: `0 0 10px ${theme.primaryColor}80`,
                                  flexShrink: 0,
                                }}
                              />
                              <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                                <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', whiteSpace: 'nowrap' }}>
                                  {theme.name}
                                </span>
                                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                                  {theme.subtitle}
                                </span>
                              </div>
                            </div>
                            <span
                              className="settings-theme-badge"
                              style={{
                                background: isSelected ? 'var(--accent-subtle)' : 'var(--bg-hover)',
                                color: isSelected ? 'var(--accent)' : 'var(--text-muted)',
                                border: `1px solid ${isSelected ? 'var(--accent)' : 'transparent'}`,
                                flexShrink: 0,
                                padding: '3px 10px',
                                borderRadius: 12,
                                fontSize: 11,
                                fontWeight: 700,
                              }}
                            >
                              {isSelected ? 'Active' : 'Select'}
                            </span>
                          </div>

                          {/* Gradient Mixer Bar */}
                          <div
                            title={`${theme.name} Gradient Mixer`}
                            style={{
                              width: '100%',
                              height: 10,
                              borderRadius: 6,
                              background: theme.gradient,
                              border: '1px solid rgba(255,255,255,0.12)',
                              boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.15)',
                            }}
                          />

                          {/* 5-Color Chromatic Palette Swatches & Typography Badge */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                              {theme.palette.map((color, idx) => (
                                <span
                                  key={idx}
                                  title={`Tone #${idx + 1}: ${color}`}
                                  style={{
                                    width: 18,
                                    height: 18,
                                    borderRadius: '50%',
                                    backgroundColor: color,
                                    border: '1px solid var(--border)',
                                    display: 'inline-block',
                                    boxShadow: idx === 1 ? `0 0 6px ${color}60` : undefined,
                                    flexShrink: 0,
                                  }}
                                />
                              ))}
                            </div>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                padding: '2px 8px',
                                borderRadius: 6,
                                background: 'var(--bg-hover)',
                                color: 'var(--text-secondary)',
                                border: '1px solid var(--border)',
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                              }}
                            >
                              {theme.font}
                            </span>
                          </div>

                          <p style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: 0, lineHeight: 1.45 }}>
                            {theme.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <AiEngineConfig />
              </div>
            )}

            {activeTab === 'escalation' && (
              <div className="animate-fade-in" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div className="settings-header">
                  <h2>Escalation Policies</h2>
                  <p>Configure automatic warnings and designated email recipients when tasks require excess follow-ups.</p>
                </div>

                {loading && !settings ? (
                  <div style={{ padding: 36, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
                    <div className="animate-spin" style={{ width: 22, height: 22, border: '2px solid var(--border)', borderTopColor: 'var(--accent)', borderRadius: '50%', margin: '0 auto 10px' }} />
                    Loading policies…
                  </div>
                ) : (
                  <div className="settings-card">
                    {/* Escalation Success Alert */}
                    {escalationSaved && (
                      <div className="app-inline-alert app-inline-alert-success animate-fade-in" role="status">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <CheckCircle2 size={18} />
                          <span>Escalation policies saved and synchronized successfully!</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEscalationSaved(false)}
                          style={{ background: 'transparent', border: 'none', color: 'currentColor', cursor: 'pointer', padding: 2 }}
                          aria-label="Dismiss alert"
                        >
                          <X size={16} />
                        </button>
                      </div>
                    )}

                    {/* Escalation Error Alert */}
                    {escalationSaveError && (
                      <div style={{
                        padding: '12px 16px',
                        background: 'rgba(255, 59, 48, 0.1)',
                        border: '1px solid var(--high)',
                        borderRadius: 'var(--radius-md, 6px)',
                        color: 'var(--high)',
                        fontSize: 13,
                        fontWeight: 700,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                      }}>
                        <AlertTriangle size={18} />
                        <span>{escalationSaveError}</span>
                      </div>
                    )}

                    {/* SMTP Delivery Status */}
                    {settings && (
                      <div
                        style={{
                          padding: '10px 14px',
                          borderRadius: 'var(--radius-md, 6px)',
                          border: `1px solid ${settings.smtpConfigured ? 'rgba(34, 197, 94, 0.3)' : 'rgba(245, 158, 11, 0.35)'}`,
                          background: settings.smtpConfigured ? 'rgba(34, 197, 94, 0.06)' : 'rgba(245, 158, 11, 0.08)',
                          color: settings.smtpConfigured ? 'var(--completed)' : 'var(--pending)',
                          fontSize: 12.5,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        {settings.smtpConfigured ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                        <span>
                          {settings.smtpConfigured
                            ? 'Email delivery is configured (SMTP credentials detected on server).'
                            : 'SMTP credentials are not configured on the server. Escalations will be logged as failed until SMTP is set.'}
                        </span>
                      </div>
                    )}

                    {/* Enable Toggle */}
                    <div className="settings-row">
                      <div className="settings-row-text">
                        <div className="settings-row-title">Enable Escalation Alerts</div>
                        <p className="settings-row-desc">
                          Shows automated high-priority warning flags across the dashboard for tasks exceeding follow-up limits.
                        </p>
                      </div>
                      <div className="settings-row-action">
                        <button
                          onClick={() => setLocalSettings(s => ({ ...s, enabled: !s.enabled }))}
                          role="switch"
                          aria-checked={localSettings.enabled}
                          type="button"
                          style={{
                            width: 44,
                            height: 24,
                            borderRadius: 24,
                            flexShrink: 0,
                            background: localSettings.enabled ? 'var(--accent)' : 'var(--bg-elevated)',
                            border: `1px solid ${localSettings.enabled ? 'var(--accent)' : 'var(--border)'}`,
                            position: 'relative',
                            cursor: 'pointer',
                            transition: 'background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out)',
                          }}
                        >
                          <div style={{
                            width: 18,
                            height: 18,
                            borderRadius: '50%',
                            background: '#fff',
                            position: 'absolute',
                            top: 2,
                            left: localSettings.enabled ? 22 : 2,
                            transition: 'left 0.2s var(--ease-smooth)',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.25)'
                          }} />
                        </button>
                      </div>
                    </div>

                    <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                    {/* Follow-up Threshold */}
                    <div className="settings-row" style={{
                      opacity: localSettings.enabled ? 1 : 0.4,
                      transition: 'opacity 0.2s',
                      pointerEvents: localSettings.enabled ? 'auto' : 'none',
                    }}>
                      <div className="settings-row-text">
                        <div className="settings-row-title">Follow-Up Threshold</div>
                        <p className="settings-row-desc">
                          Number of active follow-ups required on a single task before escalation triggers.
                        </p>
                      </div>
                      <div className="settings-row-action">
                        <input
                          id="escalation-threshold-input"
                          name="escalationThreshold"
                          aria-label="Escalation follow-up threshold"
                          type="number"
                          min="1"
                          max="20"
                          disabled={!localSettings.enabled}
                          value={localSettings.threshold}
                          onChange={(e) => setLocalSettings(s => ({ ...s, threshold: parseInt(e.target.value) || 1 }))}
                          className="input"
                          style={{ width: 80, textAlign: 'center', fontSize: 14, padding: '8px 12px' }}
                        />
                      </div>
                    </div>

                    <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                    {/* Recipient Sections via EscalationRecipientsManager */}
                    <div style={{
                      opacity: localSettings.enabled ? 1 : 0.4,
                      transition: 'opacity 0.2s',
                      pointerEvents: localSettings.enabled ? 'auto' : 'none',
                    }}>
                      <EscalationRecipientsManager
                        toRecipients={localSettings.toRecipients}
                        setToRecipients={(updater) =>
                          setLocalSettings((prev) => ({
                            ...prev,
                            toRecipients: typeof updater === 'function' ? updater(prev.toRecipients) : updater,
                          }))
                        }
                        ccRecipients={localSettings.ccRecipients}
                        setCcRecipients={(updater) =>
                          setLocalSettings((prev) => ({
                            ...prev,
                            ccRecipients: typeof updater === 'function' ? updater(prev.ccRecipients) : updater,
                          }))
                        }
                        bccRecipients={localSettings.bccRecipients}
                        setBccRecipients={(updater) =>
                          setLocalSettings((prev) => ({
                            ...prev,
                            bccRecipients: typeof updater === 'function' ? updater(prev.bccRecipients) : updater,
                          }))
                        }
                        disabled={!localSettings.enabled || isSaving}
                      />
                    </div>

                    {/* Save Button */}
                    <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 6 }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleInitiateEscalationSave}
                        disabled={isSaving || !hasChanges}
                        style={{ fontSize: 13, padding: '9px 24px', display: 'flex', alignItems: 'center', gap: 8 }}
                      >
                        {isSaving ? (
                          <>
                            <div className="animate-spin" style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%' }} />
                            Saving…
                          </>
                        ) : (
                          <>
                            <Save size={15} />
                            Save Changes
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="animate-fade-in" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div className="settings-header">
                  <h2>Notification Preferences</h2>
                  <p>Fine-tune when and how you receive alerts, reminder sounds, and milestone updates.</p>
                </div>

                <div className="settings-card">
                  {notifSaved && (
                    <div className="app-inline-alert app-inline-alert-success animate-fade-in" role="status">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <CheckCircle2 size={16} />
                        <span>Notification preferences updated successfully</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setNotifSaved(false)}
                        style={{ background: 'transparent', border: 'none', color: 'currentColor', cursor: 'pointer', padding: 2 }}
                        aria-label="Dismiss alert"
                      >
                        <X size={15} />
                      </button>
                    </div>
                  )}

                  {/* Overdue Alerts */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Overdue Follow-Up Alerts</div>
                      <p className="settings-row-desc">
                        Include overdue follow-up items in the header Notification Center and alert counters.
                      </p>
                    </div>
                    <div className="settings-row-action">
                      <button
                        onClick={() => handleToggleNotif('overdueAlerts')}
                        role="switch"
                        aria-checked={notifPreferences.overdueAlerts}
                        type="button"
                        style={{
                          width: 44,
                          height: 24,
                          borderRadius: 24,
                          flexShrink: 0,
                          background: notifPreferences.overdueAlerts ? 'var(--accent)' : 'var(--bg-elevated)',
                          border: `1px solid ${notifPreferences.overdueAlerts ? 'var(--accent)' : 'var(--border)'}`,
                          position: 'relative',
                          cursor: 'pointer',
                          transition: 'background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out)',
                        }}
                      >
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          background: '#fff',
                          position: 'absolute',
                          top: 2,
                          left: notifPreferences.overdueAlerts ? 22 : 2,
                          transition: 'left 0.2s var(--ease-smooth)',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.25)'
                        }} />
                      </button>
                    </div>
                  </div>

                  <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                  {/* Escalation Alerts */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Escalated Task Alerts</div>
                      <p className="settings-row-desc">
                        Include tasks that exceeded the follow-up threshold in the header Notification Center.
                      </p>
                    </div>
                    <div className="settings-row-action">
                      <button
                        onClick={() => handleToggleNotif('escalationAlerts')}
                        role="switch"
                        aria-checked={notifPreferences.escalationAlerts}
                        type="button"
                        style={{
                          width: 44,
                          height: 24,
                          borderRadius: 24,
                          flexShrink: 0,
                          background: notifPreferences.escalationAlerts ? 'var(--accent)' : 'var(--bg-elevated)',
                          border: `1px solid ${notifPreferences.escalationAlerts ? 'var(--accent)' : 'var(--border)'}`,
                          position: 'relative',
                          cursor: 'pointer',
                          transition: 'background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out)',
                        }}
                      >
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          background: '#fff',
                          position: 'absolute',
                          top: 2,
                          left: notifPreferences.escalationAlerts ? 22 : 2,
                          transition: 'left 0.2s var(--ease-smooth)',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.25)'
                        }} />
                      </button>
                    </div>
                  </div>

                  <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                  {/* Audible Feedback */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Notification Sound Cues</div>
                      <p className="settings-row-desc">
                        Play a brief tone when new overdue or escalated alerts appear, or when opening notifications.
                      </p>
                    </div>
                    <div className="settings-row-action">
                      <button
                        onClick={() => handleToggleNotif('soundAlerts')}
                        role="switch"
                        aria-checked={notifPreferences.soundAlerts}
                        type="button"
                        style={{
                          width: 44,
                          height: 24,
                          borderRadius: 24,
                          flexShrink: 0,
                          background: notifPreferences.soundAlerts ? 'var(--accent)' : 'var(--bg-elevated)',
                          border: `1px solid ${notifPreferences.soundAlerts ? 'var(--accent)' : 'var(--border)'}`,
                          position: 'relative',
                          cursor: 'pointer',
                          transition: 'background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out)',
                        }}
                      >
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          background: '#fff',
                          position: 'absolute',
                          top: 2,
                          left: notifPreferences.soundAlerts ? 22 : 2,
                          transition: 'left 0.2s var(--ease-smooth)',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.25)'
                        }} />
                      </button>
                    </div>
                  </div>

                  {/* Sound Tone Selector & Preview */}
                  <div className="settings-row" style={{ opacity: audioSupported ? 1 : 0.6 }}>
                    <div className="settings-row-text">
                      <div className="settings-row-title">Notification Tone</div>
                      <p className="settings-row-desc">
                        Choose the audio cue played for in-app alert chimes.
                        {!audioSupported && (
                          <span style={{ display: 'block', color: 'var(--high)', marginTop: 4, fontSize: 12 }}>
                            Web Audio API is not available in this browser.
                          </span>
                        )}
                        {audioStatusMsg && (
                          <span style={{ display: 'block', color: 'var(--high)', marginTop: 4, fontSize: 12 }}>
                            {audioStatusMsg}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="settings-row-action" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <select
                        id="notification-tone-select"
                        name="notificationTone"
                        className="input"
                        aria-label="Notification Tone"
                        value={notifPreferences.soundTone || 'chime'}
                        onChange={(e) => handleToneChange(e.target.value as NotificationToneId)}
                        disabled={!audioSupported}
                        style={{ minWidth: 150, fontSize: 13, padding: '7px 10px' }}
                      >
                        {NOTIFICATION_TONES.map((tone) => (
                          <option key={tone.id} value={tone.id}>
                            {tone.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="btn btn-ghost"
                        onClick={handlePreviewTone}
                        disabled={!audioSupported}
                        style={{ fontSize: 12.5, padding: '7px 12px', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                      >
                        <Volume2 size={14} />
                        Preview
                      </button>
                    </div>
                  </div>

                  <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                  {/* Desktop Browser Notifications */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Desktop Browser Notifications</div>
                      <p className="settings-row-desc">
                        Send a system alert using your device&apos;s notification tone when new overdue or escalated items appear (falls back to the built-in chime if disabled).
                        {desktopNotifBlocked && (
                          <span style={{ display: 'block', color: 'var(--high)', marginTop: 4, fontSize: 12 }}>
                            Browser notifications are blocked for this site. Please allow notifications in your browser settings.
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="settings-row-action">
                      <button
                        onClick={() => handleToggleNotif('desktopAlerts')}
                        role="switch"
                        aria-checked={notifPreferences.desktopAlerts}
                        type="button"
                        style={{
                          width: 44,
                          height: 24,
                          borderRadius: 24,
                          flexShrink: 0,
                          background: notifPreferences.desktopAlerts ? 'var(--accent)' : 'var(--bg-elevated)',
                          border: `1px solid ${notifPreferences.desktopAlerts ? 'var(--accent)' : 'var(--border)'}`,
                          position: 'relative',
                          cursor: 'pointer',
                          transition: 'background-color 0.2s var(--ease-out), border-color 0.2s var(--ease-out), color 0.2s var(--ease-out), box-shadow 0.2s var(--ease-out)',
                        }}
                      >
                        <div style={{
                          width: 18,
                          height: 18,
                          borderRadius: '50%',
                          background: '#fff',
                          position: 'absolute',
                          top: 2,
                          left: notifPreferences.desktopAlerts ? 22 : 2,
                          transition: 'left 0.2s var(--ease-smooth)',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.25)'
                        }} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'security' && (
              <div className="animate-fade-in" style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 20 }}>
                <div className="settings-header">
                  <h2>Security Configuration</h2>
                  <p>Manage access control passwords, automatic session timeouts, and manual app locks.</p>
                </div>

                <div className="settings-card">
                  {/* Password Success Alert Banner */}
                  {passwordSaved && (
                    <div className="app-inline-alert app-inline-alert-success animate-fade-in" role="status">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <CheckCircle2 size={18} />
                        <span>Master Application Password updated successfully! Your workspace is secured.</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPasswordSaved(false)}
                        style={{ background: 'transparent', border: 'none', color: 'currentColor', cursor: 'pointer', padding: 2 }}
                        aria-label="Dismiss message"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  )}

                  {/* Password Error Alert Banner */}
                  {passwordError && (
                    <div className="app-inline-alert app-inline-alert-danger animate-fade-in" role="alert">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <AlertTriangle size={18} />
                        <span>{passwordError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPasswordError('')}
                        style={{ background: 'transparent', border: 'none', color: 'currentColor', cursor: 'pointer', padding: 2 }}
                        aria-label="Dismiss error"
                      >
                        <X size={16} />
                      </button>
                    </div>
                  )}

                  {/* Master Password Form */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Master Application Password</div>
                      <p className="settings-row-desc">
                        Change the secret code required to unlock your workspace. Requires at least 4 characters.
                      </p>
                    </div>
                    
                    <form 
                      onSubmit={handlePasswordUpdate} 
                      className="settings-password-form"
                    >
                      <div className="settings-password-input-wrap">
                        <input
                          id="settings-new-password"
                          name="newPassword"
                          aria-label="New passcode"
                          type={showPassword ? "text" : "password"}
                          placeholder="New password (min 4 characters)…"
                          className="input"
                          value={newPassword}
                          disabled={isUpdatingPassword}
                          style={{ width: '100%', fontSize: 14, padding: '9px 36px 9px 12px' }}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            if (passwordError) setPasswordError('');
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          style={{
                            position: 'absolute',
                            right: 8,
                            top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            padding: 4,
                          }}
                          title={showPassword ? 'Hide password' : 'Show password'}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                          {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>

                      <div className="settings-password-input-wrap">
                        <input
                          id="settings-confirm-password"
                          name="confirmPassword"
                          aria-label="Confirm new passcode"
                          type={showConfirmPassword ? "text" : "password"}
                          placeholder="Confirm new password…"
                          className="input"
                          value={confirmPassword}
                          disabled={isUpdatingPassword}
                          style={{ width: '100%', fontSize: 14, padding: '9px 36px 9px 12px' }}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (passwordError) setPasswordError('');
                          }}
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                          style={{
                            position: 'absolute',
                            right: 8,
                            top: '50%',
                            transform: 'translateY(-50%)',
                            background: 'transparent',
                            border: 'none',
                            cursor: 'pointer',
                            color: 'var(--text-muted)',
                            display: 'flex',
                            alignItems: 'center',
                            padding: 4,
                          }}
                          title={showConfirmPassword ? 'Hide password' : 'Show password'}
                          aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                        >
                          {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>

                      <button
                        type="submit"
                        disabled={isUpdatingPassword}
                        className="btn btn-primary"
                        style={{
                          fontSize: 13,
                          padding: '9px 20px',
                          whiteSpace: 'nowrap',
                          alignSelf: 'flex-start',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          opacity: isUpdatingPassword ? 0.75 : 1,
                          cursor: isUpdatingPassword ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {isUpdatingPassword ? (
                          <>
                            <Loader2 size={15} className="animate-spin" />
                            <span>Updating Password…</span>
                          </>
                        ) : (
                          'UPDATE PASSWORD'
                        )}
                      </button>
                    </form>
                  </div>

                  <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                  {/* Auth Timeout */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Auto-Lock Inactivity Timeout</div>
                      <p className="settings-row-desc">
                        Automatically lock the screen after idle inactivity to protect sensitive client data.
                      </p>
                      {selectedTimeoutMs === 0 && (
                        <p style={{ color: 'var(--high)', fontSize: 12, marginTop: 6, marginBottom: 0, fontWeight: 550 }}>
                          Your workspace stays unlocked while TasksManager is active. It automatically locks after 5 minutes away from the website.
                        </p>
                      )}
                    </div>
                    <div className="settings-row-action">
                      <select
                        id="auto-lock-timeout-select"
                        name="autoLockTimeout"
                        aria-label="Auto-lock inactivity timeout"
                        className="input"
                        style={{ width: 'min(200px, 100%)', fontSize: 14, padding: '8px 12px' }}
                        value={selectedTimeoutMs.toString()}
                        onChange={(e) => {
                          const val = parseInt(e.target.value, 10);
                          setSelectedTimeoutMs(val);
                          void setAccountSecurityTimeout(val);
                          const message = val === 0
                            ? 'Auto-lock inactivity timeout set to Never.'
                            : `Auto-lock inactivity timeout set to ${formatTimeoutDuration(val)}.`;
                          setTimeoutSavedMsg(message);
                          setTimeoutSaved(true);
                          setTimeout(() => setTimeoutSaved(false), 4000);
                        }}
                      >
                        {TIMEOUT_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value.toString()}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div style={{ height: 1, background: 'var(--border-subtle)' }} />

                  {/* Manual Lock Application */}
                  <div className="settings-row">
                    <div className="settings-row-text">
                      <div className="settings-row-title">Immediate Workspace Lock</div>
                      <p className="settings-row-desc">
                        Lock the application immediately. You will need your master password to resume work.
                      </p>
                    </div>
                    <div className="settings-row-action">
                      <button
                        className="btn"
                        style={{
                          background: 'transparent',
                          color: 'var(--high)',
                          borderColor: 'var(--high)',
                          padding: '8px 16px',
                          fontSize: 13,
                        }}
                        onClick={() => {
                          const currentPath = typeof window !== 'undefined' ? window.location.pathname + window.location.search : undefined;
                          lockSession('manual', currentPath);
                        }}
                      >
                        Lock Workspace
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      </main>

      {/* Theme Confirmation Modal (Responsive dialog) */}
      {pendingTheme && (() => {
        const targetTheme = THEME_OPTIONS.find(t => t.id === pendingTheme);

        return (
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 9999,
              backgroundColor: 'rgba(0, 0, 0, 0.75)',
              backdropFilter: 'blur(4px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 'clamp(12px, 4vw, 24px)',
            }}
            onClick={handleCancelTheme}
          >
            <div
              className="card animate-fade-in"
              style={{
                maxWidth: 440,
                width: '100%',
                padding: 'clamp(18px, 4vw, 24px)',
                background: 'var(--bg-surface)',
                border: '2px solid var(--border)',
                borderRadius: 'var(--radius-lg, 8px)',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5)',
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>
                  Apply New Theme?
                </h3>
                <button
                  onClick={handleCancelTheme}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    padding: 4,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body */}
              <p style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5, margin: 0 }}>
                Are you sure you want to change the theme? This will update the color scheme and appearance across the entire website.
              </p>

              {/* Theme Preview Card */}
              {targetTheme && (
                <div
                  style={{
                    padding: '16px',
                    borderRadius: 'var(--radius-md, 8px)',
                    border: '1px solid var(--border)',
                    backgroundColor: 'var(--bg-elevated)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: '50%',
                          backgroundColor: targetTheme.primaryColor,
                          border: '2px solid rgba(255,255,255,0.25)',
                          display: 'inline-block',
                          boxShadow: `0 0 10px ${targetTheme.primaryColor}80`,
                          flexShrink: 0,
                        }}
                      />
                      <div>
                        <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', display: 'block' }}>
                          {targetTheme.name}
                        </span>
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {targetTheme.subtitle} • Font: <strong>{targetTheme.font}</strong>
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                      {targetTheme.palette.map((color, idx) => (
                        <span
                          key={idx}
                          title={`Color #${idx + 1}: ${color}`}
                          style={{
                            width: 14,
                            height: 14,
                            borderRadius: '50%',
                            backgroundColor: color,
                            border: '1px solid var(--border)',
                            display: 'inline-block',
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Gradient mixer bar */}
                  <div
                    style={{
                      width: '100%',
                      height: 12,
                      borderRadius: 6,
                      background: targetTheme.gradient,
                      border: '1px solid var(--border)',
                      boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.1)',
                    }}
                  />

                  <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, lineHeight: 1.45 }}>
                    {targetTheme.description}
                  </p>
                </div>
              )}

              {/* Action Buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn"
                  onClick={handleCancelTheme}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border)',
                    color: 'var(--text-secondary)',
                    padding: '8px 16px',
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 'var(--radius-md, 6px)',
                    cursor: 'pointer',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={handleConfirmTheme}
                  style={{
                    padding: '8px 18px',
                    fontSize: 13,
                    fontWeight: 600,
                    borderRadius: 'var(--radius-md, 6px)',
                    cursor: 'pointer',
                  }}
                >
                  Apply Theme
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Timeout feedback toast pop */}
      {timeoutSaved && (
        <div className="app-toast app-toast-success" role="status">
          <div className="app-toast-icon">
            <CheckCircle2 size={16} />
          </div>
          <span className="app-toast-text">{timeoutSavedMsg}</span>
          <button
            type="button"
            className="app-toast-dismiss"
            onClick={() => setTimeoutSaved(false)}
            aria-label="Dismiss toast"
          >
            <X size={14} />
          </button>
        </div>
      )}


      {/* Escalation Policies Confirmation Modal */}
      {showEscalationConfirmModal && (
        <div
          className="app-dialog-overlay"
          onClick={() => setShowEscalationConfirmModal(false)}
        >
          <div
            className="app-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 460 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-amber" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-amber">
                  <AlertTriangle style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-amber">
                    Policy Configuration
                  </div>
                  <h3 className="app-dialog-title">Save Escalation Policies?</h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowEscalationConfirmModal(false)}
                className="app-dialog-close-btn"
                aria-label="Close"
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p className="app-dialog-desc">
                Are you sure you want to update and apply these escalation alert settings?
              </p>

              <div className="app-dialog-card" style={{ margin: 0, gap: 10 }}>
                <div className="app-dialog-row">
                  <span className="app-dialog-label">Status:</span>
                  <span style={{ fontWeight: 700, color: localSettings.enabled ? 'var(--completed)' : 'var(--text-secondary)' }}>
                    {localSettings.enabled ? 'Enabled' : 'Disabled'}
                  </span>
                </div>
                <div className="app-dialog-row">
                  <span className="app-dialog-label">Follow-up Threshold:</span>
                  <span className="app-dialog-value">
                    {localSettings.threshold} follow-ups
                  </span>
                </div>
                <div className="app-dialog-row">
                  <span className="app-dialog-label">Primary Recipients (TO):</span>
                  <span className="app-dialog-value">
                    {localSettings.toRecipients.length > 0
                      ? localSettings.toRecipients.map((r) => r.tag).join(', ')
                      : 'None'}
                  </span>
                </div>
                {localSettings.ccRecipients.length > 0 && (
                  <div className="app-dialog-row">
                    <span className="app-dialog-label">CC Recipients:</span>
                    <span className="app-dialog-value">{localSettings.ccRecipients.length} configured</span>
                  </div>
                )}
                {localSettings.bccRecipients.length > 0 && (
                  <div className="app-dialog-row">
                    <span className="app-dialog-label">BCC Recipients:</span>
                    <span className="app-dialog-value">{localSettings.bccRecipients.length} configured</span>
                  </div>
                )}
              </div>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => setShowEscalationConfirmModal(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-amber"
                onClick={handleConfirmEscalationSave}
              >
                Save Policies
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
