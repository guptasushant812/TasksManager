import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type SecurityRiskLevel = 'low' | 'medium' | 'high' | 'critical';
export type SecurityIncidentStatus = 'open' | 'dismissed' | 'resolved';

export interface ISecurityIncident extends Document {
  resourceKey: string;
  incidentKey: string;
  riskLevel: SecurityRiskLevel;
  category:
    | 'failed_pin_attempts'
    | 'rate_limit_exceeded'
    | 'post_revocation_access'
    | 'blocked_access_attempt'
    | 'invalid_token_abuse'
    | 'owner_login_brute_force';
  title: string;
  summary: string;
  evidence: string;
  affectedScope: 'owner_login' | 'public_link' | 'temporary_link' | 'private_recipient';
  affectedLinkId: string | null;
  affectedLinkLabel: string | null;
  actorIdentity: string | null;
  actorIdentityType: 'visitor_hash' | 'recipient_email' | 'ip' | null;
  attemptCount: number;
  autoProtectionApplied: boolean;
  autoProtectionReason: string | null;
  protectionExpiresAt: Date | null;
  protectionExpiresAtIST?: string | null;
  status: SecurityIncidentStatus;
  emailNotifiedAt: Date | null;
  emailNotifiedAtIST?: string | null;
  firstSeenAt: Date;
  firstSeenAtIST?: string | null;
  lastSeenAt: Date;
  lastSeenAtIST?: string | null;
  retentionExpiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const SecurityIncidentSchema = new Schema<ISecurityIncident>(
  {
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    incidentKey: { type: String, required: true, index: true },
    riskLevel: {
      type: String,
      enum: ['low', 'medium', 'high', 'critical'],
      required: true,
      index: true,
    },
    category: {
      type: String,
      enum: [
        'failed_pin_attempts',
        'rate_limit_exceeded',
        'post_revocation_access',
        'blocked_access_attempt',
        'invalid_token_abuse',
        'owner_login_brute_force',
      ],
      required: true,
    },
    title: { type: String, required: true },
    summary: { type: String, required: true },
    evidence: { type: String, default: '' },
    affectedScope: {
      type: String,
      enum: ['owner_login', 'public_link', 'temporary_link', 'private_recipient'],
      required: true,
    },
    affectedLinkId: { type: String, default: null },
    affectedLinkLabel: { type: String, default: null },
    actorIdentity: { type: String, default: null },
    actorIdentityType: {
      type: String,
      enum: ['visitor_hash', 'recipient_email', 'ip', null],
      default: null,
    },
    attemptCount: { type: Number, default: 1 },
    autoProtectionApplied: { type: Boolean, default: false },
    autoProtectionReason: { type: String, default: null },
    protectionExpiresAt: { type: Date, default: null },
    status: {
      type: String,
      enum: ['open', 'dismissed', 'resolved'],
      default: 'open',
      index: true,
    },
    emailNotifiedAt: { type: Date, default: null },
    firstSeenAt: { type: Date, default: Date.now },
    lastSeenAt: { type: Date, default: Date.now },
    retentionExpiresAt: {
      type: Date,
      default: () => new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
  },
  { timestamps: true }
);

SecurityIncidentSchema.index({ incidentKey: 1, status: 1 });
SecurityIncidentSchema.index({ status: 1, riskLevel: 1, lastSeenAt: -1 });
applyISTTimestamps(SecurityIncidentSchema, [
  'protectionExpiresAt',
  'emailNotifiedAt',
  'firstSeenAt',
  'lastSeenAt',
]);

const SecurityIncident: Model<ISecurityIncident> =
  mongoose.models.SecurityIncident ||
  mongoose.model<ISecurityIncident>('SecurityIncident', SecurityIncidentSchema);

export default SecurityIncident;
