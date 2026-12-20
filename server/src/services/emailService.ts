import nodemailer from 'nodemailer';
import { ITask } from '../models/Task';
import { IFollowUp } from '../models/FollowUp';

const SMTP_HOST = process.env.SMTP_HOST || 'smtp.ethereal.email';
const SMTP_PORT = parseInt(process.env.SMTP_PORT || '587');
const SMTP_USER = process.env.SMTP_USER || '';
const SMTP_PASS = process.env.SMTP_PASS || '';
const FROM_EMAIL = process.env.FROM_EMAIL || 'no-reply@tasksmanager.com';

const transporter = nodemailer.createTransport({
  host: SMTP_HOST,
  port: SMTP_PORT,
  secure: SMTP_PORT === 465,
  auth: {
    user: SMTP_USER,
    pass: SMTP_PASS,
  },
});

export async function sendEscalationEmail(task: any, followUpCount: number, settings: any, followUps: any[]) {
  if (!SMTP_USER || !SMTP_PASS) {
    console.warn('⚠️ SMTP credentials not configured. Skipping escalation email.');
    return;
  }

  const toList: string[] = [];
  if (Array.isArray(settings.toRecipients) && settings.toRecipients.length > 0) {
    settings.toRecipients.forEach((r: any) => {
      if (r?.email) toList.push(r.email.trim());
    });
  } else {
    // Legacy fallback
    if (settings.managerEmail) toList.push(settings.managerEmail.trim());
    if (settings.hodEmail) toList.push(settings.hodEmail.trim());
    if (settings.dyhodEmail) toList.push(settings.dyhodEmail.trim());
  }

  const ccList: string[] = [];
  if (Array.isArray(settings.ccRecipients) && settings.ccRecipients.length > 0) {
    settings.ccRecipients.forEach((r: any) => {
      if (r?.email) ccList.push(r.email.trim());
    });
  } else if (settings.ccEmail) {
    settings.ccEmail.split(',').forEach((c: string) => {
      if (c.trim()) ccList.push(c.trim());
    });
  }

  const bccList: string[] = [];
  if (Array.isArray(settings.bccRecipients) && settings.bccRecipients.length > 0) {
    settings.bccRecipients.forEach((r: any) => {
      if (r?.email) bccList.push(r.email.trim());
    });
  }

  const toEmails = toList.filter(Boolean).join(', ');
  const ccEmails = ccList.filter(Boolean).join(', ');
  const bccEmails = bccList.filter(Boolean).join(', ');
  
  if (!toEmails) {
    console.warn('⚠️ No recipients configured for escalation emails in TO.');
    return;
  }

  const subject = `Action Required: Task Escalation - ${task.title}`;
  
  // Sort follow-ups newest first
  const sortedFollowUps = [...followUps].sort((a, b) => {
    const timeA = new Date(a.followUpDate || a.createdAt || 0).getTime();
    const timeB = new Date(b.followUpDate || b.createdAt || 0).getTime();
    if (timeB !== timeA) return timeB - timeA;
    return (b.followUpNumber || 0) - (a.followUpNumber || 0);
  });
  
  const timelineHtml = sortedFollowUps.map((fu, idx) => `
    <div style="border-left: 2px solid #cbd5e1; padding-left: 16px; margin-bottom: 24px; position: relative;">
      <div style="position: absolute; width: 8px; height: 8px; background: #3b82f6; border-radius: 50%; left: -5px; top: 6px;"></div>
      <div style="font-size: 13px; color: #64748b; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600;">
        Follow-Up #${fu.followUpNumber || (sortedFollowUps.length - idx)} &nbsp;&bull;&nbsp; ${new Date(fu.followUpDate).toLocaleString()} &nbsp;&bull;&nbsp; via ${fu.method}
      </div>
      <div style="font-size: 14px; color: #334155; line-height: 1.5;">
        <strong>Communication:</strong> ${fu.communicated}
      </div>
      ${fu.responseReceived ? `<div style="font-size: 14px; color: #334155; margin-top: 6px; line-height: 1.5;"><strong>Response:</strong> ${fu.responseReceived}</div>` : ''}
      ${fu.contactPerson ? `<div style="font-size: 13px; color: #64748b; margin-top: 6px;"><strong>Contacted:</strong> ${fu.contactPerson}</div>` : ''}
      ${fu.attachments && fu.attachments.length > 0 ? `
        <div style="margin-top: 10px; background: #f1f5f9; padding: 10px 14px; border-radius: 6px; border: 1px solid #e2e8f0;">
          <strong style="font-size: 13px; color: #475569;">Proof Attached for this Follow-Up:</strong>
          <ul style="margin: 6px 0 0 0; padding-left: 20px; font-size: 13px;">
            ${fu.attachments.map((att: any) => `<li><a href="${att.url}" target="_blank" style="color: #2563eb; text-decoration: none;">${att.filename}</a></li>`).join('')}
          </ul>
        </div>
      ` : ''}
    </div>
  `).join('');

  // Collect all attachments from all follow-ups for the actual email attachments array
  const mailAttachments: any[] = [];
  followUps.forEach((fu: any) => {
    if (fu.attachments && fu.attachments.length > 0) {
      fu.attachments.forEach((att: any) => {
        // Prevent duplicate attachments if they somehow share the same URL
        if (!mailAttachments.find(ma => ma.path === att.url)) {
          mailAttachments.push({
            filename: `FU${fu.followUpNumber}_${att.filename}`,
            path: att.url
          });
        }
      });
    }
  });

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; color: #1e293b; line-height: 1.6; background-color: #ffffff;">
      
      <!-- Header -->
      <div style="background-color: #0f172a; padding: 24px 32px; border-radius: 8px 8px 0 0;">
        <h2 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 500; letter-spacing: -0.01em;">Task Escalation Notice</h2>
      </div>
      
      <!-- Body -->
      <div style="padding: 32px; border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 8px 8px;">
        <p style="margin-top: 0; font-size: 15px;">
          Please be advised that this task requires immediate managerial attention due to a high volume of pending follow-ups (<strong>${followUpCount}</strong> recorded).
        </p>
        
        <!-- Task Details -->
        <div style="margin: 28px 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 12px 20px;">
            <h3 style="margin: 0; font-size: 14px; font-weight: 600; color: #475569; text-transform: uppercase; letter-spacing: 0.05em;">Task Details</h3>
          </div>
          <div style="padding: 20px;">
            <div style="margin-bottom: 12px;">
              <span style="display: inline-block; width: 100px; color: #64748b; font-size: 14px;">Title:</span>
              <strong style="color: #0f172a; font-size: 15px;">${task.title}</strong>
            </div>
            <div style="margin-bottom: 12px;">
              <span style="display: inline-block; width: 100px; color: #64748b; font-size: 14px;">Status:</span>
              <span style="display: inline-block; padding: 2px 8px; background: #fef3c7; color: #92400e; border-radius: 4px; font-size: 13px; font-weight: 500;">${task.workStatus}</span>
            </div>
            <div style="margin-bottom: 12px;">
              <span style="display: inline-block; width: 100px; color: #64748b; font-size: 14px;">Priority:</span>
              <span style="color: #0f172a; font-size: 14px; font-weight: 500;">${task.priority}</span>
            </div>
            <div style="margin-bottom: 12px;">
              <span style="display: inline-block; width: 100px; color: #64748b; font-size: 14px;">Assigned By:</span>
              <span style="color: #0f172a; font-size: 14px;">${task.givenBy || 'N/A'}</span>
            </div>
            <div style="margin-bottom: 0;">
              <span style="display: block; color: #64748b; font-size: 14px; margin-bottom: 4px;">Description:</span>
              <div style="color: #334155; font-size: 14px; background: #f8fafc; padding: 12px; border-radius: 6px;">${task.description || 'N/A'}</div>
            </div>
          </div>
        </div>

        <!-- Follow-Up Timeline -->
        <h3 style="font-size: 16px; font-weight: 600; color: #0f172a; border-bottom: 2px solid #f1f5f9; padding-bottom: 10px; margin-top: 36px; margin-bottom: 24px;">Complete Communication History</h3>
        
        <div style="padding-left: 8px;">
          ${timelineHtml}
        </div>
        
        <!-- Footer -->
        <div style="margin-top: 40px; padding-top: 20px; border-top: 1px solid #e2e8f0;">
          <p style="font-size: 12px; color: #94a3b8; margin: 0; text-align: center;">
            This is an automated escalation notice generated by the TasksManager System.<br/>
            Please coordinate internally for resolution.
          </p>
        </div>
      </div>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: `"TasksManager Automated Escalation" <${FROM_EMAIL}>`,
      to: toEmails,
      cc: ccEmails || undefined,
      bcc: bccEmails || undefined,
      subject,
      html,
      attachments: mailAttachments,
    });
    console.log(`✉️ Escalation email sent for ${task.taskId}: ${info.messageId}`);
  } catch (err) {
    console.error('❌ Failed to send escalation email:', err);
  }
}

export interface EmailDeliveryResult {
  status: 'sent' | 'failed' | 'not_configured';
  messageId?: string;
  error?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface SendRecipientPinEmailParams {
  recipientName: string;
  recipientEmail: string;
  pin: string;
  accessUrl: string;
  expiresAtIST?: string | null;
  isRegenerated?: boolean;
}

export async function sendRecipientAccessPinEmail(
  params: SendRecipientPinEmailParams
): Promise<EmailDeliveryResult> {
  if (!SMTP_USER || !SMTP_PASS) {
    return {
      status: 'not_configured',
      error: 'SMTP credentials are not configured on the server.',
    };
  }

  const safeName = escapeHtml(params.recipientName);
  const safeEmail = escapeHtml(params.recipientEmail);
  const safePin = escapeHtml(params.pin);
  const safeUrl = escapeHtml(params.accessUrl);
  const validityLabel = params.expiresAtIST ? escapeHtml(params.expiresAtIST) : 'Lifetime Access';
  const subject = params.isRegenerated
    ? 'TasksManager: Your New Shared Access PIN'
    : 'TasksManager: Your Shared Workspace Access PIN';

  const introText = params.isRegenerated
    ? 'Your previous Access PIN has been replaced. Use your new reusable 4-digit Access PIN below to view the shared task board.'
    : 'You have been granted read-only access to the TasksManager status board. Use your email address and reusable 4-digit Access PIN below to unlock access.';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #1e293b; line-height: 1.6; background-color: #ffffff;">
      <div style="background-color: #0f172a; padding: 22px 28px; border-radius: 8px 8px 0 0;">
        <h2 style="color: #ffffff; margin: 0; font-size: 19px; font-weight: 600;">TasksManager Shared Access</h2>
      </div>
      <div style="padding: 28px; border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 8px 8px;">
        <p style="margin-top: 0; font-size: 15px;">Hello <strong>${safeName}</strong>,</p>
        <p style="font-size: 14px; color: #334155;">${introText}</p>
        <div style="margin: 22px 0; padding: 18px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; text-align: center;">
          <div style="font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #64748b; font-weight: 700;">Reusable 4-Digit Access PIN</div>
          <div style="font-size: 30px; font-weight: 800; letter-spacing: 0.28em; color: #059669; margin: 8px 0;">${safePin}</div>
          <div style="font-size: 12.5px; color: #475569;">Authorized Email: <strong>${safeEmail}</strong></div>
          <div style="font-size: 12.5px; color: #475569; margin-top: 4px;">Valid Until: <strong>${validityLabel}</strong></div>
        </div>
        <div style="text-align: center; margin: 24px 0;">
          <a href="${safeUrl}" style="display: inline-block; background-color: #10b981; color: #ffffff; text-decoration: none; font-weight: 600; font-size: 14px; padding: 11px 22px; border-radius: 6px;">Open Tasks Status Portal</a>
        </div>
        <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">
          If the button does not work, copy this URL into your browser:<br />
          <a href="${safeUrl}" style="color: #2563eb; word-break: break-all;">${safeUrl}</a>
        </p>
      </div>
    </div>
  `;

  const text = [
    `Hello ${params.recipientName},`,
    '',
    introText,
    '',
    `Authorized Email: ${params.recipientEmail}`,
    `Reusable 4-Digit Access PIN: ${params.pin}`,
    `Valid Until: ${params.expiresAtIST || 'Lifetime Access'}`,
    `Access Portal: ${params.accessUrl}`,
  ].join('\n');

  try {
    const info = await transporter.sendMail({
      from: `"TasksManager Access" <${FROM_EMAIL}>`,
      to: params.recipientEmail,
      subject,
      text,
      html,
    });
    return { status: 'sent', messageId: info.messageId };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown SMTP delivery error';
    console.error('[Email] Failed to deliver recipient Access PIN email:', message);
    return { status: 'failed', error: message };
  }
}
