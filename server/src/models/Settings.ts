import mongoose, { Schema, Document } from 'mongoose';
import crypto from 'crypto';
import { applyISTTimestamps } from '../utils/istDate';

export type ThemeId = 'dark' | 'kanso';

export type NotificationToneId = 'chime' | 'bell' | 'pulse' | 'soft';

export interface INotificationPreferences {
  overdueAlerts: boolean;
  escalationAlerts: boolean;
  soundAlerts: boolean;
  soundTone: NotificationToneId;
  desktopAlerts: boolean;
}

export interface ISettings extends Document {
  isPublicShareEnabled: boolean;
  publicShareToken: string;
  masterPasswordHash?: string | null;
  passwordUpdatedAt?: Date | null;
  passwordUpdatedAtIST?: string | null;
  theme: ThemeId;
  themeUpdatedAt?: Date | null;
  notificationPreferences: INotificationPreferences;
  notificationPreferencesUpdatedAt?: Date | null;
  securityTimeoutMs: number;
  securityTimeoutUpdatedAt?: Date | null;
  securityPreferences?: {
    securityEmailAlerts: boolean;
    securityAlertEmail: string;
    autoProtectOnHighRisk: boolean;
    failedAttemptThreshold: number;
  };
  aiKeys?: {
    gemini?: string;
    groq?: string;
    grok?: string;
  };
  preferredAiModel?: string;
  activeAiProvider?: string;
  createdAt: Date;
  updatedAt: Date;
  createdAtIST?: string;
  updatedAtIST?: string;
}

const SettingsSchema: Schema = new Schema(
  {
    isPublicShareEnabled: { type: Boolean, default: false },
    publicShareToken: { 
      type: String, 
      default: () => crypto.randomBytes(16).toString('hex') 
    },
    masterPasswordHash: { type: String, default: null },
    passwordUpdatedAt: { type: Date, default: null },
    theme: { type: String, enum: ['dark', 'kanso'], default: 'dark' },
    themeUpdatedAt: { type: Date, default: null },
    notificationPreferences: {
      overdueAlerts: { type: Boolean, default: true },
      escalationAlerts: { type: Boolean, default: true },
      soundAlerts: { type: Boolean, default: false },
      soundTone: { type: String, enum: ['chime', 'bell', 'pulse', 'soft'], default: 'chime' },
      desktopAlerts: { type: Boolean, default: false },
    },
    notificationPreferencesUpdatedAt: { type: Date, default: null },
    securityTimeoutMs: { type: Number, default: 900000 },
    securityTimeoutUpdatedAt: { type: Date, default: null },
    securityPreferences: {
      securityEmailAlerts: { type: Boolean, default: true },
      securityAlertEmail: { type: String, default: '' },
      autoProtectOnHighRisk: { type: Boolean, default: true },
      failedAttemptThreshold: { type: Number, default: 5 },
    },
    aiKeys: {
      gemini: { type: String, default: '' },
      groq: { type: String, default: '' },
      grok: { type: String, default: '' },
    },
    preferredAiModel: { type: String, default: 'auto' },
    activeAiProvider: { type: String, default: 'gemini' },
  },
  { timestamps: true }
);

applyISTTimestamps(SettingsSchema, ['passwordUpdatedAt']);

export default mongoose.model<ISettings>('Settings', SettingsSchema);
