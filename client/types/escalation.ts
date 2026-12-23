export interface RecipientItem {
  email: string;
  tag: string;
}

export interface EscalationSettings {
  _id?: string;
  threshold: number;
  enabled: boolean;
  smtpConfigured?: boolean;
  toRecipients?: RecipientItem[];
  ccRecipients?: RecipientItem[];
  bccRecipients?: RecipientItem[];
  // Legacy fields preserved for backward compatibility
  managerEmail?: string;
  hodEmail?: string;
  dyhodEmail?: string;
  ccEmail?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type EscalationDeliveryStatus = 'sent' | 'failed' | 'not_configured' | 'skipped';

export interface EscalationLogItem {
  _id: string;
  taskId: string;
  taskCode: string;
  triggerType: 'auto' | 'manual' | 'retry';
  reason: string;
  followUpCount: number;
  threshold: number;
  recipients: {
    to: string[];
    cc: string[];
    bcc: string[];
  };
  deliveryStatus: EscalationDeliveryStatus;
  messageId?: string | null;
  error?: string | null;
  createdAt: string;
  createdAtIST?: string;
}

export interface TaskEscalationHistoryResponse {
  taskId: string;
  taskCode: string;
  workStatus: string;
  escalationStatus: 'none' | 'escalated' | 'failed' | 'resolved';
  escalatedAt: string | null;
  escalatedAtIST?: string | null;
  lastEscalationReason?: string;
  lastEscalationError?: string;
  escalationCount: number;
  smtpConfigured: boolean;
  history: EscalationLogItem[];
}
