'use client';

import { useState, useMemo, useRef, useEffect } from 'react';
import Link from 'next/link';
import Header from '@/components/layout/Header';
import { useTaskContext } from '@/context/TaskContext';
import {
  Search,
  X,
  Calendar,
  CheckSquare,
  Sparkles,
  PhoneCall,
  Shield,
  ArrowRight,
  Lightbulb,
  FileSpreadsheet,
  Layers,
  HelpCircle,
  Keyboard,
  Clock,
  Mail,
  Zap,
  Settings,
  Share2,
  SlidersHorizontal,
  Palette,
  ChevronDown,
  LayoutDashboard,
  Cpu,
} from 'lucide-react';

type CategoryId = 'all' | 'dashboard' | 'tasks' | 'followups' | 'sharing' | 'system';

interface FaqItem {
  id: string;
  category: Exclude<CategoryId, 'all'>;
  question: string;
  summary: string;
  steps: string[];
  tip: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  action: {
    label: string;
    href: string;
  };
  keywords: string[];
}

interface CategoryOption {
  id: CategoryId;
  label: string;
  description: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

interface ModuleOverview {
  title: string;
  route: string;
  summary: string;
  category: Exclude<CategoryId, 'all'>;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const MODULES: ModuleOverview[] = [
  {
    title: 'Dashboard',
    route: '/',
    summary: 'Live status counters, overdue/escalated attention cards, and cascading time scope.',
    category: 'dashboard',
    icon: LayoutDashboard,
  },
  {
    title: 'Tasks Workbench',
    route: '/tasks',
    summary: 'Task register, checklists, status reason notes, bulk actions, and Excel/PDF/ZIP exports.',
    category: 'tasks',
    icon: CheckSquare,
  },
  {
    title: 'Follow-Up Workspace',
    route: '/follow-ups',
    summary: 'Multi-channel communication timelines, proof attachments, and escalation tracking.',
    category: 'followups',
    icon: PhoneCall,
  },
  {
    title: 'Share & Access',
    route: '/sharing',
    summary: 'Public status portal, PIN-protected recipients, temporary links, and live session audits.',
    category: 'sharing',
    icon: Share2,
  },
  {
    title: 'Settings & AI Engine',
    route: '/settings',
    summary: 'Gemini/Groq/Grok failover, escalation rules, notification alerts, themes, and auto-lock.',
    category: 'system',
    icon: Settings,
  },
];

const CATEGORIES: CategoryOption[] = [
  {
    id: 'all',
    label: 'All Topics',
    description: 'Complete reference across every module',
    icon: Layers,
  },
  {
    id: 'dashboard',
    label: 'Dashboard & Scope',
    description: 'Date navigation and attention cards',
    icon: Calendar,
  },
  {
    id: 'tasks',
    label: 'Tasks & AI Quick-Add',
    description: 'Creation, checklists, status notes, and AI parsing',
    icon: Sparkles,
  },
  {
    id: 'followups',
    label: 'Follow-Ups & Escalations',
    description: 'Communication logs, proofs, and alerts',
    icon: PhoneCall,
  },
  {
    id: 'sharing',
    label: 'Share & Access Portal',
    description: 'Public links, PIN recipients, and audit logs',
    icon: Share2,
  },
  {
    id: 'system',
    label: 'Exports, Themes & Security',
    description: 'Reports, AI providers, themes, and passcode lock',
    icon: Shield,
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'cascading-calendar',
    category: 'dashboard',
    question: 'How does cascading calendar navigation work?',
    summary: 'Drill down from Year to Month, 6-day Work Week (Monday to Saturday), single Day, or All Time.',
    steps: [
      'Choose a Year from the scope bar above your summary cards or task table.',
      'Select any Month or 6-day Work Week tab to focus on that operational cycle.',
      'Click a specific Day pill or choose "All Time" to inspect your complete backlog.',
    ],
    tip: 'Your selected date scope stays synchronized between the Dashboard, Tasks register, and Follow-Up workspace.',
    icon: Calendar,
    action: { label: 'Open Dashboard', href: '/' },
    keywords: ['year', 'month', 'week', 'day', 'calendar', 'scope', 'dates', 'cascading', 'all time'],
  },
  {
    id: 'metrics-and-filters',
    category: 'dashboard',
    question: 'How do summary cards and attention filters work?',
    summary: 'Track live counts for In Progress, Pending, and Completed tasks alongside Overdue and Escalated alerts.',
    steps: [
      'Click any primary status card (In Progress, Pending, or Completed) to filter the table below it.',
      'Click "Overdue Follow-Ups" to isolate tasks with missed or overdue follow-up dates.',
      'Click "Escalated Tasks" to surface items that have reached your configured follow-up threshold.',
    ],
    tip: 'Click an active summary card a second time to clear the filter and return to the full period view.',
    icon: Zap,
    action: { label: 'View Dashboard', href: '/' },
    keywords: ['summary', 'metrics', 'cards', 'overdue', 'escalated', 'in progress', 'pending', 'completed'],
  },
  {
    id: 'creating-tasks-checklists',
    category: 'tasks',
    question: 'How do I create tasks with departments, priorities, and checklists?',
    summary: 'Capture structured deliverables with Given By suggestions, due dates, priorities, and checkable subtasks.',
    steps: [
      'Click "+ New Task" in the top header from any page to open the creation modal.',
      'Fill in the Title, Task Date, optional Due Date, Priority (High, Medium, Low), and Given By contact.',
      'Add checklist subtasks to break multi-step work into individually checkable items.',
    ],
    tip: 'You can save multiple tasks consecutively inside the New Task modal without reopening it each time.',
    icon: CheckSquare,
    action: { label: 'Open Tasks', href: '/tasks' },
    keywords: ['new task', 'create', 'priority', 'high', 'medium', 'low', 'given by', 'subtasks', 'checklist'],
  },
  {
    id: 'status-reason-notes',
    category: 'tasks',
    question: 'How do task statuses and reason notes preserve history?',
    summary: 'Switch between In Progress, Pending, and Completed while keeping separate notes for each stage.',
    steps: [
      'Update a task status inline from the Tasks table or inside the Edit Task modal.',
      'Record active progress under "Reason (InProgress)" or blockers under "Reason (Pending)".',
      'Add final delivery or sign-off notes under "Remarks (Completed)" when closing a task.',
    ],
    tip: 'Notes saved under each status remain intact when you switch states, preserving full handover context.',
    icon: Clock,
    action: { label: 'Manage Tasks', href: '/tasks' },
    keywords: ['status', 'pending', 'inprogress', 'completed', 'reason', 'remarks', 'history', 'notes'],
  },
  {
    id: 'search-filter-bulk',
    category: 'tasks',
    question: 'How do search, multi-field sorting, and bulk actions work?',
    summary: 'Combine keyword search, multi-criteria filters, custom sorting, and bulk selection on the task register.',
    steps: [
      'Use the search bar to match task IDs, titles, descriptions, or contacts.',
      'Open Filters & Sort to narrow by Priority, Status, Given By, or custom Date Range and sort by Task ID, Date, Due Date, Priority, or Status.',
      'Select multiple rows using checkboxes to export selected records or delete them in bulk.',
    ],
    tip: 'Your active filters and panel state are remembered per session when navigating between pages.',
    icon: SlidersHorizontal,
    action: { label: 'Filter Tasks', href: '/tasks' },
    keywords: ['search', 'filter', 'sort', 'bulk', 'checkbox', 'delete', 'date range', 'given by'],
  },
  {
    id: 'ai-multilingual-parsing',
    category: 'tasks',
    question: 'How does the multilingual AI Quick-Add Assistant work?',
    summary: 'Turn freeform notes or voice dictation in English, Hindi, Marathi, or Hinglish into structured tasks.',
    steps: [
      'Open "+ New Task" in the header and switch to the "AI Assistant" tab.',
      'Type or dictate rough notes in English, Hindi, Marathi, or mixed Hinglish.',
      'Click "Extract Tasks" to generate draft cards with titles, dates, contacts, priorities, and subtasks.',
    ],
    tip: 'Spoken or informal notes are automatically normalized into clean, professional task titles and descriptions.',
    icon: Sparkles,
    action: { label: 'Open Tasks', href: '/tasks' },
    keywords: ['ai', 'voice', 'speech', 'marathi', 'hindi', 'hinglish', 'extract', 'dictate', 'quick-add'],
  },
  {
    id: 'ai-draft-refinement',
    category: 'tasks',
    question: 'Can I edit or regenerate AI drafts before saving?',
    summary: 'Review every extracted draft card, request targeted AI revisions, and rely on automatic draft recovery.',
    steps: [
      'Inspect the extracted draft cards to adjust dates, priorities, or subtasks.',
      'Click "Improve This Task" on any card and describe what you want changed.',
      'Click "Save All Tasks" to commit approved drafts to your register.',
    ],
    tip: 'Unsaved AI prompt text and extracted draft cards are preserved across reloads until you save or clear them.',
    icon: Sparkles,
    action: { label: 'Open Tasks', href: '/tasks' },
    keywords: ['ai draft', 'improve', 'regenerate', 'refine', 'autosave', 'save all', 'quota'],
  },
  {
    id: 'logging-followups',
    category: 'followups',
    question: 'How do I log follow-ups, communication channels, and proof files?',
    summary: 'Track Phone Calls, WhatsApp, Email, In-Person, MS Teams, Google Meet, and Other interactions with attachments.',
    steps: [
      'Click the follow-up action on any task row or open the dedicated Follow-Up Workspace.',
      'Pick the channel (Phone Call, WhatsApp, Email, In-Person, MS Teams, Google Meet, or Other) and contact person.',
      'Log what was communicated, the response received, next action, next follow-up date, and attach proof files.',
    ],
    tip: 'Scheduled next follow-up dates are color-coded in your timeline so overdue callbacks stand out immediately.',
    icon: PhoneCall,
    action: { label: 'Open Follow-Ups', href: '/follow-ups' },
    keywords: ['followup', 'phone', 'whatsapp', 'email', 'teams', 'google meet', 'in-person', 'proof', 'attachment'],
  },
  {
    id: 'managerial-escalations',
    category: 'followups',
    question: 'How do escalation thresholds and recipient alerts work?',
    summary: 'Automatically flag stalled tasks and notify Manager, HOD, or DyHOD recipients when follow-up limits are reached.',
    steps: [
      'Open "Settings → Escalation" to set your follow-up touchpoint threshold.',
      'Add escalation recipients with their roles (Manager, HOD, DyHOD) and contact emails.',
      'When a task reaches the threshold, it receives an Escalated badge and triggers alerts in the Notification Bell and email digests.',
    ],
    tip: 'You can customize overdue, escalation, sound, daily digest, and desktop alert preferences under "Settings → Notifications".',
    icon: Zap,
    action: { label: 'Configure Escalation', href: '/settings?tab=escalation' },
    keywords: ['escalation', 'threshold', 'hod', 'dyhod', 'manager', 'bell', 'notifications', 'digest'],
  },
  {
    id: 'public-and-temp-links',
    category: 'sharing',
    question: 'How do public status links and temporary share links work?',
    summary: 'Share a read-only live status portal with external stakeholders using either a lifetime public link or scheduled temporary links.',
    steps: [
      'Open "Share & Access" from the sidebar to manage your public status portal.',
      'Enable the Public Link for continuous read-only access, or regenerate its token at any time to invalidate the old URL.',
      'Create Temporary Share Links with custom durations or scheduled start times for time-boxed stakeholder reviews.',
    ],
    tip: 'Public viewers see live progress in a clean read-only dashboard without access to your internal editing tools.',
    icon: Share2,
    action: { label: 'Manage Sharing', href: '/sharing' },
    keywords: ['share', 'public link', 'temporary link', 'status portal', 'read-only', 'regenerate', 'token'],
  },
  {
    id: 'recipients-and-audit',
    category: 'sharing',
    question: 'How do PIN-protected recipients and live session audits work?',
    summary: 'Grant private email-based access with PIN verification, custom expiry, and real-time session monitoring.',
    steps: [
      'In "Share & Access → Recipients", add a stakeholder email with a 4-digit PIN and access duration or custom expiry.',
      'Recipients verify their PIN on the shared portal before viewing tasks.',
      'Use the "Live Sessions & Audit" tab to inspect active viewer sessions, access history, and revoke access immediately if needed.',
    ],
    tip: 'Public links and private recipient access are managed independently—disabling one does not disrupt the other.',
    icon: Shield,
    action: { label: 'Open Share & Access', href: '/sharing' },
    keywords: ['recipient', 'pin', 'audit', 'session', 'revoke', 'expiry', 'private access'],
  },
  {
    id: 'exports-and-registers',
    category: 'system',
    question: 'What export formats are supported for reports and archives?',
    summary: 'Download formatted Excel spreadsheets, printable PDF registers, or complete ZIP bundles with attachment media.',
    steps: [
      'Filter your Tasks or Follow-Ups view to the exact period, status, or selected rows you want to report.',
      'Click "Export" in the toolbar and choose Excel (.xlsx), PDF Register, or ZIP Archive.',
      'Wait for the download to complete with period-aware filenames and full status/reason history.',
    ],
    tip: 'ZIP exports package your task register together with uploaded follow-up proof files for offline archiving.',
    icon: FileSpreadsheet,
    action: { label: 'Go to Tasks', href: '/tasks' },
    keywords: ['export', 'excel', 'xlsx', 'pdf', 'zip', 'archive', 'register', 'download'],
  },
  {
    id: 'ai-engine-and-themes',
    category: 'system',
    question: 'How do I configure AI providers and switch between Dark and Light themes?',
    summary: 'Set up Automatic Backup failover across Google Gemini, Groq, and xAI Grok, and switch between Obsidian Dark and Kanso Light themes.',
    steps: [
      'Go to "Settings → General" to choose between Dark Mode (Obsidian Frosted Glass) and Light Mode (Zen Washi & Sumi Ink).',
      'Under AI Engine Configuration, choose "Automatic Backup" or pin a specific model (Google Gemini, Groq, or xAI Grok).',
      'Add and validate your API keys so AI Quick-Add automatically fails over if one provider hits a quota limit.',
    ],
    tip: 'Automatic Backup tries Google Gemini first and seamlessly switches to Groq or xAI Grok when limits are reached.',
    icon: Cpu,
    action: { label: 'Open General Settings', href: '/settings?tab=general' },
    keywords: ['ai engine', 'gemini', 'groq', 'grok', 'api key', 'theme', 'dark mode', 'light mode', 'kanso'],
  },
  {
    id: 'security-and-autolock',
    category: 'system',
    question: 'How do master passcode and inactivity auto-lock protect my workspace?',
    summary: 'Gate your workbench behind a master passcode with configurable inactivity timeouts and instant manual lock.',
    steps: [
      'Open "Settings → Security" to configure or update your master passcode.',
      'Select an inactivity auto-lock duration (between 5 and 60 minutes).',
      'Click your profile avatar in the top-right header and choose "Lock Session" whenever stepping away.',
    ],
    tip: 'Auto-lock engages automatically after idle periods while preserving your current route once unlocked.',
    icon: Shield,
    action: { label: 'Security Settings', href: '/settings?tab=security' },
    keywords: ['security', 'password', 'passcode', 'auto-lock', 'timeout', 'lock session', 'privacy'],
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Set Period',
    desc: 'Pick Year, Month, 6-day Work Week, or Day on the cascading scope bar.',
  },
  {
    step: '02',
    title: 'Capture Tasks',
    desc: 'Add tasks manually or dictate in English, Hindi, Marathi, or Hinglish via AI.',
  },
  {
    step: '03',
    title: 'Follow Up',
    desc: 'Check off subtasks, update stage reasons, log call proofs, and track escalations.',
  },
  {
    step: '04',
    title: 'Report & Share',
    desc: 'Export Excel/PDF/ZIP registers or share PIN-protected and public status links.',
  },
];

const KEYBOARD_SHORTCUTS = [
  { key: '/', desc: 'Focus FAQ search bar' },
  { key: 'Esc', desc: 'Clear search or reset category' },
  { key: '+ New Task', desc: 'Open task creation modal from header' },
  { key: 'Space / Enter', desc: 'Expand or collapse focused FAQ item' },
];

export default function HelpPage() {
  const { filters, handleTaskCreated } = useTaskContext();
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<CategoryId>('all');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({
    'cascading-calendar': true,
    'ai-multilingual-parsing': true,
  });

  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchQueryRef = useRef(searchQuery);
  searchQueryRef.current = searchQuery;

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeTag = document.activeElement?.tagName;
      const isInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

      if (e.key === '/' && !isInput) {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'Escape') {
        if (searchQueryRef.current) {
          setSearchQuery('');
        } else {
          setActiveCategory('all');
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filteredFaqs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return FAQ_ITEMS.filter((item) => {
      const matchesCategory = activeCategory === 'all' || item.category === activeCategory;
      if (!matchesCategory) return false;
      if (!q) return true;

      return (
        item.question.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.tip.toLowerCase().includes(q) ||
        item.steps.some((s) => s.toLowerCase().includes(q)) ||
        item.keywords.some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [activeCategory, searchQuery]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: FAQ_ITEMS.length };
    for (const item of FAQ_ITEMS) {
      counts[item.category] = (counts[item.category] || 0) + 1;
    }
    return counts;
  }, []);

  const isSearching = searchQuery.trim().length > 0;

  const isItemOpen = (id: string) => {
    if (isSearching) return true;
    return Boolean(openIds[id]);
  };

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const allVisibleOpen =
    filteredFaqs.length > 0 && filteredFaqs.every((item) => isItemOpen(item.id));

  const toggleAllVisible = () => {
    const nextState = !allVisibleOpen;
    setOpenIds((prev) => {
      const updated = { ...prev };
      for (const item of filteredFaqs) {
        updated[item.id] = nextState;
      }
      return updated;
    });
  };

  const activeCategoryMeta = CATEGORIES.find((c) => c.id === activeCategory) || CATEGORIES[0];

  return (
    <div className="page-layout">
      <Header filters={filters} onTaskCreated={handleTaskCreated} />

      <main className="page-content">
        <div className="help-hub-wrap">
          <header className="help-hero">
            <div className="help-hero-badge">
              <HelpCircle size={13} />
              <span>Help &amp; FAQ Reference</span>
            </div>
            <h1 className="help-hero-title">Everything in TasksManager, explained clearly</h1>
            <p className="help-hero-subtitle">
              Browse step-by-step answers covering Dashboard scope, Tasks, Multilingual AI, Follow-Ups, Share &amp; Access, Exports, and Security.
            </p>

            <div className="help-search-box">
              <Search size={16} className="help-search-icon" />
              <input
                id="help-search-input"
                name="helpSearch"
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any feature (e.g. AI quick-add, PIN recipient, escalation, Excel, Kanso...)"
                className="help-search-input"
                aria-label="Search FAQ topics"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="help-search-clear"
                  title="Clear search"
                >
                  <X size={12} />
                  <span>Clear</span>
                </button>
              ) : (
                <span className="help-search-shortcut" title="Press / to search">
                  /
                </span>
              )}
            </div>
          </header>

          <section className="help-modules-section" aria-label="Platform Modules">
            <div className="help-section-header-row">
              <div>
                <span className="help-section-eyebrow">Current Modules</span>
                <h2 className="help-section-title">Core Workspace Areas</h2>
              </div>
              <span className="help-section-hint">Select a module to filter FAQs or jump straight to it</span>
            </div>

            <div className="help-modules-grid">
              {MODULES.map((mod) => {
                const Icon = mod.icon;
                const isSelected = activeCategory === mod.category;

                return (
                  <div
                    key={mod.title}
                    className={`help-module-card ${isSelected ? 'is-selected' : ''}`}
                  >
                    <div className="help-module-card-top">
                      <div className="help-module-icon">
                        <Icon size={16} />
                      </div>
                      <Link href={mod.route} className="help-module-route-link">
                        <span>Open</span>
                        <ArrowRight size={12} />
                      </Link>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setActiveCategory((prev) => (prev === mod.category ? 'all' : mod.category))
                      }
                      className="help-module-filter-trigger"
                    >
                      <h3 className="help-module-title">{mod.title}</h3>
                      <p className="help-module-summary">{mod.summary}</p>
                    </button>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="help-faq-explorer" aria-label="Frequently Asked Questions">
            <aside className="help-category-rail" aria-label="FAQ Categories">
              <div className="help-rail-header">
                <span className="help-section-eyebrow">Categories</span>
              </div>
              <div className="help-category-pills" role="tablist">
                {CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  const isActive = activeCategory === cat.id;
                  const count = categoryCounts[cat.id] || 0;

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveCategory(cat.id)}
                      className={`help-category-pill ${isActive ? 'active' : ''}`}
                    >
                      <span className="help-category-pill-main">
                        <Icon size={14} />
                        <span>{cat.label}</span>
                      </span>
                      <span className="help-category-pill-count">{count}</span>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className="help-faq-stream">
              <div className="help-stream-toolbar">
                <div className="help-stream-meta">
                  <h2 className="help-stream-title">{activeCategoryMeta.label}</h2>
                  <p className="help-stream-subtitle">
                    {isSearching
                      ? `Showing ${filteredFaqs.length} result${filteredFaqs.length === 1 ? '' : 's'} for "${searchQuery}"`
                      : `${activeCategoryMeta.description} · ${filteredFaqs.length} guide${filteredFaqs.length === 1 ? '' : 's'}`}
                  </p>
                </div>

                {filteredFaqs.length > 0 && !isSearching && (
                  <button
                    type="button"
                    onClick={toggleAllVisible}
                    className="help-expand-all-btn"
                  >
                    {allVisibleOpen ? 'Collapse all' : 'Expand all'}
                  </button>
                )}
              </div>

              {filteredFaqs.length > 0 ? (
                <div className="help-accordion-list">
                  {filteredFaqs.map((item) => {
                    const ItemIcon = item.icon;
                    const categoryMeta = CATEGORIES.find((c) => c.id === item.category);
                    const open = isItemOpen(item.id);

                    return (
                      <article
                        key={item.id}
                        className={`help-faq-item ${open ? 'is-open' : ''}`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleItem(item.id)}
                          aria-expanded={open}
                          className="help-faq-trigger"
                        >
                          <div className="help-faq-trigger-left">
                            <div className="help-guide-icon-box">
                              <ItemIcon size={16} />
                            </div>
                            <div className="help-faq-heading-group">
                              <span className="help-faq-category-tag">
                                {categoryMeta?.label || 'Guide'}
                              </span>
                              <h3 className="help-faq-question">{item.question}</h3>
                              <p className="help-faq-summary">{item.summary}</p>
                            </div>
                          </div>
                          <span className={`help-faq-chevron ${open ? 'is-open' : ''}`} aria-hidden="true">
                            <ChevronDown size={16} />
                          </span>
                        </button>

                        {open && (
                          <div className="help-faq-panel">
                            <div className="help-guide-steps-wrap">
                              <span className="help-guide-steps-heading">How it works</span>
                              <ol className="help-guide-steps-list">
                                {item.steps.map((step, idx) => (
                                  <li key={idx} className="help-guide-step-item">
                                    <span className="help-guide-step-number">{idx + 1}</span>
                                    <span className="help-guide-step-text">{step}</span>
                                  </li>
                                ))}
                              </ol>
                            </div>

                            <div className="help-guide-tip-box">
                              <Lightbulb size={14} className="help-guide-tip-icon" />
                              <span className="help-guide-tip-text">
                                <strong>Tip:</strong> {item.tip}
                              </span>
                            </div>

                            <div className="help-guide-footer">
                              <Link href={item.action.href} className="help-guide-action-link">
                                <span>{item.action.label}</span>
                                <ArrowRight size={13} />
                              </Link>
                            </div>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="help-empty-state">
                  <Search size={26} className="help-empty-icon" />
                  <h3 className="help-empty-title">No matching guides found</h3>
                  <p className="help-empty-desc">
                    No topics matched &ldquo;{searchQuery}&rdquo;. Try another keyword or reset your filters.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setActiveCategory('all');
                    }}
                    className="help-empty-reset-btn"
                  >
                    Reset Search &amp; Filters
                  </button>
                </div>
              )}
            </div>
          </section>

          <section className="help-workflow-section" aria-label="Daily Workflow">
            <div className="help-workflow-header">
              <span className="help-section-eyebrow">Daily Flow</span>
              <h2 className="help-workflow-title">End-to-end operational cycle</h2>
            </div>
            <div className="help-workflow-grid">
              {WORKFLOW_STEPS.map((item) => (
                <div key={item.step} className="help-workflow-card">
                  <div className="help-workflow-step-badge">{item.step}</div>
                  <div className="help-workflow-card-body">
                    <h3 className="help-workflow-card-title">{item.title}</h3>
                    <p className="help-workflow-card-desc">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="help-utilities-grid" aria-label="Reference and Support">
            <div className="help-utility-card">
              <div className="help-utility-header">
                <Keyboard size={16} className="help-utility-icon" />
                <h3 className="help-utility-title">Keyboard Shortcuts</h3>
              </div>
              <p className="help-utility-desc">
                Navigate and filter faster across the help hub and task workbench.
              </p>
              <div className="help-shortcuts-list">
                {KEYBOARD_SHORTCUTS.map((item) => (
                  <div key={item.key} className="help-shortcut-row">
                    <kbd className="help-shortcut-key">{item.key}</kbd>
                    <span className="help-shortcut-desc">{item.desc}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="help-utility-card">
              <div className="help-utility-header">
                <Palette size={16} className="help-utility-icon" />
                <h3 className="help-utility-title">Themes, Security &amp; Access</h3>
              </div>
              <p className="help-utility-desc">
                Built-in controls keep your workspace readable and protected at all times.
              </p>
              <div className="help-security-points">
                <div className="help-security-item">
                  <span className="help-security-bullet" />
                  <span>Switch between Dark Mode (Obsidian Glass) and Light Mode (Kanso Washi) in Settings.</span>
                </div>
                <div className="help-security-item">
                  <span className="help-security-bullet" />
                  <span>Public links are strictly read-only; private recipients require 4-digit PIN verification.</span>
                </div>
                <div className="help-security-item">
                  <span className="help-security-bullet" />
                  <span>Inactivity auto-lock and instant header lock protect unattended sessions.</span>
                </div>
              </div>
            </div>
          </section>

          <footer className="help-support-footer">
            <div className="help-support-text">
              <h3 className="help-support-title">Need to adjust thresholds, AI keys, or sharing links?</h3>
              <p className="help-support-desc">
                Jump directly to Workbench Settings, Share &amp; Access, or reach out to support.
              </p>
            </div>
            <div className="help-support-actions">
              <a href="mailto:support@tasksmanager.local" className="help-support-btn">
                <Mail size={14} />
                <span>Email Support</span>
              </a>
              <Link href="/sharing" className="help-support-btn">
                <Share2 size={14} />
                <span>Share &amp; Access</span>
              </Link>
              <Link href="/settings" className="help-support-btn">
                <Settings size={14} />
                <span>Workbench Settings</span>
              </Link>
            </div>
          </footer>
        </div>
      </main>
    </div>
  );
}
