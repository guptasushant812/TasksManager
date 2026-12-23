import mongoose, { Schema, Document, Model } from 'mongoose';

export type AuditOutboxStatus =
  | 'prepared'
  | 'mutation_completed'
  | 'committed'
  | 'cancelled'
  | 'recovery_required'
  | 'failed';

export interface IAuditOutbox extends Document {
  idempotencyKey: string;
  payload: Record<string, unknown>;
  status: AuditOutboxStatus;
  attempts: number;
  lastError: string | null;
  nextRetryAt: Date;
  mutationCompletedAt: Date | null;
  processedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const AuditOutboxSchema = new Schema<IAuditOutbox>(
  {
    idempotencyKey: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, required: true },
    status: {
      type: String,
      enum: [
        'prepared',
        'mutation_completed',
        'committed',
        'cancelled',
        'recovery_required',
        'failed',
      ],
      default: 'prepared',
    },
    attempts: { type: Number, default: 0, min: 0 },
    lastError: { type: String, default: null },
    nextRetryAt: { type: Date, default: Date.now },
    mutationCompletedAt: { type: Date, default: null },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

AuditOutboxSchema.index({ idempotencyKey: 1 }, { unique: true });
AuditOutboxSchema.index({ status: 1, nextRetryAt: 1 });

const AuditOutbox: Model<IAuditOutbox> =
  mongoose.models.AuditOutbox || mongoose.model<IAuditOutbox>('AuditOutbox', AuditOutboxSchema);

export default AuditOutbox;
