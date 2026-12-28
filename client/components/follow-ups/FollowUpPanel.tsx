'use client';
import { useState, useEffect, useCallback } from 'react';
import { Task } from '@/types/task';
import { FollowUp, FollowUpFormData } from '@/types/followUp';
import { useFollowUps } from '@/hooks/useFollowUps';
import { formatDate } from '@/lib/dates';
import FollowUpTimeline from './FollowUpTimeline';
import FollowUpForm from './FollowUpForm';
import EscalationBanner from './EscalationBanner';
import { showSuccessToast } from '@/lib/toast';
import ExportMenu from '../tasks/ExportMenu';
import { ArrowLeft, Plus, Trash2, X, ChevronDown, ChevronUp, User, Calendar, AlertCircle, FileText } from 'lucide-react';
import AutoResizeTextarea from '@/components/ui/AutoResizeTextarea';
import { useAnimatedClose } from '@/hooks/useAnimatedPresence';

interface FollowUpPanelProps {
  task: Task;
  onClose: () => void;
  onTaskUpdated?: () => void;
  initialAddMode?: boolean;
}

function renderFormattedDescription(desc: string) {
  if (!desc) return null;
  const lines = desc.split('\n');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, lineHeight: 1.6 }}>
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} style={{ height: 4 }} />;
        }
        const isBullet = /^[-*•]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed);
        if (isBullet) {
          const content = trimmed.replace(/^[-*•]\s+/, '').replace(/^\d+\.\s+/, '');
          return (
            <div key={idx} style={{ display: 'flex', alignItems: 'flex-start', gap: 8, paddingLeft: 4 }}>
              <span
                style={{
                  width: 5,
                  height: 5,
                  borderRadius: '50%',
                  background: 'var(--accent)',
                  marginTop: 8,
                  flexShrink: 0,
                  opacity: 0.85,
                }}
              />
              <span style={{ color: 'var(--text-secondary)', flex: 1, wordBreak: 'break-word' }}>{content}</span>
            </div>
          );
        }
        return (
          <p key={idx} style={{ margin: 0, color: 'var(--text-primary)', fontWeight: idx === 0 && lines.length > 1 ? 600 : 400, wordBreak: 'break-word' }}>
            {trimmed}
          </p>
        );
      })}
    </div>
  );
}

export default function FollowUpPanel({ task, onClose, onTaskUpdated, initialAddMode = false }: FollowUpPanelProps) {
  const {
    followUps,
    loading,
    error,
    fetchFollowUps,
    createFollowUp,
    updateFollowUp,
    deleteFollowUp,
    uploadAttachments,
    deleteAttachment,
  } = useFollowUps(task._id);

  const [showForm, setShowForm] = useState(initialAddMode);
  const [editingFollowUp, setEditingFollowUp] = useState<FollowUp | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FollowUp | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showFullDesc, setShowFullDesc] = useState(false);
  const { isClosing, triggerClose } = useAnimatedClose(onClose, 200);

  useEffect(() => {
    fetchFollowUps();
  }, [fetchFollowUps]);

  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (deleteTarget) {
          if (!deleting) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
          return;
        }
        if (showForm) {
          return;
        }
        triggerClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [triggerClose, deleteTarget, deleting, showForm]);

  const activeCount = followUps.filter((fu) => !fu.isDeleted).length;

  // Find the latest active follow-up's nextFollowUpDate
  const latestActive = followUps.find((fu) => !fu.isDeleted);
  const nextFollowUpDate = latestActive?.nextFollowUpDate;
  const isOverdue = nextFollowUpDate && new Date(nextFollowUpDate) < new Date() && task.workStatus !== 'Completed';

  const handleSave = useCallback(
    async (data: FollowUpFormData, files: File[], removedAttachmentIds: string[] = []) => {
      let savedFollowUp: FollowUp;
      if (editingFollowUp) {
        savedFollowUp = await updateFollowUp(editingFollowUp._id, data);
      } else {
        savedFollowUp = await createFollowUp(data, files && files.length > 0);
      }

      if (files && files.length > 0) {
        await uploadAttachments(savedFollowUp._id, files);
      }

      if (removedAttachmentIds && removedAttachmentIds.length > 0) {
        for (const attId of removedAttachmentIds) {
          await deleteAttachment(savedFollowUp._id, attId);
        }
      }

      const wasEditing = Boolean(editingFollowUp);
      setShowForm(false);
      setEditingFollowUp(null);
      await fetchFollowUps();
      onTaskUpdated?.();
      showSuccessToast(wasEditing ? 'Follow-up note updated' : 'Follow-up note saved');
    },
    [editingFollowUp, createFollowUp, updateFollowUp, uploadAttachments, deleteAttachment, fetchFollowUps, onTaskUpdated]
  );

  function handleEdit(fu: FollowUp) {
    setEditingFollowUp(fu);
    setShowForm(true);
  }

  function handleDeletePrompt(fu: FollowUp) {
    setDeleteTarget(fu);
    setDeleteReason('');
    setDeleteError(null);
  }

  async function handleDeleteConfirm() {
    if (!deleteTarget || deleting) return;
    const trimmedReason = deleteReason.trim();
    if (!trimmedReason) {
      setDeleteError('Deletion reason is required.');
      return;
    }
    if (trimmedReason.length < 3) {
      setDeleteError('Please provide at least 3 characters.');
      return;
    }

    setDeleteError(null);
    setDeleting(true);
    try {
      await deleteFollowUp(deleteTarget._id, trimmedReason);
      setDeleteTarget(null);
      setDeleteReason('');
      setDeleteError(null);
      await fetchFollowUps();
      onTaskUpdated?.();
      showSuccessToast('Follow-up note removed');
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Failed to delete follow-up. Please try again.');
    } finally {
      setDeleting(false);
    }
  }

  const handleRefresh = useCallback(
    (includeDeleted?: boolean) => {
      fetchFollowUps(includeDeleted);
    },
    [fetchFollowUps]
  );

  const statusBadgeClass =
    task.workStatus === 'Completed'
      ? 'badge-completed'
      : task.workStatus === 'InProgress'
      ? 'badge-inprogress'
      : 'badge-pending';

  return (
    <>
      <div className="fu-panel-backdrop" data-closing={isClosing ? 'true' : 'false'} />

      <div
        className="fu-panel fu-panel-redesign"
        data-closing={isClosing ? 'true' : 'false'}
        role="dialog"
        aria-modal="true"
        aria-label={`Follow-Up History for ${task.taskId}`}
      >
        <div className="fu-panel-body">
          <aside className="fu-panel-sidebar scroll-area">
            <div className="fu-sidebar-nav-row">
              <button
                type="button"
                onClick={triggerClose}
                className="fu-panel-back-btn"
                title="Back to workspace"
                aria-label="Back to workspace"
              >
                <ArrowLeft style={{ width: 14, height: 14 }} />
                <span className="fu-panel-back-text">Back</span>
              </button>

              <ExportMenu filters={{}} selectedIds={[task._id]} isPanel={true} />
            </div>

            <div className="fu-panel-task-info">
              <div className="fu-task-meta-top">
                <span className="fu-task-id-badge">
                  {task.taskId}
                </span>
                <span className={`badge ${statusBadgeClass}`}>
                  {task.workStatus}
                </span>
                <span className="fu-task-priority">
                  <span className="unselectable" style={{ cursor: 'default' }}>Priority:</span> <strong>{task.priority}</strong>
                </span>
              </div>

              <h3 className="fu-task-title">
                {task.title}
              </h3>

              <div className="fu-task-meta-row">
                {task.contactPerson && (
                  <span className="fu-meta-item">
                    <User style={{ width: 12, height: 12, opacity: 0.7 }} />
                    <span className="unselectable" style={{ cursor: 'default' }}>Contact:</span>
                    <strong>{task.contactPerson}</strong>
                  </span>
                )}
                {task.givenBy && (
                  <span className="fu-meta-item">
                    <span className="unselectable" style={{ cursor: 'default' }}>Given by:</span>
                    <strong>{task.givenBy}</strong>
                  </span>
                )}
                <span className="fu-meta-item">
                  <Calendar style={{ width: 12, height: 12, opacity: 0.7 }} />
                  <span className="unselectable" style={{ cursor: 'default' }}>Created:</span>
                  <strong>{formatDate(task.date)}</strong>
                </span>
              </div>

              {task.description && (
                <div className="fu-desc-section">
                  <button
                    type="button"
                    className={`fu-desc-toggle ${showFullDesc ? 'is-open' : ''}`}
                    onClick={() => setShowFullDesc(!showFullDesc)}
                    aria-expanded={showFullDesc}
                    aria-controls="fu-task-desc"
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <FileText style={{ width: 12, height: 12 }} />
                      <span style={{ fontWeight: 600 }}>Description</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 11, opacity: 0.8 }}>{showFullDesc ? 'Hide' : 'View'}</span>
                      <ChevronDown
                        style={{
                          width: 12,
                          height: 12,
                          transform: showFullDesc ? 'rotate(180deg)' : 'rotate(0deg)',
                          transition: 'transform 0.2s ease',
                        }}
                      />
                    </div>
                  </button>

                  {showFullDesc && (
                    <div id="fu-task-desc" className="fu-desc-content animate-slide-down">
                      {renderFormattedDescription(task.description)}
                    </div>
                  )}
                </div>
              )}
            </div>

            {isOverdue && (
              <div className="fu-overdue-banner animate-slide-down">
                <AlertCircle style={{ width: 14, height: 14, flexShrink: 0, marginTop: 1 }} />
                <span>Overdue — Action was scheduled for {formatDate(nextFollowUpDate!)}</span>
              </div>
            )}

            <div className="fu-escalation-wrap">
              <EscalationBanner
                key={task._id}
                taskId={task._id}
                activeFollowUpCount={activeCount}
                taskStatus={task.workStatus}
                followUpsLoading={loading}
              />
            </div>

            <button
              type="button"
              className="btn btn-primary fu-sidebar-add-btn"
              onClick={() => {
                setEditingFollowUp(null);
                setShowForm(true);
              }}
              title="Add follow-up entry"
            >
              <Plus style={{ width: 14, height: 14, strokeWidth: 2.5 }} />
              <span>Add Follow-Up</span>
            </button>
          </aside>

          <div className="fu-panel-main scroll-area">
            {error && (
              <div
                role="alert"
                className="fu-panel-error"
              >
                {error}
              </div>
            )}

            {showForm && (
              <FollowUpForm
                key={editingFollowUp ? editingFollowUp._id : 'new'}
                defaultContactPerson={task.contactPerson || ''}
                editingFollowUp={editingFollowUp}
                onSave={handleSave}
                onCancel={() => {
                  setShowForm(false);
                  setEditingFollowUp(null);
                }}
              />
            )}

            <FollowUpTimeline
              followUps={followUps}
              loading={loading}
              onEdit={handleEdit}
              onDelete={handleDeletePrompt}
              onRefresh={handleRefresh}
            />
          </div>
        </div>
      </div>

      {deleteTarget && (
        <div
          className="app-dialog-overlay"
          style={{ zIndex: 200 }}
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-followup-title"
        >
          <div
            className="app-dialog-box"
            onClick={(e) => e.stopPropagation()}
            style={{ maxWidth: 440 }}
          >
            <div className="app-dialog-accent-bar app-dialog-accent-danger" />

            <div className="app-dialog-header">
              <div className="app-dialog-header-left">
                <div className="app-dialog-icon-wrap app-dialog-icon-danger">
                  <Trash2 style={{ width: 20, height: 20 }} />
                </div>
                <div>
                  <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                    CONFIRM DELETION
                  </div>
                  <h3 id="delete-followup-title" className="app-dialog-title">
                    Delete Follow-Up #{deleteTarget.followUpNumber}
                  </h3>
                </div>
              </div>
              <button
                type="button"
                className="app-dialog-close-btn"
                onClick={() => {
                  if (!deleting) {
                    setDeleteTarget(null);
                    setDeleteError(null);
                  }
                }}
                aria-label="Close dialog"
                disabled={deleting}
              >
                <X style={{ width: 18, height: 18 }} />
              </button>
            </div>

            <div className="app-dialog-body">
              <p className="app-dialog-desc">
                This will remove the follow-up log from the active count and exports.
              </p>

              <div className="app-dialog-card" style={{ gap: 8, margin: 0 }}>
                <label
                  className="label"
                  htmlFor="delete-reason"
                  style={{ display: 'flex', alignItems: 'center', gap: 4, marginBottom: 0, fontSize: 11.5, fontWeight: 600 }}
                >
                  Deletion Reason <span style={{ color: 'var(--high)' }}>*</span>
                </label>
                <AutoResizeTextarea
                  id="delete-reason"
                  className="textarea app-dialog-textarea-danger"
                  placeholder="e.g. Duplicate communication entry, logged under wrong task..."
                  value={deleteReason}
                  onChange={(e) => {
                    setDeleteReason(e.target.value);
                    if (deleteError) setDeleteError(null);
                  }}
                  minHeight={68}
                  maxHeight={160}
                  allowManualResize={true}
                  style={{ borderColor: deleteError ? 'var(--high)' : undefined }}
                  disabled={deleting}
                  autoFocus
                />
                {deleteError && (
                  <span role="alert" style={{ fontSize: 11.5, color: 'var(--high)', display: 'block', fontWeight: 500 }}>
                    {deleteError}
                  </span>
                )}
              </div>
            </div>

            <div className="app-dialog-footer">
              <button
                type="button"
                className="app-dialog-btn-cancel"
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }}
                disabled={deleting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="app-dialog-btn-action app-dialog-btn-danger"
                onClick={handleDeleteConfirm}
                disabled={deleting}
              >
                <Trash2 style={{ width: 14, height: 14 }} />
                {deleting ? 'Deleting…' : 'Delete Log'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
