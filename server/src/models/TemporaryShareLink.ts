import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type TemporaryLinkStatus = 'active' | 'revoked' | 'expired';

export interface ITemporaryShareLink extends Document {
  resourceKey: string;
  resourceType: 'workspace';
  resourceId: string;
  tokenHash: string;
  tokenCiphertext: string;
  tokenPrefix: string;
  label: string | null;
  durationUnit: 'days' | 'weeks' | 'months' | 'years' | 'custom';
  durationValue: number | null;
  startsAt: Date;
  startsAtIST?: string | null;
  expiresAt: Date;
  expiresAtIST?: string | null;
  status: TemporaryLinkStatus;
  isHiddenFromView: boolean;
  hiddenAt: Date | null;
  hiddenAtIST?: string | null;
  visitCount: number;
  lastAccessedAt: Date | null;
  lastAccessedAtIST?: string | null;
  revokedAt: Date | null;
  revokedAtIST?: string | null;
  revokedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string | null;
  updatedAtIST?: string | null;
}

const TemporaryShareLinkSchema = new Schema<ITemporaryShareLink>(
  {
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    resourceType: { type: String, enum: ['workspace'], default: 'workspace' },
    resourceId: { type: String, required: true, default: 'default' },
    tokenHash: { type: String, required: true, select: false },
    tokenCiphertext: { type: String, required: true, select: false },
    tokenPrefix: { type: String, default: '' },
    label: { type: String, trim: true, maxlength: 80, default: null },
    durationUnit: {
      type: String,
      enum: ['days', 'weeks', 'months', 'years', 'custom'],
      default: 'days',
    },
    durationValue: { type: Number, default: 7 },
    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    status: { type: String, enum: ['active', 'revoked', 'expired'], default: 'active' },
    isHiddenFromView: { type: Boolean, default: false },
    hiddenAt: { type: Date, default: null },
    visitCount: { type: Number, default: 0, min: 0 },
    lastAccessedAt: { type: Date, default: null },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
  },
  { timestamps: true }
);

TemporaryShareLinkSchema.index({ tokenHash: 1 }, { unique: true });
TemporaryShareLinkSchema.index({ resourceKey: 1, isHiddenFromView: 1, createdAt: -1 });
TemporaryShareLinkSchema.index({ status: 1, expiresAt: 1 });

applyISTTimestamps(TemporaryShareLinkSchema, [
  'startsAt',
  'expiresAt',
  'lastAccessedAt',
  'revokedAt',
  'hiddenAt',
]);

const TemporaryShareLink: Model<ITemporaryShareLink> =
  mongoose.models.TemporaryShareLink ||
  mongoose.model<ITemporaryShareLink>('TemporaryShareLink', TemporaryShareLinkSchema);

export default TemporaryShareLink;
