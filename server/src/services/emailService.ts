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

export interface EmailDeliveryResult {
  status: 'sent' | 'failed' | 'not_configured';
  messageId?: string;
  error?: string;
}

export interface EscalationEmailResult extends EmailDeliveryResult {
  recipients: {
    to: string[];
    cc: string[];
    bcc: string[];
  };
}

export function isSmtpConfigured(): boolean {
  return Boolean(SMTP_USER && SMTP_PASS);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateLabel(raw: unknown): string {
  if (!raw) return 'Not set';
  const d = new Date(raw as string | number | Date);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
}

function extractRecipientLists(settings: any): { to: string[]; cc: string[]; bcc: string[] } {
  const to: string[] = [];
  if (Array.isArray(settings?.toRecipients) && settings.toRecipients.length > 0) {
    settings.toRecipients.forEach((r: any) => {
      if (r?.email && typeof r.email === 'string') to.push(r.email.trim());
    });
  } else {
    if (settings?.managerEmail) to.push(String(settings.managerEmail).trim());
    if (settings?.hodEmail) to.push(String(settings.hodEmail).trim());
    if (settings?.dyhodEmail) to.push(String(settings.dyhodEmail).trim());
  }

  const cc: string[] = [];
  if (Array.isArray(settings?.ccRecipients) && settings.ccRecipients.length > 0) {
    settings.ccRecipients.forEach((r: any) => {
      if (r?.email && typeof r.email === 'string') cc.push(r.email.trim());
    });
  } else if (settings?.ccEmail) {
    String(settings.ccEmail)
      .split(',')
      .forEach((c: string) => {
        if (c.trim()) cc.push(c.trim());
      });
  }

  const bcc: string[] = [];
  if (Array.isArray(settings?.bccRecipients) && settings.bccRecipients.length > 0) {
    settings.bccRecipients.forEach((r: any) => {
      if (r?.email && typeof r.email === 'string') bcc.push(r.email.trim());
    });
  }

  return {
    to: Array.from(new Set(to.filter(Boolean))),
    cc: Array.from(new Set(cc.filter(Boolean))),
    bcc: Array.from(new Set(bcc.filter(Boolean))),
  };
}

export async function sendEscalationEmail(
  task: any,
  followUpCount: number,
  settings: any,
  followUps: any[],
  options: { reason?: string; appBaseUrl?: string } = {}
): Promise<EscalationEmailResult> {
  const recipients = extractRecipientLists(settings);

  if (!isSmtpConfigured()) {
    console.warn('SMTP credentials not configured. Skipping escalation email.');
    return {
      status: 'not_configured',
      error: 'SMTP credentials are not configured on the server.',
      recipients,
    };
  }

  const toEmails = recipients.to.join(', ');
  const ccEmails = recipients.cc.join(', ');
  const bccEmails = recipients.bcc.join(', ');

  if (!toEmails) {
    console.warn('No recipients configured for escalation emails in TO.');
    return {
      status: 'failed',
      error: 'No TO recipients are configured for escalation emails.',
      recipients,
    };
  }

  const safeTaskCode = escapeHtml(String(task.taskId || 'Task'));
  const safeTitle = escapeHtml(String(task.title || 'Untitled Task'));
  const safeStatus = escapeHtml(String(task.workStatus || 'Pending'));
  const safePriority = escapeHtml(String(task.priority || 'Medium'));
  const safeGivenBy = escapeHtml(String(task.givenBy || 'N/A'));
  const safeDescription = escapeHtml(String(task.description || 'N/A'));
  const safeReason = escapeHtml(
    options.reason || `Follow-up count (${followUpCount}) reached the configured threshold.`
  );
  const dueDateLabel = escapeHtml(formatDateLabel(task.dueDate));

  const subject = `Action Required: Task Escalation (${task.taskId || 'Task'}) - ${String(task.title || '').slice(0, 80)}`;

  // Sort follow-ups newest first
  const sortedFollowUps = [...followUps].sort((a, b) => {
    const timeA = new Date(a.followUpDate || a.createdAt || 0).getTime();
    const timeB = new Date(b.followUpDate || b.createdAt || 0).getTime();
    if (timeB !== timeA) return timeB - timeA;
    return (b.followUpNumber || 0) - (a.followUpNumber || 0);
  });

  const latestNextFollowUp = sortedFollowUps.find((fu) => fu.nextFollowUpDate)?.nextFollowUpDate;
  const nextFollowUpLabel = escapeHtml(formatDateLabel(latestNextFollowUp));

  const cleanBaseUrl =
    options.appBaseUrl && /^https?:\/\//i.test(options.appBaseUrl)
      ? options.appBaseUrl.replace(/\/+$/, '')
      : '';
  const taskLink = cleanBaseUrl && task.taskId
    ? `${cleanBaseUrl}/tasks?search=${encodeURIComponent(String(task.taskId))}`
    : '';

  const timelineHtml = sortedFollowUps
    .map((fu, idx) => {
      const fuNum = fu.followUpNumber || sortedFollowUps.length - idx;
      const fuDateStr = escapeHtml(new Date(fu.followUpDate || fu.createdAt || Date.now()).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }));
      const fuMethod = escapeHtml(String(fu.method || 'Other'));
      const fuComm = escapeHtml(String(fu.communicated || ''));
      const fuResp = fu.responseReceived ? escapeHtml(String(fu.responseReceived)) : '';
      const fuContact = fu.contactPerson ? escapeHtml(String(fu.contactPerson)) : '';

      const attListHtml =
        Array.isArray(fu.attachments) && fu.attachments.length > 0
          ? `<div style="margin-top: 10px; background: #f1f5f9; padding: 10px 14px; border-radius: 6px; border: 1px solid #e2e8f0;">
              <strong style="font-size: 13px; color: #475569;">Proof Attached for this Follow-Up:</strong>
              <ul style="margin: 6px 0 0 0; padding-left: 20px; font-size: 13px;">
                ${fu.attachments
                  .map((att: any) => {
                    const safeName = escapeHtml(String(att.filename || 'Attachment'));
                    const rawUrl = String(att.url || '');
                    const safeHref = /^https?:\/\//i.test(rawUrl)
                      ? escapeHtml(rawUrl)
                      : cleanBaseUrl && rawUrl.startsWith('/')
                      ? escapeHtml(`${cleanBaseUrl}${rawUrl}`)
                      : '';
                    return safeHref
                      ? `<li><a href="${safeHref}" target="_blank" rel="noopener noreferrer" style="color: #2563eb; text-decoration: none;">${safeName}</a></li>`
                      : `<li>${safeName}</li>`;
                  })
                  .join('')}
              </ul>
            </div>`
          : '';

      return `
        <div style="border-left: 2px solid #cbd5e1; padding-left: 16px; margin-bottom: 24px; position: relative;">
          <div style="position: absolute; width: 8px; height: 8px; background: #3b82f6; border-radius: 50%; left: -5px; top: 6px;"></div>
          <div style="font-size: 13px; color: #64748b; margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600;">
            Follow-Up #${fuNum} &nbsp;&bull;&nbsp; ${fuDateStr} IST &nbsp;&bull;&nbsp; via ${fuMethod}
          </div>
          <div style="font-size: 14px; color: #334155; line-height: 1.5;">
            <strong>Communication:</strong> ${fuComm}
          </div>
          ${fuResp ? `<div style="font-size: 14px; color: #334155; margin-top: 6px; line-height: 1.5;"><strong>Response:</strong> ${fuResp}</div>` : ''}
          ${fuContact ? `<div style="font-size: 13px; color: #64748b; margin-top: 6px;"><strong>Contacted:</strong> ${fuContact}</div>` : ''}
          ${attListHtml}
        </div>
      `;
    })
    .join('');

  // Only attach remote http(s) URLs so relative paths never cause ENOENT in nodemailer
  const mailAttachments: any[] = [];
  followUps.forEach((fu: any) => {
    if (Array.isArray(fu.attachments) && fu.attachments.length > 0) {
      fu.attachments.forEach((att: any) => {
        const rawUrl = String(att?.url || '');
        if (/^https?:\/\//i.test(rawUrl) && !mailAttachments.find((ma) => ma.path === rawUrl)) {
          mailAttachments.push({
            filename: `FU${fu.followUpNumber || ''}_${att.filename || 'attachment'}`,
            path: rawUrl,
          });
        }
      });
    }
  });

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 650px; margin: 0 auto; color: #1e293b; line-height: 1.6; background-color: #ffffff;">
      <div style="background-color: #0f172a; padding: 24px 32px; border-radius: 8px 8px 0 0;">
        <h2 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: 500; letter-spacing: -0.01em;">Task Escalation Notice (${safeTaskCode})</h2>
      </div>
      <div style="padding: 32px; border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 8px 8px;">
        <p style="margin-top: 0; font-size: 15px;">
          Please be advised that task <strong>${safeTaskCode}</strong> requires managerial attention.
        </p>
        <div style="margin: 16px 0; padding: 12px 16px; background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px; font-size: 13.5px; color: #991b1b;">
          <strong>Escalation Reason:</strong> ${safeReason} (<strong>${followUpCount}</strong> active follow-ups recorded)
        </div>
        <div style="margin: 24px 0; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden;">
          <div style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 12px 20px;">
            <h3 style="margin: 0; font-size: 14px; font-weight: 600; color: #475569; text-transform: uppercase; letter-spacing: 0.05em;">Task Details</h3>
          </div>
          <div style="padding: 20px;">
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Task ID:</span><strong style="color: #0f172a; font-size: 14px;">${safeTaskCode}</strong></div>
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Title:</span><strong style="color: #0f172a; font-size: 15px;">${safeTitle}</strong></div>
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Status:</span><span style="display: inline-block; padding: 2px 8px; background: #fef3c7; color: #92400e; border-radius: 4px; font-size: 13px; font-weight: 500;">${safeStatus}</span></div>
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Priority:</span><span style="color: #0f172a; font-size: 14px; font-weight: 500;">${safePriority}</span></div>
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Due Date:</span><span style="color: #0f172a; font-size: 14px;">${dueDateLabel}</span></div>
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Next Follow-Up:</span><span style="color: #0f172a; font-size: 14px;">${nextFollowUpLabel}</span></div>
            <div style="margin-bottom: 10px;"><span style="display: inline-block; width: 120px; color: #64748b; font-size: 14px;">Assigned By:</span><span style="color: #0f172a; font-size: 14px;">${safeGivenBy}</span></div>
            <div style="margin-bottom: 0;">
              <span style="display: block; color: #64748b; font-size: 14px; margin-bottom: 4px;">Description:</span>
              <div style="color: #334155; font-size: 14px; background: #f8fafc; padding: 12px; border-radius: 6px;">${safeDescription}</div>
            </div>
          </div>
        </div>
        ${
          taskLink
            ? `<div style="margin: 20px 0;">
                <a href="${escapeHtml(taskLink)}" target="_blank" rel="noopener noreferrer" style="display: inline-block; padding: 10px 18px; background: #0f172a; color: #ffffff; text-decoration: none; border-radius: 6px; font-size: 13px; font-weight: 600;">View Task in TasksManager</a>
              </div>`
            : ''
        }
        <h3 style="font-size: 16px; font-weight: 600; color: #0f172a; border-bottom: 2px solid #f1f5f9; padding-bottom: 10px; margin-top: 32px; margin-bottom: 20px;">Complete Communication History</h3>
        <div style="padding-left: 8px;">${timelineHtml}</div>
        <div style="margin-top: 36px; padding-top: 20px; border-top: 1px solid #e2e8f0;">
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
    console.log(`Escalation email sent for ${task.taskId}: ${info.messageId}`);
    return {
      status: 'sent',
      messageId: info.messageId,
      recipients,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
    console.error('Failed to send escalation email:', err);
    return {
      status: 'failed',
      error: msg,
      recipients,
    };
  }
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

export async function sendSecurityAlertEmail(params: {
  toEmail: string;
  title: string;
  riskLevel: string;
  summary: string;
  evidence: string;
  affectedLinkLabel: string;
  autoProtectionReason?: string | null;
  attemptCount: number;
}): Promise<EmailDeliveryResult> {
  if (!isSmtpConfigured()) {
    return { status: 'not_configured', error: 'SMTP credentials are not configured.' };
  }
  if (!params.toEmail) {
    return { status: 'failed', error: 'No security alert email address configured.' };
  }

  const safeTitle = escapeHtml(params.title);
  const safeRisk = escapeHtml(params.riskLevel.toUpperCase());
  const safeSummary = escapeHtml(params.summary);
  const safeEvidence = escapeHtml(params.evidence);
  const safeLink = escapeHtml(params.affectedLinkLabel);
  const safeProtection = params.autoProtectionReason ? escapeHtml(params.autoProtectionReason) : 'None';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 580px; margin: 0 auto; color: #1e293b; background: #fff;">
      <div style="background: #7f1d1d; padding: 20px 26px; border-radius: 8px 8px 0 0;">
        <h2 style="color: #fff; margin: 0; font-size: 18px;">Security Alert [${safeRisk}]: ${safeTitle}</h2>
      </div>
      <div style="padding: 24px; border: 1px solid #e2e8f0; border-top: none; border-radius: 0 0 8px 8px;">
        <p style="margin-top: 0; font-size: 14px;">${safeSummary}</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; font-size: 13px;">
          <div><strong>Affected Scope:</strong> ${safeLink}</div>
          <div style="margin-top: 6px;"><strong>Attempts Recorded:</strong> ${params.attemptCount}</div>
          <div style="margin-top: 6px;"><strong>Evidence:</strong> ${safeEvidence}</div>
          <div style="margin-top: 6px;"><strong>Automatic Protection:</strong> ${safeProtection}</div>
        </div>
        <p style="font-size: 12px; color: #64748b; margin-top: 18px; margin-bottom: 0;">
          Review this incident in TasksManager &rarr; Share &amp; Access &rarr; Security.
        </p>
      </div>
    </div>
  `;

  try {
    const info = await transporter.sendMail({
      from: `"TasksManager Security" <${FROM_EMAIL}>`,
      to: params.toEmail,
      subject: `[Security ${safeRisk}] ${params.title}`,
      html,
    });
    return { status: 'sent', messageId: info.messageId };
  } catch (err) {
    return { status: 'failed', error: err instanceof Error ? err.message : 'Failed to send security alert email' };
  }
}
