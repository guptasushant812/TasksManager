import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';
import { generatePublicShareToken } from '../utils/security';

export type RecipientEmailStatus = 'pending' | 'sent' | 'failed' | 'not_configured';

export interface ISharedRecipient extends Document {
  resourceKey: string;
  ownerId: string;
  name: string;
  email: string;
  portalToken: string;
  pinHash: string;
  pinSalt: string;
  pinVersion: number;
  pinLength: number;
  pinCreatedAt: Date;
  pinCreatedAtIST?: string | null;
  sessionGeneration: number;
  status: 'active' | 'revoked' | 'expired';
  accessType: 'lifetime' | 'duration' | 'custom_date';
  durationUnit: 'days' | 'weeks' | 'months' | 'years' | 'custom';
  durationValue: number | null;
  startsAt: Date;
  startsAtIST?: string | null;
  expiresAt: Date | null;
  expiresAtIST?: string | null;
  failedAttempts: number;
  lockedUntil: Date | null;
  lockedUntilIST?: string | null;
  lastFailedAt: Date | null;
  lastFailedAtIST?: string | null;
  firstAccessedAt: Date | null;
  firstAccessedAtIST?: string | null;
  lastAccessedAt: Date | null;
  lastAccessedAtIST?: string | null;
  totalAuthentications: number;
  totalDashboardVisits: number;
  revokedAt: Date | null;
  revokedAtIST?: string | null;
  revokedReason: string | null;
  lastEmailStatus: RecipientEmailStatus;
  lastEmailSentAt: Date | null;
  lastEmailSentAtIST?: string | null;
  lastEmailError: string | null;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedAtIST?: string | null;
  isHiddenFromView: boolean;
  hiddenAt: Date | null;
  hiddenAtIST?: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string | null;
  updatedAtIST?: string | null;
}

const SharedRecipientSchema = new Schema<ISharedRecipient>(
  {
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    ownerId: { type: String, required: true, default: 'workspace-owner' },
    name: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    portalToken: { type: String, default: () => generatePublicShareToken() },
    pinHash: { type: String, required: true, select: false },
    pinSalt: { type: String, required: true, select: false },
    pinVersion: { type: Number, default: 1, min: 1 },
    pinLength: { type: Number, default: 4, min: 4, max: 8 },
    pinCreatedAt: { type: Date, default: Date.now },
    sessionGeneration: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['active', 'revoked', 'expired'], default: 'active' },
    accessType: { type: String, enum: ['lifetime', 'duration', 'custom_date'], default: 'duration' },
    durationUnit: { type: String, enum: ['days', 'weeks', 'months', 'years', 'custom'], default: 'days' },
    durationValue: { type: Number, default: 7 },
    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
    failedAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },
    lastFailedAt: { type: Date, default: null },
    firstAccessedAt: { type: Date, default: null },
    lastAccessedAt: { type: Date, default: null },
    totalAuthentications: { type: Number, default: 0 },
    totalDashboardVisits: { type: Number, default: 0 },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    lastEmailStatus: {
      type: String,
      enum: ['pending', 'sent', 'failed', 'not_configured'],
      default: 'pending',
    },
    lastEmailSentAt: { type: Date, default: null },
    lastEmailError: { type: String, default: null },
    isDeleted: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null },
    isHiddenFromView: { type: Boolean, default: false },
    hiddenAt: { type: Date, default: null },
  },
  { timestamps: true }
);

SharedRecipientSchema.index(
  { resourceKey: 1, email: 1 },
  { unique: true, partialFilterExpression: { isDeleted: false } }
);
SharedRecipientSchema.index({ resourceKey: 1, isDeleted: 1, status: 1, expiresAt: 1 });
SharedRecipientSchema.index({ resourceKey: 1, isDeleted: 1, createdAt: -1 });
SharedRecipientSchema.index({ portalToken: 1 }, { unique: true, sparse: true });

applyISTTimestamps(SharedRecipientSchema, [
  'startsAt',
  'expiresAt',
  'pinCreatedAt',
  'lockedUntil',
  'lastFailedAt',
  'firstAccessedAt',
  'lastAccessedAt',
  'revokedAt',
  'lastEmailSentAt',
  'deletedAt',
  'hiddenAt',
]);

const SharedRecipient: Model<ISharedRecipient> =
  mongoose.models.SharedRecipient || mongoose.model<ISharedRecipient>('SharedRecipient', SharedRecipientSchema);

export default SharedRecipient;
