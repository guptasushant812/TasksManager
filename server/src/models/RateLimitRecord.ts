import mongoose, { Schema, Document, Model } from 'mongoose';

export type RateLimitScope = 'ip' | 'recipient' | 'email' | 'public_ip';

export interface IRateLimitRecord extends Document {
  key: string;
  scope: RateLimitScope;
  attempts: number;
  windowStart: Date;
  lockedUntil: Date | null;
  lastAttemptAt: Date;
  expiresAt: Date;
}

const RateLimitRecordSchema = new Schema<IRateLimitRecord>(
  {
    key: { type: String, required: true },
    scope: {
      type: String,
      enum: ['ip', 'recipient', 'email', 'public_ip'],
      required: true,
    },
    attempts: { type: Number, default: 0 },
    windowStart: { type: Date, default: Date.now },
    lockedUntil: { type: Date, default: null },
    lastAttemptAt: { type: Date, default: Date.now },
    // TTL index cleans up expired counters only; lockout enforcement always compares lockedUntil directly.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true }
);

RateLimitRecordSchema.index({ key: 1 }, { unique: true });
RateLimitRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const RateLimitRecord: Model<IRateLimitRecord> =
  mongoose.models.RateLimitRecord || mongoose.model<IRateLimitRecord>('RateLimitRecord', RateLimitRecordSchema);

export default RateLimitRecord;
