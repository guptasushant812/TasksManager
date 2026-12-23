import mongoose, { Schema, Document, Model } from 'mongoose';
import { normalizeGivenBy } from '../utils/normalizeGivenBy';
import { applyISTTimestamps } from '../utils/istDate';

export type Priority = 'High' | 'Medium' | 'Low';
export type WorkStatus = 'InProgress' | 'Pending' | 'Completed';
export type TaskEscalationStatus = 'none' | 'escalated' | 'failed' | 'resolved';

export interface ITask extends Document {
  userId: string | null;
  taskId: string;
  title: string;
  description: string;
  givenBy: string;
  contactPerson: string;
  priority: Priority;
  workStatus: WorkStatus;
  reason: string;
  remarks: string;
  inProgressReason: string;
  pendingReason: string;
  completedRemarks: string;
  date: Date;
  dateIST?: string;
  dueDate: Date | null;
  dueDateIST?: string | null;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedAtIST?: string | null;
  deletedReason: string;
  escalationStatus?: TaskEscalationStatus;
  escalatedAt?: Date | null;
  escalatedAtIST?: string | null;
  lastEscalationReason?: string;
  lastEscalationError?: string;
  escalationCount?: number;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string;
  updatedAtIST?: string;
}

// Auto-increment taskId counter
const CounterSchema = new Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
});
const Counter = mongoose.models.Counter || mongoose.model('Counter', CounterSchema);

export async function getNextTaskId(): Promise<string> {
  while (true) {
    const counter = await Counter.findByIdAndUpdate(
      'taskId',
      { $inc: { seq: 1 } },
      { new: true, upsert: true }
    );
    const num = String(counter.seq).padStart(4, '0');
    const candidate = `TK-${num}`;
    const exists = await mongoose.models.Task?.findOne({ taskId: candidate });
    if (!exists) {
      return candidate;
    }
  }
}

const TaskSchema = new Schema<ITask>(
  {
    userId: { type: String, default: null },
    taskId: { type: String, unique: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    givenBy: {
      type: String,
      default: '',
      set: (val: unknown) => (typeof val === 'string' ? normalizeGivenBy(val) : ''),
    },
    contactPerson: { type: String, default: '' },
    priority: {
      type: String,
      enum: ['High', 'Medium', 'Low'],
      default: 'Medium',
    },
    workStatus: {
      type: String,
      enum: ['InProgress', 'Pending', 'Completed'],
      default: 'Pending',
    },
    reason: { type: String, default: '' },
    remarks: { type: String, default: '' },
    inProgressReason: { type: String, default: '' },
    pendingReason: { type: String, default: '' },
    completedRemarks: { type: String, default: '' },
    date: { type: Date, required: true },
    dueDate: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null },
    deletedReason: { type: String, default: '' },
    escalationStatus: {
      type: String,
      enum: ['none', 'escalated', 'failed', 'resolved'],
      default: 'none',
    },
    escalatedAt: { type: Date, default: null },
    lastEscalationReason: { type: String, default: '' },
    lastEscalationError: { type: String, default: '' },
    escalationCount: { type: Number, default: 0 },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

applyISTTimestamps(TaskSchema, ['date', 'dueDate', 'deletedAt', 'escalatedAt']);

TaskSchema.index({ date: -1, workStatus: 1 });
TaskSchema.index({ workStatus: 1 });
TaskSchema.index({ priority: 1 });
TaskSchema.index({ userId: 1 });
TaskSchema.index({ title: 'text', description: 'text', givenBy: 'text' });

const Task: Model<ITask> =
  mongoose.models.Task || mongoose.model<ITask>('Task', TaskSchema);

export default Task;
