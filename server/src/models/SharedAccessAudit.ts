import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type SharedAuditEventType =
  | 'public_link_enabled'
  | 'public_link_disabled'
  | 'public_link_updated'
  | 'public_link_token_generated'
  | 'public_link_token_regenerated'
  | 'public_link_revoked'
  | 'public_link_expired'
  | 'public_link_visited'
  | 'public_link_rejected'
  | 'temporary_link_created'
  | 'temporary_link_regenerated'
  | 'temporary_link_restored'
  | 'temporary_link_updated'
  | 'temporary_link_revoked'
  | 'temporary_link_expired'
  | 'temporary_link_visited'
  | 'temporary_link_hidden'
  | 'recipient_added'
  | 'recipient_hidden'
  | 'pin_generated'
  | 'pin_regenerated'
  | 'pin_verified'
  | 'pin_failed'
  | 'pin_locked'
  | 'access_extended'
  | 'access_modified'
  | 'recipient_revoked'
  | 'recipient_restored'
  | 'recipient_expired'
  | 'recipient_deleted'
  | 'email_sent'
  | 'email_failed'
  | 'dashboard_visit'
  | 'session_created'
  | 'session_replaced'
  | 'session_expired'
  | 'session_revoked'
  | 'manual_logout'
  | 'history_cleared'
  | 'suspicious_attempt'
  | 'attachment_accessed'
  | 'attachment_access_denied'
  | 'access_blocked'
  | 'access_unblocked'
  | 'security_protection_applied'
  | 'security_alert_dismissed'
  | 'security_settings_updated'
  | 'owner_session_revoked'
  | 'owner_other_sessions_revoked';

export type SharedAuditActorType = 'owner' | 'recipient' | 'public_visitor' | 'system';
export type SharedAuditOutcome = 'success' | 'failure' | 'blocked';

export interface ISharedAccessAudit extends Document {
  resourceKey: string;
  eventType: SharedAuditEventType;
  actorType: SharedAuditActorType;
  accessMethod: 'public_link' | 'private_recipient' | null;
  outcome: SharedAuditOutcome;
  recipientId?: mongoose.Types.ObjectId | null;
  temporaryLinkId?: mongoose.Types.ObjectId | null;
  recipientEmail?: string | null;
  recipientName?: string | null;
  sessionId?: mongoose.Types.ObjectId | null;
  ipAddress: string;
  browser: string;
  os: string;
  device: string;
  userAgent: string;
  details?: string | null;
  reason?: string | null;
  previousState?: Record<string, unknown> | null;
  newState?: Record<string, unknown> | null;
  idempotencyKey?: string;
  metadata?: Record<string, unknown> | null;
  timestamp: Date;
  timestampIST?: string | null;
  retentionExpiresAt?: Date | null;
  isHidden: boolean;
  hiddenAt: Date | null;
  hiddenAtIST?: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string | null;
  updatedAtIST?: string | null;
}

const AUDIT_EVENT_VALUES: SharedAuditEventType[] = [
  'public_link_enabled',
  'public_link_disabled',
  'public_link_updated',
  'public_link_token_generated',
  'public_link_token_regenerated',
  'public_link_revoked',
  'public_link_expired',
  'public_link_visited',
  'public_link_rejected',
  'temporary_link_created',
  'temporary_link_regenerated',
  'temporary_link_restored',
  'temporary_link_updated',
  'temporary_link_revoked',
  'temporary_link_expired',
  'temporary_link_visited',
  'temporary_link_hidden',
  'recipient_added',
  'recipient_hidden',
  'pin_generated',
  'pin_regenerated',
  'pin_verified',
  'pin_failed',
  'pin_locked',
  'access_extended',
  'access_modified',
  'recipient_revoked',
  'recipient_restored',
  'recipient_expired',
  'recipient_deleted',
  'email_sent',
  'email_failed',
  'dashboard_visit',
  'session_created',
  'session_replaced',
  'session_expired',
  'session_revoked',
  'manual_logout',
  'history_cleared',
  'suspicious_attempt',
  'attachment_accessed',
  'attachment_access_denied',
  'access_blocked',
  'access_unblocked',
  'security_protection_applied',
  'security_alert_dismissed',
  'security_settings_updated',
  'owner_session_revoked',
  'owner_other_sessions_revoked',
];

const SharedAccessAuditSchema = new Schema<ISharedAccessAudit>(
  {
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    eventType: {
      type: String,
      enum: AUDIT_EVENT_VALUES,
      required: true,
    },
    actorType: {
      type: String,
      enum: ['owner', 'recipient', 'public_visitor', 'system'],
      required: true,
      default: 'system',
    },
    accessMethod: {
      type: String,
      enum: ['public_link', 'private_recipient', null],
      default: null,
    },
    outcome: {
      type: String,
      enum: ['success', 'failure', 'blocked'],
      required: true,
      default: 'success',
    },
    recipientId: { type: Schema.Types.ObjectId, ref: 'SharedRecipient', default: null },
    temporaryLinkId: { type: Schema.Types.ObjectId, ref: 'TemporaryShareLink', default: null },
    recipientEmail: { type: String, default: null },
    recipientName: { type: String, default: null },
    sessionId: { type: Schema.Types.ObjectId, ref: 'SharedSession', default: null },
    ipAddress: { type: String, default: '127.0.0.1' },
    browser: { type: String, default: 'Unknown Browser' },
    os: { type: String, default: 'Unknown OS' },
    device: { type: String, default: 'Desktop' },
    userAgent: { type: String, default: '' },
    details: { type: String, default: null },
    reason: { type: String, default: null },
    previousState: { type: Schema.Types.Mixed, default: null },
    newState: { type: Schema.Types.Mixed, default: null },
    idempotencyKey: { type: String, default: undefined },
    metadata: { type: Schema.Types.Mixed, default: null },
    timestamp: { type: Date, default: Date.now },
    retentionExpiresAt: { type: Date, default: null },
    isHidden: { type: Boolean, default: false },
    hiddenAt: { type: Date, default: null },
  },
  { timestamps: true }
);

SharedAccessAuditSchema.index({ resourceKey: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ resourceKey: 1, isHidden: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ eventType: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ recipientId: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ resourceKey: 1, recipientId: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ resourceKey: 1, sessionId: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ resourceKey: 1, outcome: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ temporaryLinkId: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ outcome: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ accessMethod: 1, timestamp: -1 });
SharedAccessAuditSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });

SharedAccessAuditSchema.pre(['updateOne', 'updateMany', 'findOneAndUpdate'], function (next) {
  const update = this.getUpdate() as Record<string, unknown> | undefined;
  const setFields = (update?.$set as Record<string, unknown> | undefined) ?? update ?? {};
  const allowedKeys = new Set(['isHidden', 'hiddenAt', 'updatedAt']);
  const keys = Object.keys(setFields).filter((k) => !k.startsWith('$'));
  const onlyVisibilityUpdate =
    keys.length > 0 && keys.every((k) => allowedKeys.has(k));

  if (onlyVisibilityUpdate) {
    return next();
  }
  next(new Error('SharedAccessAudit records are append-only and immutable.'));
});

applyISTTimestamps(SharedAccessAuditSchema, ['timestamp', 'hiddenAt']);

const SharedAccessAudit: Model<ISharedAccessAudit> =
  mongoose.models.SharedAccessAudit || mongoose.model<ISharedAccessAudit>('SharedAccessAudit', SharedAccessAuditSchema);

export default SharedAccessAudit;
