'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { TaskFilters } from '@/types/task';
import ManualTaskForm, { SyncStatus } from './ManualTaskForm';
import AiInputForm from './AiInputForm';
import { PenLine, Sparkles, X, ArrowLeft, RefreshCw, CloudCheck, CheckCircle2 } from 'lucide-react';
import { fetchAiDraftState, fetchManualDraftState, countRawTextTasks } from '@/lib/aiDraftService';
import { useAnimatedClose } from '@/hooks/useAnimatedPresence';

interface NewTaskModalProps {
  defaultFilters: TaskFilters;
  initialMode?: Mode;
  onModeChange?: (mode: Mode) => void;
  onClose: () => void;
  onSaved: () => void;
}

type Mode = null | 'manual' | 'ai';

export default function NewTaskModal({ defaultFilters, initialMode = null, onModeChange, onClose, onSaved }: NewTaskModalProps) {
  const [mode, setModeState] = useState<Mode>(initialMode);
  const [manualDraftCount, setManualDraftCount] = useState<number>(0);
  const [initialManualDrafts, setInitialManualDrafts] = useState<any[] | null>(null);
  const [hasAiDraft, setHasAiDraft] = useState(false);
  const [draftCount, setDraftCount] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const [manualSyncStatus, setManualSyncStatus] = useState<SyncStatus>('idle');
  const [isManualRestoring, setIsManualRestoring] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isConfirmationView, setIsConfirmationView] = useState(false);
  const isProcessingRef = useRef(false);
  isProcessingRef.current = isProcessing;
  const hasPersistedTasksRef = useRef(false);
  const modalRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const { isClosing, triggerClose } = useAnimatedClose(
    () => (hasPersistedTasksRef.current ? onSaved() : onClose()),
    180
  );

  const handleConfirmationStateChange = useCallback((isConfirm: boolean, hasPersisted: boolean) => {
    setIsConfirmationView(isConfirm);
    if (hasPersisted) {
      hasPersistedTasksRef.current = true;
    }
  }, []);

  const setMode = useCallback((nextMode: Mode) => {
    setModeState(nextMode);
    onModeChange?.(nextMode);
  }, [onModeChange]);

  useEffect(() => {
    setModeState(initialMode);
  }, [initialMode]);

  const handleCloseModal = useCallback(() => {
    if (isProcessingRef.current) return;
    triggerClose();
  }, [triggerClose]);

  const handleBackToSelection = useCallback(() => {
    if (isProcessingRef.current || isConfirmationView) return;
    setMode(null);
    setManualSyncStatus('idle');
    setIsProcessing(false);
  }, [setMode, isConfirmationView]);

  useEffect(() => {
    setMounted(true);
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!isProcessingRef.current) {
          handleCloseModal();
        }
        return;
      }

      if (e.key === 'Tab' && modalRef.current) {
        const focusables = modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !modalRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !modalRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [handleCloseModal]);

  useEffect(() => {
    if (!mounted || !modalRef.current) return;
    if (!modalRef.current.contains(document.activeElement)) {
      const firstFocusable = modalRef.current.querySelector<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      (firstFocusable || modalRef.current).focus();
    }
  }, [mounted]);

  useEffect(() => {
    if (mode !== null) return;

    try {
      localStorage.removeItem('tasksmanager_ai_draft_state_v1');
    } catch {}

    let active = true;

    fetchManualDraftState().then((res) => {
      if (!active) return;
      if (res && Array.isArray(res.drafts) && res.drafts.length > 0) {
        setManualDraftCount(res.drafts.length);
        setInitialManualDrafts(res.drafts);
      } else {
        setManualDraftCount(0);
        setInitialManualDrafts([]);
      }
    });

    fetchAiDraftState().then((res) => {
      if (!active) return;
      const serverDraft = res?.draft;
      if (serverDraft && (serverDraft.rawText?.trim() || (Array.isArray(serverDraft.drafts) && serverDraft.drafts.length > 0))) {
        const count =
          Array.isArray(serverDraft.drafts) && serverDraft.drafts.length > 0
            ? serverDraft.drafts.length
            : countRawTextTasks(serverDraft.rawText || '');
        setHasAiDraft(true);
        setDraftCount(count > 0 ? count : null);
      } else {
        setHasAiDraft(false);
        setDraftCount(null);
      }
    });

    return () => {
      active = false;
    };
  }, [mode]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div className="modal-overlay" data-closing={isClosing ? 'true' : 'false'}>
      <div 
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-task-modal-title"
        tabIndex={-1}
        className="modal-box new-task-modal-box animate-slide-up" 
        data-closing={isClosing ? 'true' : 'false'}
        style={{ 
          width: '100%',
          maxWidth: isConfirmationView ? 480 : mode ? 820 : 540, 
          margin: 'auto 0',
          marginInline: 0,
        }}
      >

        <div className="new-task-modal-header">
          {mode === null ? (
            <div>
              <h2 id="new-task-modal-title" className="new-task-modal-title">Create New Task</h2>
              <p className="new-task-modal-subtitle">
                How do you want to create this task?
              </p>
            </div>
          ) : (
            <div className="new-task-modal-header-inline">
              {!isConfirmationView && (
                <>
                  <button
                    type="button"
                    onClick={handleBackToSelection}
                    disabled={isProcessing}
                    className="new-task-back-btn"
                    title={isProcessing ? 'Please wait, request is processing…' : 'Back to selection'}
                    aria-label="Back to selection"
                  >
                    <ArrowLeft style={{ width: 14, height: 14 }} />
                    <span>Back</span>
                  </button>
                  <div className="new-task-modal-header-divider" />
                </>
              )}
              <h2 id="new-task-modal-title" className="new-task-modal-title">
                {mode === 'manual' && <><PenLine style={{ width: 16, height: 16 }} /> Manual Entry</>}
                {mode === 'ai' && <><Sparkles style={{ width: 16, height: 16, color: 'var(--accent)' }} /> AI Assistant</>}
              </h2>
            </div>
          )}

          <div className="new-task-modal-header-actions">
            {mode === 'manual' && (isManualRestoring || manualSyncStatus === 'saving' || manualSyncStatus === 'synced' || manualSyncStatus === 'local_only') && (
              <div 
                className={`new-task-sync-badge ${manualSyncStatus === 'saving' || isManualRestoring ? 'saving' : manualSyncStatus === 'synced' ? 'synced' : 'local'}`}
                title={manualSyncStatus === 'synced' ? 'Draft synced across devices' : undefined}
              >
                {isManualRestoring ? (
                  <>
                    <RefreshCw style={{ width: 12, height: 12, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                    <span className="sync-text-full">Checking cloud draft…</span>
                    <span className="sync-text-short">Checking…</span>
                  </>
                ) : manualSyncStatus === 'saving' ? (
                  <>
                    <RefreshCw style={{ width: 12, height: 12, flexShrink: 0, animation: 'spin 1s linear infinite' }} />
                    <span className="sync-text-full">Syncing to cloud…</span>
                    <span className="sync-text-short">Syncing…</span>
                  </>
                ) : manualSyncStatus === 'synced' ? (
                  <>
                    <CloudCheck style={{ width: 13, height: 13, flexShrink: 0 }} />
                    <span className="sync-text-full">Synced across devices</span>
                    <span className="sync-text-short">Synced</span>
                  </>
                ) : manualSyncStatus === 'local_only' ? (
                  <>
                    <CheckCircle2 style={{ width: 12, height: 12, flexShrink: 0 }} />
                    <span className="sync-text-full">Draft saved locally</span>
                    <span className="sync-text-short">Saved</span>
                  </>
                ) : null}
              </div>
            )}

            <button
              onClick={handleCloseModal}
              disabled={isProcessing}
              className="new-task-close-btn"
              title={isProcessing ? 'Please wait, request is processing…' : 'Close modal'}
              aria-label="Close modal"
            >
              <X style={{ width: 16, height: 16 }} />
            </button>
          </div>
        </div>

        <div 
          className="scroll-area"
          style={{ 
            flex: 1, 
            minHeight: 0, 
            display: 'flex', 
            flexDirection: 'column', 
            overflow: mode ? 'hidden' : 'auto', 
            width: '100%',
            maxWidth: '100%',
            boxSizing: 'border-box',
          }}
        >

          {mode === null && (
            <div className="new-task-selection-wrapper animate-fade-in">
              <div className="new-task-selection-grid">
                <button
                  type="button"
                  onClick={() => setMode('manual')}
                  className="new-task-card new-task-card-manual"
                >
                  <div className="new-task-card-icon-wrap manual">
                    <PenLine className="new-task-card-icon" />
                  </div>
                  <div className="new-task-card-content">
                    <div className="new-task-card-top">
                      <span className="new-task-card-title">Manual Form</span>
                      {manualDraftCount > 0 ? (
                        <span className="new-task-card-chip manual-saved">
                          <Sparkles className="new-task-chip-sparkle" />
                          {manualDraftCount} Draft{manualDraftCount !== 1 ? 's' : ''}
                        </span>
                      ) : (
                        <span className="new-task-card-chip manual">Standard</span>
                      )}
                    </div>
                    <p className="new-task-card-desc">
                      Fill in task details yourself with full field controls.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('ai')}
                  className="new-task-card new-task-card-ai"
                >
                  <div className="new-task-card-icon-wrap ai">
                    <Sparkles className="new-task-card-icon" />
                  </div>
                  <div className="new-task-card-content">
                    <div className="new-task-card-top">
                      <span className="new-task-card-title">AI Assistant</span>
                      {hasAiDraft ? (
                        <span className="new-task-card-chip ai-saved">
                          <Sparkles className="new-task-chip-sparkle" />
                          {draftCount ? `${draftCount} Draft${draftCount !== 1 ? 's' : ''}` : 'Draft Saved'}
                        </span>
                      ) : (
                        <span className="new-task-card-chip ai">Smart</span>
                      )}
                    </div>
                    <p className="new-task-card-desc">
                      Type notes in plain language. AI organizes the fields.
                    </p>
                  </div>
                </button>
              </div>
            </div>
          )}

          {mode === 'manual' && (
            <div className="animate-fade-in" style={{ height: '100%', minHeight: 0, flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
              <ManualTaskForm
                defaultFilters={defaultFilters}
                initialDrafts={initialManualDrafts}
                onSaved={onSaved}
                onCancel={handleBackToSelection}
                onSyncStatusChange={(status, restoring) => {
                  setManualSyncStatus(status);
                  setIsManualRestoring(restoring);
                }}
                onProcessingChange={setIsProcessing}
              />
            </div>
          )}

          {mode === 'ai' && (
            <div className="animate-fade-in" style={{ height: '100%', minHeight: 0, flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', width: '100%', maxWidth: '100%', boxSizing: 'border-box' }}>
              <AiInputForm
                onSaved={triggerClose}
                onCancel={onClose}
                onSwitchToManual={() => setMode('manual')}
                onProcessingChange={setIsProcessing}
                onConfirmationStateChange={handleConfirmationStateChange}
              />
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
