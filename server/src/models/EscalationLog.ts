import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export type EscalationTriggerType = 'auto' | 'manual' | 'retry';
export type EscalationDeliveryStatus = 'sent' | 'failed' | 'not_configured' | 'skipped';

export interface IEscalationLog extends Document {
  taskId: mongoose.Types.ObjectId;
  taskCode: string;
  triggerType: EscalationTriggerType;
  reason: string;
  followUpCount: number;
  threshold: number;
  recipients: {
    to: string[];
    cc: string[];
    bcc: string[];
  };
  deliveryStatus: EscalationDeliveryStatus;
  messageId: string | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string;
  updatedAtIST?: string;
}

const EscalationLogSchema = new Schema<IEscalationLog>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, index: true },
    taskCode: { type: String, required: true, trim: true },
    triggerType: {
      type: String,
      enum: ['auto', 'manual', 'retry'],
      required: true,
      default: 'manual',
    },
    reason: { type: String, required: true, trim: true },
    followUpCount: { type: Number, required: true, default: 0 },
    threshold: { type: Number, required: true, default: 3 },
    recipients: {
      to: { type: [String], default: [] },
      cc: { type: [String], default: [] },
      bcc: { type: [String], default: [] },
    },
    deliveryStatus: {
      type: String,
      enum: ['sent', 'failed', 'not_configured', 'skipped'],
      required: true,
    },
    messageId: { type: String, default: null },
    error: { type: String, default: null },
  },
  { timestamps: true }
);

EscalationLogSchema.index({ taskId: 1, createdAt: -1 });
applyISTTimestamps(EscalationLogSchema);

const EscalationLog: Model<IEscalationLog> =
  mongoose.models.EscalationLog || mongoose.model<IEscalationLog>('EscalationLog', EscalationLogSchema);

export default EscalationLog;
