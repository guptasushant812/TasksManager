import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export interface IPublicShareLink extends Document {
  resourceKey: string;
  resourceType: 'workspace';
  resourceId: string;
  tokenHash: string;
  tokenCiphertext: string;
  tokenPrefix: string;
  tokenVersion: number;
  mode: 'lifetime' | 'temporary';
  isEnabled: boolean;
  startsAt: Date;
  startsAtIST?: string | null;
  expiresAt: Date | null;
  expiresAtIST?: string | null;
  durationUnit: 'days' | 'weeks' | 'months' | 'years' | 'custom';
  durationValue: number | null;
  revokedAt: Date | null;
  revokedAtIST?: string | null;
  revokedReason: string | null;
  lastRegeneratedAt: Date | null;
  lastRegeneratedAtIST?: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string | null;
  updatedAtIST?: string | null;
}

const PublicShareLinkSchema = new Schema<IPublicShareLink>(
  {
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    resourceType: { type: String, enum: ['workspace'], default: 'workspace' },
    resourceId: { type: String, required: true, default: 'default' },
    tokenHash: { type: String, required: true, select: false },
    tokenCiphertext: { type: String, required: true, select: false },
    tokenPrefix: { type: String, default: '' },
    tokenVersion: { type: Number, default: 1, min: 1 },
    mode: { type: String, enum: ['lifetime', 'temporary'], default: 'lifetime' },
    isEnabled: { type: Boolean, default: false },
    startsAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, default: null },
    durationUnit: { type: String, enum: ['days', 'weeks', 'months', 'years', 'custom'], default: 'days' },
    durationValue: { type: Number, default: 7 },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    lastRegeneratedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

PublicShareLinkSchema.index({ resourceKey: 1 }, { unique: true });
PublicShareLinkSchema.index({ tokenHash: 1 }, { unique: true });
PublicShareLinkSchema.index({ isEnabled: 1, expiresAt: 1 });

applyISTTimestamps(PublicShareLinkSchema, ['startsAt', 'expiresAt', 'revokedAt', 'lastRegeneratedAt']);

const PublicShareLink: Model<IPublicShareLink> =
  mongoose.models.PublicShareLink || mongoose.model<IPublicShareLink>('PublicShareLink', PublicShareLinkSchema);

export default PublicShareLink;
