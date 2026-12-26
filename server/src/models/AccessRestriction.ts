import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type RestrictionScopeType = 'public_link' | 'temporary_link' | 'private_recipient';
export type RestrictionIdentityType = 'visitor_hash' | 'recipient_email';

export interface IAccessRestriction extends Document {
  resourceKey: string;
  scopeType: RestrictionScopeType;
  linkId: string;
  linkLabel: string;
  identityType: RestrictionIdentityType;
  identityValue: string;
  identityDisplay: string;
  reason: string;
  isActive: boolean;
  blockedAt: Date;
  blockedAtIST?: string | null;
  unblockedAt: Date | null;
  unblockedAtIST?: string | null;
  unblockedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const AccessRestrictionSchema = new Schema<IAccessRestriction>(
  {
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    scopeType: {
      type: String,
      enum: ['public_link', 'temporary_link', 'private_recipient'],
      required: true,
    },
    linkId: { type: String, required: true },
    linkLabel: { type: String, default: '' },
    identityType: {
      type: String,
      enum: ['visitor_hash', 'recipient_email'],
      required: true,
    },
    identityValue: { type: String, required: true, trim: true },
    identityDisplay: { type: String, default: '' },
    reason: { type: String, default: 'Blocked by workspace owner', trim: true, maxlength: 300 },
    isActive: { type: Boolean, default: true, index: true },
    blockedAt: { type: Date, default: Date.now },
    unblockedAt: { type: Date, default: null },
    unblockedReason: { type: String, default: null },
  },
  { timestamps: true }
);

AccessRestrictionSchema.index(
  { resourceKey: 1, scopeType: 1, linkId: 1, identityType: 1, identityValue: 1, isActive: 1 }
);

applyISTTimestamps(AccessRestrictionSchema, ['blockedAt', 'unblockedAt']);

const AccessRestriction: Model<IAccessRestriction> =
  mongoose.models.AccessRestriction ||
  mongoose.model<IAccessRestriction>('AccessRestriction', AccessRestrictionSchema);

export default AccessRestriction;
