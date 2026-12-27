'use client';
import { useEffect, useState } from 'react';
import { FollowUp } from '@/types/followUp';
import { formatDate } from '@/lib/dates';
import MethodBadge from './MethodBadge';
import { Pencil, Trash2, Paperclip, Volume2, Video, User, MessageSquare, CornerDownRight, FileText, ArrowRightCircle } from 'lucide-react';

interface FollowUpEntryProps {
  followUp: FollowUp;
  isLast: boolean;
  displayNumber?: number;
  isEntryExpanded?: boolean;
  onActivateEntry?: () => void;
  onEdit: (followUp: FollowUp) => void;
  onDelete: (followUp: FollowUp) => void;
}

const LONG_TEXT_CHAR_LIMIT = 220;
const LONG_TEXT_LINE_LIMIT = 4;

function ExpandableText({
  text,
  isExpanded,
  onToggle,
  className = '',
  style,
}: {
  text: string;
  isExpanded: boolean;
  onToggle: () => void;
  className?: string;
  style?: React.CSSProperties;
}) {
  const isLong =
    text.length > LONG_TEXT_CHAR_LIMIT || text.split('\n').length > LONG_TEXT_LINE_LIMIT;

  return (
    <div>
      <p
        className={`fu-field-value ${!isExpanded && isLong ? 'fu-text-clamped' : ''} ${className}`.trim()}
        style={style}
      >
        {text}
      </p>
      {isLong && (
        <button
          type="button"
          className="fu-text-toggle-btn"
          onClick={onToggle}
          aria-expanded={isExpanded}
        >
          {isExpanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
}

function formatTime(dateStr: string): string {
  const d = new Date(dateStr);
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

export default function FollowUpEntry({
  followUp,
  isLast,
  displayNumber,
  isEntryExpanded = true,
  onActivateEntry,
  onEdit,
  onDelete,
}: FollowUpEntryProps) {
  const isDeleted = followUp.isDeleted;
  const numToDisplay = displayNumber ?? followUp.followUpNumber;
  const [expandedFields, setExpandedFields] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isEntryExpanded && Object.keys(expandedFields).length > 0) {
      setExpandedFields({});
    }
  }, [isEntryExpanded, expandedFields]);

  const toggleField = (field: 'communicated' | 'response' | 'notes' | 'nextAction') => {
    if (!isEntryExpanded) {
      onActivateEntry?.();
      setExpandedFields({ [field]: true });
      return;
    }
    onActivateEntry?.();
    setExpandedFields((prev) => ({ ...prev, [field]: !prev[field] }));
  };

  const isFieldOpen = (field: 'communicated' | 'response' | 'notes' | 'nextAction') =>
    isEntryExpanded && Boolean(expandedFields[field]);

  const commOpen = isFieldOpen('communicated');
  const respOpen = isFieldOpen('response');
  const balanceToRight = commOpen && !respOpen;
  const balanceToLeft = respOpen && !commOpen;

  const renderCommunicated = () => (
    <div className="fu-field">
      <span className="fu-field-label fu-label-comm">
        <MessageSquare style={{ width: 11, height: 11 }} />
        Communicated
      </span>
      <ExpandableText
        text={followUp.communicated}
        isExpanded={isFieldOpen('communicated')}
        onToggle={() => toggleField('communicated')}
        style={{ color: 'var(--text-primary)' }}
      />
    </div>
  );

  const renderResponse = () =>
    followUp.responseReceived ? (
      <div className="fu-field fu-response-box">
        <span className="fu-field-label fu-label-resp">
          <CornerDownRight style={{ width: 11, height: 11 }} />
          Response
        </span>
        <ExpandableText
          text={followUp.responseReceived}
          isExpanded={isFieldOpen('response')}
          onToggle={() => toggleField('response')}
          className="fu-response"
        />
      </div>
    ) : null;

  const renderNotes = () =>
    followUp.notes ? (
      <div className="fu-field">
        <span className="fu-field-label fu-label-notes">
          <FileText style={{ width: 11, height: 11 }} />
          Notes
        </span>
        <ExpandableText
          text={followUp.notes}
          isExpanded={isFieldOpen('notes')}
          onToggle={() => toggleField('notes')}
        />
      </div>
    ) : null;

  const renderNextAction = () =>
    followUp.nextAction ? (
      <div className="fu-field">
        <span className="fu-field-label fu-label-next">
          <ArrowRightCircle style={{ width: 11, height: 11 }} />
          Next Action
        </span>
        <ExpandableText
          text={followUp.nextAction}
          isExpanded={isFieldOpen('nextAction')}
          onToggle={() => toggleField('nextAction')}
          style={{ color: 'var(--text-primary)' }}
        />
      </div>
    ) : null;

  const renderAttachments = () =>
    followUp.attachments && followUp.attachments.length > 0 ? (
      <div className="fu-field fu-attachments-section">
        <span className="fu-field-label fu-label-att">
          <Paperclip style={{ width: 11, height: 11 }} />
          Attachments ({followUp.attachments.length})
        </span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
          {followUp.attachments.map((att: any, index: number) => {
            const filename = att?.filename || att?.originalName || 'File';
            const url = att?.url || (att?._id ? `/api/f/${att._id}/${encodeURIComponent(filename)}` : '#');
            const isImage = /\.(jpeg|jpg|gif|png|webp|svg)$/i.test(filename) || /\.(jpeg|jpg|gif|png|webp|svg)$/i.test(url);
            const isVideo = /\.(mp4|mov|webm|avi|mkv|3gp|m4v|wmv)$/i.test(filename) || /\.(mp4|mov|webm|avi|mkv|3gp|m4v|wmv)$/i.test(url);
            const isAudio = /\.(mp3|wav|ogg|m4a|aac|flac|wma)$/i.test(filename) || /\.(mp3|wav|ogg|m4a|aac|flac|wma)$/i.test(url);

            return (
              <a
                key={att?.public_id || att?._id || index.toString()}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                className="fu-attachment-link"
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  padding: '4px 10px', background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)', borderRadius: 'var(--radius-md)',
                  textDecoration: 'none', color: 'var(--text-secondary)',
                  transition: 'all 0.15s', fontSize: 12
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)'; e.currentTarget.style.color = 'var(--text-primary)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'var(--bg-elevated)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
              >
                {isImage && url !== '#' ? (
                  <div style={{ width: 18, height: 18, borderRadius: 3, overflow: 'hidden', flexShrink: 0 }}>
                    <img src={url} alt={filename} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </div>
                ) : isVideo ? (
                  <Video style={{ width: 14, height: 14, color: 'var(--accent)' }} />
                ) : isAudio ? (
                  <Volume2 style={{ width: 14, height: 14, color: 'var(--accent)' }} />
                ) : (
                  <Paperclip style={{ width: 14, height: 14 }} />
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {filename}
                </span>
              </a>
            );
          })}
        </div>
      </div>
    ) : null;

  return (
    <div className={`fu-entry ${isDeleted ? 'fu-entry-deleted' : ''}`}>
      <div className="fu-entry-connector">
        <div className={`fu-entry-dot ${isDeleted ? 'fu-dot-deleted' : ''}`} />
        {!isLast && <div className="fu-entry-line" />}
      </div>

      <div className="fu-entry-content">
        <div className="fu-entry-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="fu-entry-number">#{numToDisplay}</span>
            <span className="fu-entry-date">
              {formatDate(followUp.followUpDate)} · {formatTime(followUp.followUpDate)}
            </span>
            <MethodBadge method={followUp.method} methodOther={followUp.methodOther} />
          </div>

          {!isDeleted && (
            <div className="fu-entry-actions">
              <button
                type="button"
                title="Edit follow-up"
                aria-label={`Edit follow-up #${numToDisplay}`}
                onClick={() => onEdit(followUp)}
                className="fu-action-btn"
              >
                <Pencil style={{ width: 13, height: 13 }} />
              </button>
              <button
                type="button"
                title="Delete follow-up"
                aria-label={`Delete follow-up #${numToDisplay}`}
                onClick={() => onDelete(followUp)}
                className="fu-action-btn fu-action-btn-danger"
              >
                <Trash2 style={{ width: 13, height: 13 }} />
              </button>
            </div>
          )}
        </div>

        {isDeleted && (
          <div className="fu-deleted-banner">
            <span>Deleted</span>
            {followUp.deletedReason && (
              <span style={{ fontWeight: 400, color: 'inherit' }}> — {followUp.deletedReason}</span>
            )}
          </div>
        )}

        <div className="fu-entry-card">
          {(followUp.contactPerson || followUp.nextFollowUpDate) && (
            <div className="fu-entry-top-meta">
              {followUp.contactPerson && (
                <div className="fu-entry-meta-pill">
                  <span className="fu-field-label fu-label-to">
                    <User style={{ width: 11, height: 11 }} />
                    To
                  </span>
                  <span className="fu-entry-meta-val">{followUp.contactPerson}</span>
                </div>
              )}
              {followUp.nextFollowUpDate && (
                <div className="fu-next-date">
                  <span>Next follow-up:</span>
                  <strong style={{ color: 'var(--text-primary)' }}>{formatDate(followUp.nextFollowUpDate)}</strong>
                  {new Date(followUp.nextFollowUpDate) < new Date() && !isDeleted && (
                    <span className="fu-overdue-tag">Overdue</span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="fu-entry-grid">
            <div className="fu-entry-col">
              {renderCommunicated()}
              {!balanceToRight && renderNotes()}
              {balanceToLeft && renderNextAction()}
              {balanceToLeft && renderAttachments()}
            </div>

            {(followUp.responseReceived || followUp.nextAction || balanceToRight) && !balanceToLeft && (
              <div className="fu-entry-col">
                {renderResponse()}
                {renderNextAction()}
                {balanceToRight && renderNotes()}
                {balanceToRight && renderAttachments()}
              </div>
            )}

            {balanceToLeft && followUp.responseReceived && (
              <div className="fu-entry-col">
                {renderResponse()}
              </div>
            )}
          </div>

          {!balanceToRight && !balanceToLeft && renderAttachments()}
        </div>
      </div>
    </div>
  );
}
