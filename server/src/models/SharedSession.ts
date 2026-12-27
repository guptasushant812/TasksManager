import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type SharedSessionAccessMethod = 'public_link' | 'private_recipient';
export type SharedSessionStatus = 'active' | 'logged_out' | 'revoked' | 'expired';

export interface ISharedSession extends Document {
  sessionTokenHash: string;
  accessMethod: SharedSessionAccessMethod;
  resourceKey: string;
  publicLinkId: mongoose.Types.ObjectId | null;
  temporaryLinkId: mongoose.Types.ObjectId | null;
  tokenVersion: number | null;
  recipientId: mongoose.Types.ObjectId | null;
  email: string | null;
  pinVersion: number | null;
  sessionGeneration: number | null;
  visitorIdHash: string | null;
  ipAddress: string;
  userAgent: string;
  browser: string;
  browserVersion: string | null;
  os: string;
  osVersion: string | null;
  device: string;
  location?: string | null;
  isRemembered: boolean;
  status: SharedSessionStatus;
  firstLoginAt: Date;
  firstLoginAtIST?: string | null;
  expiresAt: Date;
  expiresAtIST?: string | null;
  lastActiveAt: Date;
  lastActiveAtIST?: string | null;
  revokedAt: Date | null;
  revokedAtIST?: string | null;
  revokedReason: string | null;
  loggedOutAt: Date | null;
  loggedOutAtIST?: string | null;
  revocationBatchId?: string | null;
  cleanupAt?: Date | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string | null;
  updatedAtIST?: string | null;
}

const SharedSessionSchema = new Schema<ISharedSession>(
  {
    sessionTokenHash: { type: String, required: true, select: false },
    accessMethod: {
      type: String,
      enum: ['public_link', 'private_recipient'],
      required: true,
    },
    resourceKey: { type: String, required: true, default: 'workspace:default' },
    publicLinkId: { type: Schema.Types.ObjectId, ref: 'PublicShareLink', default: null },
    temporaryLinkId: { type: Schema.Types.ObjectId, ref: 'TemporaryShareLink', default: null },
    tokenVersion: { type: Number, default: null },
    recipientId: { type: Schema.Types.ObjectId, ref: 'SharedRecipient', default: null },
    email: { type: String, default: null },
    pinVersion: { type: Number, default: null },
    sessionGeneration: { type: Number, default: null },
    visitorIdHash: { type: String, default: null, index: true },
    ipAddress: { type: String, default: '127.0.0.1' },
    userAgent: { type: String, default: '' },
    browser: { type: String, default: 'Unknown Browser' },
    browserVersion: { type: String, default: null },
    os: { type: String, default: 'Unknown OS' },
    osVersion: { type: String, default: null },
    device: { type: String, default: 'Desktop' },
    location: { type: String, default: null },
    isRemembered: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['active', 'logged_out', 'revoked', 'expired'],
      default: 'active',
    },
    firstLoginAt: { type: Date, default: Date.now },
    expiresAt: { type: Date, required: true },
    lastActiveAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    loggedOutAt: { type: Date, default: null },
    revocationBatchId: { type: String, default: null },
    cleanupAt: { type: Date, default: null },
  },
  { timestamps: true }
);

SharedSessionSchema.index({ sessionTokenHash: 1 }, { unique: true });
SharedSessionSchema.index({ recipientId: 1, status: 1, createdAt: -1 });
SharedSessionSchema.index({ recipientId: 1, accessMethod: 1, status: 1 });
SharedSessionSchema.index(
  { recipientId: 1, accessMethod: 1 },
  {
    unique: true,
    partialFilterExpression: {
      accessMethod: 'private_recipient',
      status: 'active',
    },
  }
);
SharedSessionSchema.index({ publicLinkId: 1, tokenVersion: 1, status: 1 });
SharedSessionSchema.index({ temporaryLinkId: 1, status: 1 });
SharedSessionSchema.index({ status: 1, expiresAt: 1 });
SharedSessionSchema.index({ revocationBatchId: 1 }, { sparse: true });

applyISTTimestamps(SharedSessionSchema, [
  'firstLoginAt',
  'expiresAt',
  'lastActiveAt',
  'revokedAt',
  'loggedOutAt',
]);

const SharedSession: Model<ISharedSession> =
  mongoose.models.SharedSession || mongoose.model<ISharedSession>('SharedSession', SharedSessionSchema);

export default SharedSession;
