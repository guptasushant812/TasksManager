'use client';
import { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { FollowUp, FollowUpFormData, FollowUpMethod, FOLLOW_UP_METHODS } from '@/types/followUp';
import { toIsoDate } from '@/lib/dates';
import { X, Paperclip, ChevronDown, ChevronUp, Save, Edit3, Volume2, Video, AlertTriangle } from 'lucide-react';
import AutoResizeTextarea from '@/components/ui/AutoResizeTextarea';

interface FollowUpFormProps {
  defaultContactPerson: string;
  editingFollowUp?: FollowUp | null;
  onSave: (data: FollowUpFormData, files: File[], removedAttachmentIds: string[]) => Promise<void>;
  onCancel: () => void;
}

const FIELD_LIMITS = {
  communicatedMin: 3,
  communicatedMax: 5000,
  responseMax: 5000,
  notesMax: 2000,
  nextActionMax: 2000,
} as const;

function nowDateTimeLocal(): string {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export default function FollowUpForm({ defaultContactPerson, editingFollowUp, onSave, onCancel }: FollowUpFormProps) {
  const isEditing = !!editingFollowUp;

  const [data, setData] = useState<FollowUpFormData>(() => ({
    followUpDate: editingFollowUp
      ? new Date(editingFollowUp.followUpDate).toISOString().slice(0, 16)
      : nowDateTimeLocal(),
    method: editingFollowUp?.method || 'Phone',
    methodOther: editingFollowUp?.methodOther || '',
    contactPerson: editingFollowUp?.contactPerson || defaultContactPerson || '',
    communicated: editingFollowUp?.communicated || '',
    responseReceived: editingFollowUp?.responseReceived || '',
    notes: editingFollowUp?.notes || '',
    nextAction: editingFollowUp?.nextAction || '',
    nextFollowUpDate: editingFollowUp?.nextFollowUpDate
      ? toIsoDate(editingFollowUp.nextFollowUpDate)
      : '',
  }));
  const initialDataRef = useRef<FollowUpFormData>(data);

  const [showMore, setShowMore] = useState(
    isEditing && (!!data.notes || !!data.nextAction || !!data.nextFollowUpDate)
  );
  const [existingAttachments, setExistingAttachments] = useState(editingFollowUp?.attachments || []);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);
  const [mounted, setMounted] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const isDirty = useMemo(() => {
    const init = initialDataRef.current;
    return (
      data.followUpDate !== init.followUpDate ||
      data.method !== init.method ||
      data.methodOther !== init.methodOther ||
      data.contactPerson !== init.contactPerson ||
      data.communicated !== init.communicated ||
      data.responseReceived !== init.responseReceived ||
      data.notes !== init.notes ||
      data.nextAction !== init.nextAction ||
      data.nextFollowUpDate !== init.nextFollowUpDate ||
      files.length > 0 ||
      removedAttachmentIds.length > 0
    );
  }, [data, files.length, removedAttachmentIds.length]);

  const savingRef = useRef(saving);
  savingRef.current = saving;
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;
  const showDiscardConfirmRef = useRef(showDiscardConfirm);
  showDiscardConfirmRef.current = showDiscardConfirm;
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

  const requestClose = () => {
    if (savingRef.current) return;
    if (isDirtyRef.current) {
      setShowDiscardConfirm(true);
      return;
    }
    onCancelRef.current();
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  // Lock body scroll and close on Escape with unsaved-changes guard
  useEffect(() => {
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (savingRef.current) return;
        if (showDiscardConfirmRef.current) {
          setShowDiscardConfirm(false);
        } else {
          requestClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = originalOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Resync state when editing target changes
  useEffect(() => {
    setExistingAttachments(editingFollowUp?.attachments || []);
    setRemovedAttachmentIds([]);
  }, [editingFollowUp]);

  function handleChange(field: keyof FollowUpFormData, value: string) {
    setData((d) => ({ ...d, [field]: value }));
    if (errors[field]) setErrors((e) => { const n = { ...e }; delete n[field]; return n; });
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files);
      if (existingAttachments.length + files.length + newFiles.length > 5) {
        setErrors((errs) => ({ ...errs, files: 'Maximum 5 files allowed' }));
        return;
      }
      setFiles((prev) => [...prev, ...newFiles]);
      if (errors.files) setErrors((errs) => { const n = { ...errs }; delete n.files; return n; });
    }
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  function removeExistingFile(index: number) {
    const attToRemove = existingAttachments[index];
    setRemovedAttachmentIds(prev => [...prev, attToRemove._id]);
    setExistingAttachments(prev => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit() {
    if (saving) return;
    const errs: Record<string, string> = {};
    const trimmedComm = data.communicated.trim();
    if (!data.followUpDate) errs.followUpDate = 'Date & time is required';
    if (data.method === 'Other' && !data.methodOther.trim()) errs.methodOther = 'Please specify the method';
    if (!trimmedComm) {
      errs.communicated = 'Communication notes are required';
    } else if (trimmedComm.length < FIELD_LIMITS.communicatedMin) {
      errs.communicated = `Please enter at least ${FIELD_LIMITS.communicatedMin} characters.`;
    } else if (data.communicated.length > FIELD_LIMITS.communicatedMax) {
      errs.communicated = `Maximum ${FIELD_LIMITS.communicatedMax.toLocaleString()} characters allowed.`;
    }
    if (data.responseReceived.length > FIELD_LIMITS.responseMax) {
      errs.responseReceived = `Maximum ${FIELD_LIMITS.responseMax.toLocaleString()} characters allowed.`;
    }
    if (data.notes.length > FIELD_LIMITS.notesMax) {
      errs.notes = `Maximum ${FIELD_LIMITS.notesMax.toLocaleString()} characters allowed.`;
    }
    if (data.nextAction.length > FIELD_LIMITS.nextActionMax) {
      errs.nextAction = `Maximum ${FIELD_LIMITS.nextActionMax.toLocaleString()} characters allowed.`;
    }
    setErrors(errs);
    if (Object.keys(errs).length > 0) {
      setTimeout(() => {
        const firstErr = bodyRef.current?.querySelector('.fu-error-text');
        if (firstErr) {
          firstErr.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 20);
      return;
    }

    setSaving(true);
    try {
      await onSave(data, files, removedAttachmentIds);
    } catch (err) {
      setErrors({ submit: err instanceof Error ? err.message : 'Failed to save' });
    } finally {
      setSaving(false);
    }
  }

  const renderDiscardConfirmModal = () => (
    <div
      className="app-dialog-overlay"
      style={{ zIndex: 1150 }}
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-discard-followup-title"
    >
      <div
        className="app-dialog-box animate-slide-up"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: 420 }}
      >
        <div className="app-dialog-accent-bar app-dialog-accent-danger" />

        <div className="app-dialog-header">
          <div className="app-dialog-header-left">
            <div className="app-dialog-icon-wrap app-dialog-icon-danger">
              <AlertTriangle style={{ width: 22, height: 22 }} />
            </div>
            <div>
              <div className="app-dialog-eyebrow app-dialog-eyebrow-danger">
                Warning
              </div>
              <h3 id="confirm-discard-followup-title" className="app-dialog-title">
                Discard unsaved changes?
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDiscardConfirm(false)}
            className="app-dialog-close-btn"
            aria-label="Close"
          >
            <X style={{ width: 18, height: 18 }} />
          </button>
        </div>

        <div className="app-dialog-body">
          <p className="app-dialog-desc" style={{ marginBottom: 0 }}>
            You have unsaved follow-up details. Closing now will discard everything you entered.
          </p>
        </div>

        <div className="app-dialog-footer">
          <button
            type="button"
            className="app-dialog-btn-cancel"
            onClick={() => setShowDiscardConfirm(false)}
          >
            Keep Editing
          </button>
          <button
            type="button"
            className="app-dialog-btn-action app-dialog-btn-danger"
            onClick={() => {
              setShowDiscardConfirm(false);
              onCancelRef.current();
            }}
          >
            Discard Changes
          </button>
        </div>
      </div>
    </div>
  );

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="modal-overlay fu-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fu-modal-title"
    >
      {showDiscardConfirm && renderDiscardConfirmModal()}

      <div className="modal-box fu-modal-box new-task-modal-box animate-slide-up">
        <div className="new-task-modal-header">
          <h2 id="fu-modal-title" className="new-task-modal-title">
            {isEditing ? `Edit Follow-Up #${editingFollowUp.followUpNumber}` : 'New Follow-Up'}
          </h2>
          <button
            type="button"
            onClick={requestClose}
            disabled={saving}
            className="new-task-close-btn"
            aria-label="Close modal"
            title="Close"
          >
            <X style={{ width: 16, height: 16 }} />
          </button>
        </div>

        <div ref={bodyRef} className="fu-modal-body scroll-area">
          <div className="fu-modal-grid">
            <div className="fu-field-group">
              <label className="label" htmlFor="fu-date">
                Date & Time <span style={{ color: 'var(--high)' }}>*</span>
              </label>
              <input
                id="fu-date"
                className="input fu-input"
                type="datetime-local"
                value={data.followUpDate}
                onChange={(e) => handleChange('followUpDate', e.target.value)}
                onClick={(e) => 'showPicker' in e.currentTarget && (e.currentTarget as any).showPicker()}
                style={{ borderColor: errors.followUpDate ? 'var(--high)' : undefined }}
              />
              {errors.followUpDate && <span role="alert" className="fu-error-text">{errors.followUpDate}</span>}
            </div>
            <div className="fu-field-group">
              <label className="label" htmlFor="fu-method">Method</label>
              <select
                id="fu-method"
                className="input fu-input"
                value={data.method}
                onChange={(e) => handleChange('method', e.target.value as FollowUpMethod)}
              >
                {FOLLOW_UP_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>
          </div>

          {data.method === 'Other' && (
            <div className="animate-fade-in fu-field-group">
              <label className="label" htmlFor="fu-method-other">
                Specify Method <span style={{ color: 'var(--high)' }}>*</span>
              </label>
              <input
                id="fu-method-other"
                className="input fu-input"
                type="text"
                placeholder="e.g., Slack, Letter, etc."
                value={data.methodOther}
                onChange={(e) => handleChange('methodOther', e.target.value)}
                style={{ borderColor: errors.methodOther ? 'var(--high)' : undefined }}
              />
              {errors.methodOther && <span role="alert" className="fu-error-text">{errors.methodOther}</span>}
            </div>
          )}

          <div className="fu-field-group">
            <label className="label" htmlFor="fu-contact">Person Contacted</label>
            <input
              id="fu-contact"
              className="input fu-input"
              type="text"
              placeholder="Who was contacted"
              value={data.contactPerson}
              onChange={(e) => handleChange('contactPerson', e.target.value)}
            />
          </div>

          <div className="fu-field-group">
            <div className="fu-label-row">
              <label className="label" htmlFor="fu-communicated" style={{ marginBottom: 0 }}>
                What I Communicated <span style={{ color: 'var(--high)' }}>*</span>
              </label>
              <span className={`fu-char-count ${data.communicated.length > FIELD_LIMITS.communicatedMax ? 'is-over' : ''}`}>
                {data.communicated.length.toLocaleString()} / {FIELD_LIMITS.communicatedMax.toLocaleString()}
              </span>
            </div>
            <AutoResizeTextarea
              id="fu-communicated"
              className="fu-textarea"
              placeholder="What did you say or write? (min 3 characters)"
              value={data.communicated}
              maxLength={FIELD_LIMITS.communicatedMax}
              onChange={(e) => handleChange('communicated', e.target.value)}
              minHeight={56}
              maxHeight={200}
              allowManualResize={true}
              style={{ borderColor: errors.communicated ? 'var(--high)' : undefined }}
            />
            {errors.communicated && <span role="alert" className="fu-error-text">{errors.communicated}</span>}
          </div>

          <div className="fu-field-group">
            <div className="fu-label-row">
              <label className="label" htmlFor="fu-response" style={{ marginBottom: 0 }}>Response Received</label>
              {data.responseReceived.length > 0 && (
                <span className={`fu-char-count ${data.responseReceived.length > FIELD_LIMITS.responseMax ? 'is-over' : ''}`}>
                  {data.responseReceived.length.toLocaleString()} / {FIELD_LIMITS.responseMax.toLocaleString()}
                </span>
              )}
            </div>
            <AutoResizeTextarea
              id="fu-response"
              className="fu-textarea"
              placeholder="What was the response?"
              value={data.responseReceived}
              maxLength={FIELD_LIMITS.responseMax}
              onChange={(e) => handleChange('responseReceived', e.target.value)}
              minHeight={50}
              maxHeight={180}
              allowManualResize={true}
            />
            {errors.responseReceived && <span role="alert" className="fu-error-text">{errors.responseReceived}</span>}
          </div>

          <div className="fu-field-group">
            <label className="label">Attachments (Max 5)</label>
            <div className="fu-attachments-list">
              {existingAttachments.map((att: any, i) => {
                const filename = att?.filename || att?.originalName || 'File';
                const url = att?.url || (att?._id ? `/api/f/${att._id}/${encodeURIComponent(filename)}` : '#');
                const isImage = /\.(jpeg|jpg|gif|png|webp|svg)$/i.test(filename) || /\.(jpeg|jpg|gif|png|webp|svg)$/i.test(url);
                const isVideo = /\.(mp4|mov|webm|avi|mkv|3gp|m4v|wmv)$/i.test(filename) || /\.(mp4|mov|webm|avi|mkv|3gp|m4v|wmv)$/i.test(url);
                const isAudio = /\.(mp3|wav|ogg|m4a|aac|flac|wma)$/i.test(filename) || /\.(mp3|wav|ogg|m4a|aac|flac|wma)$/i.test(url);

                return (
                  <div key={att?.public_id || att?._id || i} className="fu-attachment-pill">
                    <a href={url} target="_blank" rel="noopener noreferrer" className="fu-attachment-link">
                      {isImage && url !== '#' ? (
                        <div className="fu-attachment-thumb">
                          <img src={url} alt={filename} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        </div>
                      ) : isVideo ? (
                        <Video style={{ width: 14, height: 14, color: 'var(--accent)', flexShrink: 0 }} />
                      ) : isAudio ? (
                        <Volume2 style={{ width: 14, height: 14, color: 'var(--accent)', flexShrink: 0 }} />
                      ) : (
                        <Paperclip style={{ width: 14, height: 14, flexShrink: 0 }} />
                      )}
                      <span className="fu-attachment-filename">{filename}</span>
                    </a>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); removeExistingFile(i); }}
                      className="fu-attachment-remove-btn"
                      title="Remove"
                      aria-label={`Remove ${filename}`}
                    >
                      <X style={{ width: 14, height: 14 }} />
                    </button>
                  </div>
                );
              })}

              {files.map((file, i) => {
                const isImage = file.type.startsWith('image/');
                const isVideo = file.type.startsWith('video/') || /\.(mp4|mov|webm|avi|mkv|3gp|m4v|wmv)$/i.test(file.name);
                const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|wma)$/i.test(file.name);
                if (isImage && !(file as any).previewUrl) {
                  (file as any).previewUrl = URL.createObjectURL(file);
                }
                const previewUrl = (file as any).previewUrl;

                return (
                  <div key={i} className="fu-attachment-pill fu-attachment-pill-new">
                    {previewUrl ? (
                      <div className="fu-attachment-thumb">
                        <img src={previewUrl} alt={file.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      </div>
                    ) : isVideo ? (
                      <Video style={{ width: 14, height: 14, color: 'var(--accent)', flexShrink: 0 }} />
                    ) : isAudio ? (
                      <Volume2 style={{ width: 14, height: 14, color: 'var(--accent)', flexShrink: 0 }} />
                    ) : (
                      <Paperclip style={{ width: 14, height: 14, flexShrink: 0 }} />
                    )}
                    <span className="fu-attachment-filename">{file.name}</span>
                    <button
                      type="button"
                      onClick={(e) => { e.preventDefault(); removeFile(i); }}
                      className="fu-attachment-remove-btn"
                      title="Remove"
                      aria-label={`Remove ${file.name}`}
                    >
                      <X style={{ width: 14, height: 14 }} />
                    </button>
                  </div>
                );
              })}

              {(existingAttachments.length + files.length) < 5 && (
                <label className="fu-add-file-btn">
                  <Paperclip style={{ width: 14, height: 14, flexShrink: 0 }} />
                  <span>Add File</span>
                  <input
                    type="file"
                    multiple
                    accept="image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
                    style={{ display: 'none' }}
                    onChange={handleFileChange}
                  />
                </label>
              )}
            </div>
            {errors.files && <span role="alert" className="fu-error-text">{errors.files}</span>}
          </div>

          <button
            type="button"
            onClick={() => setShowMore(!showMore)}
            className="fu-show-more-btn"
          >
            {showMore ? <ChevronUp style={{ width: 14, height: 14 }} /> : <ChevronDown style={{ width: 14, height: 14 }} />}
            {showMore ? 'Show less' : 'Show more options'}
          </button>

          {showMore && (
            <div className="animate-slide-down fu-more-options">
              <div className="fu-field-group">
                <div className="fu-label-row">
                  <label className="label" htmlFor="fu-notes" style={{ marginBottom: 0 }}>Notes</label>
                  {data.notes.length > 0 && (
                    <span className={`fu-char-count ${data.notes.length > FIELD_LIMITS.notesMax ? 'is-over' : ''}`}>
                      {data.notes.length.toLocaleString()} / {FIELD_LIMITS.notesMax.toLocaleString()}
                    </span>
                  )}
                </div>
                <textarea
                  id="fu-notes"
                  className="input fu-input fu-notes-textarea"
                  placeholder="Any additional observations or context"
                  value={data.notes}
                  maxLength={FIELD_LIMITS.notesMax}
                  onChange={(e) => handleChange('notes', e.target.value)}
                  rows={2}
                />
                {errors.notes && <span role="alert" className="fu-error-text">{errors.notes}</span>}
              </div>

              <div className="fu-field-group">
                <div className="fu-label-row">
                  <label className="label" htmlFor="fu-next-action" style={{ marginBottom: 0 }}>Next Action</label>
                  {data.nextAction.length > 0 && (
                    <span className={`fu-char-count ${data.nextAction.length > FIELD_LIMITS.nextActionMax ? 'is-over' : ''}`}>
                      {data.nextAction.length.toLocaleString()} / {FIELD_LIMITS.nextActionMax.toLocaleString()}
                    </span>
                  )}
                </div>
                <AutoResizeTextarea
                  id="fu-next-action"
                  className="fu-textarea"
                  placeholder="What should happen next?"
                  value={data.nextAction}
                  maxLength={FIELD_LIMITS.nextActionMax}
                  onChange={(e) => handleChange('nextAction', e.target.value)}
                  minHeight={48}
                  maxHeight={160}
                  allowManualResize={true}
                />
                {errors.nextAction && <span role="alert" className="fu-error-text">{errors.nextAction}</span>}
              </div>

              <div className="fu-field-group">
                <label className="label" htmlFor="fu-next-date">Next Follow-Up Date</label>
                <input
                  id="fu-next-date"
                  className="input fu-input"
                  type="date"
                  value={data.nextFollowUpDate}
                  onChange={(e) => handleChange('nextFollowUpDate', e.target.value)}
                  onClick={(e) => 'showPicker' in e.currentTarget && (e.currentTarget as any).showPicker()}
                />
              </div>
            </div>
          )}

          {errors.submit && (
            <div role="alert" className="fu-submit-error">
              {errors.submit}
            </div>
          )}
        </div>

        <div className="fu-modal-footer">
          <button type="button" className="btn btn-ghost fu-modal-btn" onClick={requestClose} disabled={saving}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary fu-modal-btn fu-modal-btn-primary" onClick={handleSubmit} disabled={saving}>
            {saving ? (
              <><div className="animate-spin" style={{ width: 14, height: 14, border: '2px solid rgba(255,255,255,0.3)', borderTopColor: '#fff', borderRadius: '50%' }} /> Saving…</>
            ) : isEditing ? (
              <><Edit3 style={{ width: 14, height: 14 }} /> Update</>
            ) : (
              <><Save style={{ width: 14, height: 14 }} /> Save</>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

