import mongoose, { Schema, Document, Model } from 'mongoose';
import { applyISTTimestamps } from '../utils/istDate';

export interface INotificationState extends Document {
  taskId: mongoose.Types.ObjectId;
  isRead: boolean;
  readAt: Date | null;
  isDismissed: boolean;
  dismissedAt: Date | null;
  dismissedSignature: string;
  createdAt: Date;
  updatedAt: Date;
}

const NotificationStateSchema = new Schema<INotificationState>(
  {
    taskId: { type: Schema.Types.ObjectId, ref: 'Task', required: true, unique: true, index: true },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    isDismissed: { type: Boolean, default: false },
    dismissedAt: { type: Date, default: null },
    dismissedSignature: { type: String, default: '' },
  },
  { timestamps: true }
);

applyISTTimestamps(NotificationStateSchema, ['readAt', 'dismissedAt']);

const NotificationState: Model<INotificationState> =
  mongoose.models.NotificationState ||
  mongoose.model<INotificationState>('NotificationState', NotificationStateSchema);

export default NotificationState;
