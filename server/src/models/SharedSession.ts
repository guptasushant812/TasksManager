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
  ipAddress: string;
  userAgent: string;
  browser: string;
  os: string;
  device: string;
  isRemembered: boolean;
  status: SharedSessionStatus;
  expiresAt: Date;
  expiresAtIST?: string | null;
  lastActiveAt: Date;
  lastActiveAtIST?: string | null;
  revokedAt: Date | null;
  revokedAtIST?: string | null;
  revokedReason: string | null;
  loggedOutAt: Date | null;
  loggedOutAtIST?: string | null;
  cleanupAt: Date | null;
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
    ipAddress: { type: String, default: '127.0.0.1' },
    userAgent: { type: String, default: '' },
    browser: { type: String, default: 'Unknown Browser' },
    os: { type: String, default: 'Unknown OS' },
    device: { type: String, default: 'Desktop' },
    isRemembered: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ['active', 'logged_out', 'revoked', 'expired'],
      default: 'active',
    },
    expiresAt: { type: Date, required: true },
    lastActiveAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    loggedOutAt: { type: Date, default: null },
    // TTL cleanup runs 30 days after expiry for garbage collection only; auth checks expiresAt and status directly.
    cleanupAt: { type: Date, default: null },
  },
  { timestamps: true }
);

SharedSessionSchema.index({ sessionTokenHash: 1 }, { unique: true });
SharedSessionSchema.index({ recipientId: 1, status: 1, createdAt: -1 });
SharedSessionSchema.index({ recipientId: 1, accessMethod: 1, status: 1 });
SharedSessionSchema.index({ publicLinkId: 1, tokenVersion: 1, status: 1 });
SharedSessionSchema.index({ temporaryLinkId: 1, status: 1 });
SharedSessionSchema.index({ status: 1, expiresAt: 1 });
SharedSessionSchema.index({ cleanupAt: 1 }, { expireAfterSeconds: 0 });

applyISTTimestamps(SharedSessionSchema, ['expiresAt', 'lastActiveAt', 'revokedAt', 'loggedOutAt']);

const SharedSession: Model<ISharedSession> =
  mongoose.models.SharedSession || mongoose.model<ISharedSession>('SharedSession', SharedSessionSchema);

export default SharedSession;
