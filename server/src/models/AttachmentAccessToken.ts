import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type AttachmentTokenSource = 'pdf_export' | 'excel_export' | 'manual_share';

export interface IAttachmentAccessToken extends Document {
  attachmentId: mongoose.Types.ObjectId;
  taskId: mongoose.Types.ObjectId | null;
  tokenHash: string;
  tokenPrefix: string;
  filename: string;
  source: AttachmentTokenSource;
  expiresAt: Date;
  expiresAtIST?: string | null;
  revokedAt: Date | null;
  revokedAtIST?: string | null;
  revokedReason: string | null;
  accessCount: number;
  lastAccessedAt: Date | null;
  lastAccessedAtIST?: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string | null;
}

const AttachmentAccessTokenSchema = new Schema<IAttachmentAccessToken>(
  {
    attachmentId: { type: Schema.Types.ObjectId, ref: 'FollowUpAttachment', required: true, index: true },
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', default: null },
    tokenHash: { type: String, required: true, unique: true, select: false },
    tokenPrefix: { type: String, required: true },
    filename: { type: String, default: 'attachment' },
    source: {
      type: String,
      enum: ['pdf_export', 'excel_export', 'manual_share'],
      default: 'pdf_export',
    },
    expiresAt: { type: Date, required: true, index: true },
    revokedAt: { type: Date, default: null },
    revokedReason: { type: String, default: null },
    accessCount: { type: Number, default: 0 },
    lastAccessedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

AttachmentAccessTokenSchema.index({ attachmentId: 1, revokedAt: 1, expiresAt: 1 });
applyISTTimestamps(AttachmentAccessTokenSchema, ['expiresAt', 'revokedAt', 'lastAccessedAt']);

const AttachmentAccessToken: Model<IAttachmentAccessToken> =
  mongoose.models.AttachmentAccessToken ||
  mongoose.model<IAttachmentAccessToken>('AttachmentAccessToken', AttachmentAccessTokenSchema);

export default AttachmentAccessToken;
