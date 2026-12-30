import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import mongoose from 'mongoose';
import PublicShareLink from '../models/PublicShareLink';
import TemporaryShareLink, { ITemporaryShareLink } from '../models/TemporaryShareLink';
import SharedRecipient from '../models/SharedRecipient';
import SharedSession from '../models/SharedSession';
import SharedAccessAudit from '../models/SharedAccessAudit';
import Settings from '../models/Settings';
import { escapeRegex } from '../utils/buildQuery';
import {
  WORKSPACE_RESOURCE_KEY,
  buildOwnerPublicLinkPayload,
  cancelAuditIntent,
  commitAuditIntent,
  ensurePublicShareLink,
  getConfiguredAppOrigin,
  markAuditMutationCompleted,
  prepareAuditIntent,
  reconcileAuditOutbox,
  recordShareAudit,
  resetRateLimit,
  revokePublicLinkSessions,
  serializeRecipient,
  withOptionalTransaction,
} from '../services/shareAccessService';
import { sendRecipientAccessPinEmail } from '../services/emailService';
import { addOwnerSessionSubscriber, emitSharingSessionEvent } from '../services/sharingEventsService';
import {
  calculateAccessWindow,
  calculateExtendedExpiration,
  getEffectiveRecipientStatus,
  RecipientAccessType,
} from '../utils/shareDates';
import {
  decryptPublicToken,
  encryptPublicToken,
  generatePinSalt,
  generatePublicShareToken,
  generateSecurePin,
  hashPublicToken,
  hashRecipientPin,
  maskTokenPreview,
} from '../utils/security';

function isValidEmailFormat(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  if (/[\r\n]/.test(email)) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

async function revokeRecipientSessions(
  recipientId: mongoose.Types.ObjectId | string,
  reason: string,
  session?: mongoose.ClientSession | null
): Promise<number> {
  const now = new Date();
  const result = await SharedSession.updateMany(
    {
      recipientId,
      accessMethod: 'private_recipient',
      status: 'active',
    },
    {
      $set: {
        status: 'revoked',
        revokedAt: now,
        revokedReason: reason,
      },
    },
    session ? { session } : undefined
  );
  return result.modifiedCount || 0;
}

export async function getSharingConfig(req: Request, res: Response, next: NextFunction) {
  try {
    const publicLink = await ensurePublicShareLink();

    const now = new Date();
    const [
      totalRecipients,
      activeRecipients,
      activeSessions,
      activePublicSessions,
      totalTemporaryLinks,
      activeTemporaryLinks,
    ] = await Promise.all([
      SharedRecipient.countDocuments({ isDeleted: false, isHiddenFromView: { $ne: true } }),
      SharedRecipient.countDocuments({ status: 'active', isDeleted: false, isHiddenFromView: { $ne: true } }),
      SharedSession.countDocuments({ status: 'active', accessMethod: 'private_recipient', expiresAt: { $gt: now } }),
      SharedSession.countDocuments({ status: 'active', accessMethod: 'public_link', expiresAt: { $gt: now } }),
      TemporaryShareLink.countDocuments({ resourceKey: WORKSPACE_RESOURCE_KEY, isHiddenFromView: { $ne: true } }),
      TemporaryShareLink.countDocuments({
        resourceKey: WORKSPACE_RESOURCE_KEY,
        isHiddenFromView: { $ne: true },
        status: 'active',
        expiresAt: { $gt: now },
      }),
    ]);

    res.json({
      publicLink: buildOwnerPublicLinkPayload(publicLink, req),
      stats: {
        totalRecipients,
        activeRecipients,
        activeSessions,
        activePublicSessions,
        totalTemporaryLinks,
        activeTemporaryLinks,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function updatePublicSharing(req: Request, res: Response, next: NextFunction) {
  try {
    const { mode, isEnabled, durationUnit, durationValue, customStartsAt, customExpiresAt } = req.body;

    if (mode !== undefined && mode !== 'lifetime' && mode !== 'temporary') {
      res.status(400).json({ error: 'Public link mode must be either lifetime or temporary.' });
      return;
    }

    const updated = await withOptionalTransaction(async (txSession) => {
      const publicLink = await ensurePublicShareLink();
      const now = new Date();
      const wasEnabled = publicLink.isEnabled;
      const prevMode = publicLink.mode;

      if (typeof isEnabled === 'boolean') {
        publicLink.isEnabled = isEnabled;
        if (isEnabled) {
          publicLink.revokedAt = null;
          publicLink.revokedReason = null;
        }
      }

      const modeChanged = (mode === 'lifetime' || mode === 'temporary') && mode !== prevMode;
      if (mode === 'lifetime' || mode === 'temporary') {
        publicLink.mode = mode;
      }

      // Rotate the token whenever switching between lifetime and temporary so each mode gets a distinct URL.
      if (modeChanged) {
        const rotatedToken = generatePublicShareToken();
        publicLink.tokenHash = hashPublicToken(rotatedToken);
        publicLink.tokenCiphertext = encryptPublicToken(rotatedToken);
        publicLink.tokenPrefix = maskTokenPreview(rotatedToken);
        publicLink.tokenVersion = (publicLink.tokenVersion || 1) + 1;
        publicLink.lastRegeneratedAt = now;
      }

      if (publicLink.mode === 'lifetime') {
        publicLink.expiresAt = null;
        publicLink.durationUnit = 'days';
        publicLink.durationValue = null;
      } else if (publicLink.mode === 'temporary') {
        const hasValidityChange =
          mode === 'temporary' ||
          durationUnit !== undefined ||
          durationValue !== undefined ||
          customStartsAt !== undefined ||
          customExpiresAt !== undefined;

        if (hasValidityChange) {
          const window = calculateAccessWindow({
            accessType: customExpiresAt ? 'custom_date' : 'duration',
            durationUnit: durationUnit ?? (publicLink.durationUnit !== 'custom' ? publicLink.durationUnit : 'days'),
            durationValue: durationValue ?? publicLink.durationValue ?? 7,
            customStartsAt,
            customExpiresAt,
            now,
          });
          publicLink.startsAt = window.startsAt;
          publicLink.expiresAt = window.expiresAt;
          publicLink.durationUnit = window.durationUnit;
          publicLink.durationValue = window.durationValue;
        }
      }

      await publicLink.save(txSession ? { session: txSession } : undefined);

      await Settings.updateOne(
        {},
        { $set: { isPublicShareEnabled: publicLink.isEnabled } },
        txSession ? { session: txSession } : undefined
      );

      let revokedSessionCount = 0;
      if ((wasEnabled && !publicLink.isEnabled) || modeChanged) {
        revokedSessionCount = await revokePublicLinkSessions(
          publicLink._id,
          modeChanged
            ? `Public link mode switched to ${publicLink.mode}`
            : 'Public link disabled by owner',
          txSession
        );
      }

      if (typeof isEnabled === 'boolean' && wasEnabled !== publicLink.isEnabled) {
        await recordShareAudit({
          req,
          eventType: publicLink.isEnabled ? 'public_link_enabled' : 'public_link_disabled',
          actorType: 'owner',
          accessMethod: 'public_link',
          outcome: 'success',
          details: publicLink.isEnabled
            ? `Public link enabled (${publicLink.mode})`
            : `Public link disabled (${revokedSessionCount} active session(s) revoked)`,
          metadata: {
            mode: publicLink.mode,
            expiresAtIST: publicLink.expiresAtIST,
            revokedSessionCount,
          },
          session: txSession,
        });
      } else {
        await recordShareAudit({
          req,
          eventType: 'public_link_updated',
          actorType: 'owner',
          accessMethod: 'public_link',
          outcome: 'success',
          details: `Public link validity updated to ${publicLink.mode}`,
          metadata: {
            mode: publicLink.mode,
            durationUnit: publicLink.durationUnit,
            durationValue: publicLink.durationValue,
            expiresAtIST: publicLink.expiresAtIST,
          },
          session: txSession,
        });
      }

      return publicLink;
    });

    res.json(buildOwnerPublicLinkPayload(updated, req));
  } catch (err) {
    next(err);
  }
}

export async function regeneratePublicToken(req: Request, res: Response, next: NextFunction) {
  try {
    const updated = await withOptionalTransaction(async (txSession) => {
      const publicLink = await ensurePublicShareLink();
      const now = new Date();
      const newToken = generatePublicShareToken();

      publicLink.tokenHash = hashPublicToken(newToken);
      publicLink.tokenCiphertext = encryptPublicToken(newToken);
      publicLink.tokenPrefix = maskTokenPreview(newToken);
      publicLink.tokenVersion = (publicLink.tokenVersion || 1) + 1;
      publicLink.lastRegeneratedAt = now;
      publicLink.revokedAt = null;
      publicLink.revokedReason = null;

      await publicLink.save(txSession ? { session: txSession } : undefined);

      const revokedCount = await revokePublicLinkSessions(
        publicLink._id,
        'Public link token regenerated',
        txSession
      );

      await recordShareAudit({
        req,
        eventType: 'public_link_token_regenerated',
        actorType: 'owner',
        accessMethod: 'public_link',
        outcome: 'success',
        details: `Public link token regenerated (${revokedCount} active session(s) invalidated)`,
        metadata: {
          tokenVersion: publicLink.tokenVersion,
          revokedSessionCount: revokedCount,
        },
        session: txSession,
      });

      return publicLink;
    });

    res.json(buildOwnerPublicLinkPayload(updated, req));
  } catch (err) {
    next(err);
  }
}

export async function revokePublicAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : 'Revoked by owner';

    const updated = await withOptionalTransaction(async (txSession) => {
      const publicLink = await ensurePublicShareLink();
      const now = new Date();

      publicLink.isEnabled = false;
      publicLink.revokedAt = now;
      publicLink.revokedReason = reason;
      publicLink.tokenVersion = (publicLink.tokenVersion || 1) + 1;

      await publicLink.save(txSession ? { session: txSession } : undefined);

      await Settings.updateOne(
        {},
        { $set: { isPublicShareEnabled: false } },
        txSession ? { session: txSession } : undefined
      );

      const revokedCount = await revokePublicLinkSessions(publicLink._id, reason, txSession);

      await recordShareAudit({
        req,
        eventType: 'public_link_revoked',
        actorType: 'owner',
        accessMethod: 'public_link',
        outcome: 'success',
        details: `${reason} (${revokedCount} active session(s) revoked)`,
        metadata: {
          revokedSessionCount: revokedCount,
        },
        session: txSession,
      });

      return publicLink;
    });

    res.json(buildOwnerPublicLinkPayload(updated, req));
  } catch (err) {
    next(err);
  }
}

export async function getRecipients(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const recipients = await SharedRecipient.find({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
      isHiddenFromView: { $ne: true },
    })
      .sort({ createdAt: -1 })
      .lean();

    const expiredIds: mongoose.Types.ObjectId[] = [];
    for (const rec of recipients) {
      if (!rec.portalToken) {
        const portalToken = generatePublicShareToken();
        rec.portalToken = portalToken;
        await SharedRecipient.updateOne({ _id: rec._id }, { $set: { portalToken } }).catch(() => {});
      }
      if (rec.status === 'active' && rec.expiresAt && new Date(rec.expiresAt).getTime() <= now.getTime()) {
        expiredIds.push(rec._id as mongoose.Types.ObjectId);
        rec.status = 'expired';
      }
    }

    if (expiredIds.length > 0) {
      await SharedRecipient.updateMany(
        { _id: { $in: expiredIds }, status: 'active' },
        { $set: { status: 'expired' } }
      );
      await SharedSession.updateMany(
        { recipientId: { $in: expiredIds }, status: 'active' },
        { $set: { status: 'expired' } }
      );
    }

    const activeCounts = await SharedSession.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      {
        $match: {
          accessMethod: 'private_recipient',
          status: 'active',
          expiresAt: { $gt: now },
        },
      },
      { $group: { _id: '$recipientId', count: { $sum: 1 } } },
    ]);

    const countMap = new Map<string, number>();
    for (const row of activeCounts) {
      if (row._id) countMap.set(String(row._id), row.count);
    }

    const origin = getConfiguredAppOrigin(req);
    const formatted = recipients.map((r) =>
      serializeRecipient(r as Record<string, any>, countMap.get(String(r._id)) || 0, now, origin)
    );

    res.json(formatted);
  } catch (err) {
    next(err);
  }
}

export async function addRecipient(req: Request, res: Response, next: NextFunction) {
  try {
    const {
      name,
      email,
      customPin,
      accessType,
      durationUnit,
      durationValue,
      customStartsAt,
      customExpiresAt,
    } = req.body;

    if (!name || typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
      res.status(400).json({ error: 'Recipient name is required (max 120 characters).' });
      return;
    }

    if (!isValidEmailFormat(email) || email.trim().length > 254) {
      res.status(400).json({ error: 'A valid recipient email address is required.' });
      return;
    }

    if (customPin !== undefined && customPin !== null && String(customPin).trim() !== '') {
      if (typeof customPin !== 'string' || !/^\d{4}$/.test(customPin.trim())) {
        res.status(400).json({ error: 'Custom Access PIN must be exactly 4 numeric digits.' });
        return;
      }
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const resolvedAccessType: RecipientAccessType =
      accessType === 'lifetime' || accessType === 'custom_date' || accessType === 'duration'
        ? accessType
        : customExpiresAt
          ? 'custom_date'
          : 'duration';

    const now = new Date();
    const window = calculateAccessWindow({
      accessType: resolvedAccessType,
      durationUnit: durationUnit ?? 'days',
      durationValue: durationValue ?? 7,
      customStartsAt,
      customExpiresAt,
      now,
    });

    const existing = await SharedRecipient.findOne({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      email: cleanEmail,
    });

    if (
      existing &&
      !existing.isDeleted &&
      !existing.isHiddenFromView &&
      existing.status === 'active' &&
      (!existing.expiresAt || new Date(existing.expiresAt).getTime() > now.getTime())
    ) {
      res.status(409).json({
        error: 'An active recipient with this email already exists.',
        existingRecipient: serializeRecipient(existing.toObject(), 0, now, getConfiguredAppOrigin(req)),
      });
      return;
    }

    const pin =
      customPin !== undefined && customPin !== null && String(customPin).trim() !== ''
        ? String(customPin).trim()
        : generateSecurePin();
    const pinSalt = generatePinSalt();

    const recipient = await withOptionalTransaction(async (txSession) => {
      const targetId = existing ? (existing._id as mongoose.Types.ObjectId) : new mongoose.Types.ObjectId();
      const pinHash = hashRecipientPin(pin, targetId.toString(), pinSalt);

      let saved;
      if (existing) {
        existing.name = cleanName;
        existing.isDeleted = false;
        existing.deletedAt = null;
        existing.isHiddenFromView = false;
        existing.hiddenAt = null;
        if (!existing.portalToken) {
          existing.portalToken = generatePublicShareToken();
        }
        existing.pinHash = pinHash;
        existing.pinSalt = pinSalt;
        existing.pinVersion = (existing.pinVersion || 1) + 1;
        existing.pinCreatedAt = now;
        existing.status = 'active';
        existing.accessType = window.accessType;
        existing.durationUnit = window.durationUnit;
        existing.durationValue = window.durationValue;
        existing.startsAt = window.startsAt;
        existing.expiresAt = window.expiresAt;
        existing.failedAttempts = 0;
        existing.lockedUntil = null;
        existing.lastFailedAt = null;
        existing.revokedAt = null;
        existing.revokedReason = null;
        existing.lastEmailStatus = 'pending';
        existing.lastEmailError = null;
        await existing.save(txSession ? { session: txSession } : undefined);
        await revokeRecipientSessions(existing._id, 'Recipient re-authorized with new PIN', txSession);
        saved = existing;
      } else {
        const docs = await SharedRecipient.create(
          [
            {
              _id: targetId,
              resourceKey: WORKSPACE_RESOURCE_KEY,
              ownerId: 'workspace-owner',
              name: cleanName,
              email: cleanEmail,
              pinHash,
              pinSalt,
              pinVersion: 1,
              pinLength: 4,
              pinCreatedAt: now,
              status: 'active',
              accessType: window.accessType,
              durationUnit: window.durationUnit,
              durationValue: window.durationValue,
              startsAt: window.startsAt,
              expiresAt: window.expiresAt,
              lastEmailStatus: 'pending',
            },
          ],
          txSession ? { session: txSession } : undefined
        );
        saved = docs[0];
      }

      await recordShareAudit({
        req,
        eventType: 'recipient_added',
        actorType: 'owner',
        accessMethod: 'private_recipient',
        outcome: 'success',
        recipientId: saved._id,
        recipientEmail: saved.email,
        recipientName: saved.name,
        details: existing ? 'Previously inactive recipient re-authorized' : 'New recipient authorized',
        metadata: {
          accessType: saved.accessType,
          expiresAtIST: saved.expiresAtIST,
        },
        session: txSession,
      });

      await recordShareAudit({
        req,
        eventType: 'pin_generated',
        actorType: 'owner',
        accessMethod: 'private_recipient',
        outcome: 'success',
        recipientId: saved._id,
        recipientEmail: saved.email,
        recipientName: saved.name,
        details: 'Initial 4-digit Access PIN generated',
        metadata: { pinVersion: saved.pinVersion },
        session: txSession,
      });

      return saved;
    });

    await resetRateLimit(`pin:email:${cleanEmail}`).catch(() => {});

    const origin = getConfiguredAppOrigin(req);
    const portalId = recipient.portalToken || generatePublicShareToken();
    if (!recipient.portalToken) {
      recipient.portalToken = portalId;
    }
    const accessUrl = `${origin}/status/${portalId}`;
    const emailDelivery = await sendRecipientAccessPinEmail({
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      pin,
      accessUrl,
      expiresAtIST: recipient.expiresAtIST,
      isRegenerated: false,
    });

    recipient.lastEmailStatus = emailDelivery.status;
    recipient.lastEmailSentAt = emailDelivery.status === 'sent' ? new Date() : null;
    recipient.lastEmailError = emailDelivery.error ?? null;
    await recipient.save();

    await recordShareAudit({
      req,
      eventType: emailDelivery.status === 'sent' ? 'email_sent' : 'email_failed',
      actorType: 'system',
      accessMethod: 'private_recipient',
      outcome: emailDelivery.status === 'sent' ? 'success' : 'failure',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details:
        emailDelivery.status === 'sent'
          ? 'Access instructions and PIN delivered via email'
          : emailDelivery.error || 'Email delivery failed',
      metadata: { status: emailDelivery.status },
    });

    res.status(201).json({
      ...serializeRecipient(recipient.toObject(), 0, now, origin),
      generatedPin: pin,
      emailDelivery,
    });
  } catch (err) {
    next(err);
  }
}

export async function revealRecipientPin(_req: Request, res: Response) {
  res.status(410).json({
    error: 'Plaintext PIN reveal is disabled for security. Regenerate PIN to issue a new Access PIN.',
  });
}

export async function regenerateRecipientPin(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const existing = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!existing) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const now = new Date();
    const pin = generateSecurePin();
    const pinSalt = generatePinSalt();
    const pinHash = hashRecipientPin(pin, existing._id.toString(), pinSalt);

    const { recipient, revokedSessionCount } = await withOptionalTransaction(async (txSession) => {
      existing.pinHash = pinHash;
      existing.pinSalt = pinSalt;
      existing.pinVersion = (existing.pinVersion || 1) + 1;
      existing.pinCreatedAt = now;
      existing.failedAttempts = 0;
      existing.lockedUntil = null;
      existing.lastFailedAt = null;
      existing.lastEmailStatus = 'pending';
      existing.lastEmailError = null;
      await existing.save(txSession ? { session: txSession } : undefined);

      const revokedCount = await revokeRecipientSessions(
        existing._id,
        'Access PIN regenerated by owner',
        txSession
      );

      await recordShareAudit({
        req,
        eventType: 'pin_regenerated',
        actorType: 'owner',
        accessMethod: 'private_recipient',
        outcome: 'success',
        recipientId: existing._id,
        recipientEmail: existing.email,
        recipientName: existing.name,
        details: `Access PIN regenerated (${revokedCount} active session(s) revoked)`,
        metadata: {
          pinVersion: existing.pinVersion,
          revokedSessionCount: revokedCount,
        },
        session: txSession,
      });

      if (revokedCount > 0) {
        await recordShareAudit({
          req,
          eventType: 'session_revoked',
          actorType: 'owner',
          accessMethod: 'private_recipient',
          outcome: 'success',
          recipientId: existing._id,
          recipientEmail: existing.email,
          recipientName: existing.name,
          details: `Revoked ${revokedCount} session(s) after PIN regeneration`,
          session: txSession,
        });
      }

      return { recipient: existing, revokedSessionCount: revokedCount };
    });

    await resetRateLimit(`pin:email:${recipient.email}`).catch(() => {});

    const origin = getConfiguredAppOrigin(req);
    const portalId = recipient.portalToken || generatePublicShareToken();
    if (!recipient.portalToken) {
      recipient.portalToken = portalId;
    }
    const accessUrl = `${origin}/status/${portalId}`;
    const emailDelivery = await sendRecipientAccessPinEmail({
      recipientName: recipient.name,
      recipientEmail: recipient.email,
      pin,
      accessUrl,
      expiresAtIST: recipient.expiresAtIST,
      isRegenerated: true,
    });

    recipient.lastEmailStatus = emailDelivery.status;
    recipient.lastEmailSentAt = emailDelivery.status === 'sent' ? new Date() : null;
    recipient.lastEmailError = emailDelivery.error ?? null;
    await recipient.save();

    await recordShareAudit({
      req,
      eventType: emailDelivery.status === 'sent' ? 'email_sent' : 'email_failed',
      actorType: 'system',
      accessMethod: 'private_recipient',
      outcome: emailDelivery.status === 'sent' ? 'success' : 'failure',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details:
        emailDelivery.status === 'sent'
          ? 'Regenerated Access PIN delivered via email'
          : emailDelivery.error || 'Email delivery failed',
      metadata: { status: emailDelivery.status, isRegenerated: true },
    });

    res.json({
      pin,
      generatedPin: pin,
      recipient: serializeRecipient(recipient.toObject(), 0, now, getConfiguredAppOrigin(req)),
      emailDelivery,
      revokedSessionCount,
      message: 'PIN regenerated successfully',
    });
  } catch (err) {
    next(err);
  }
}

export async function extendRecipientAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    if (recipient.status === 'revoked') {
      res.status(400).json({ error: 'Cannot extend a revoked recipient. Restore access first.' });
      return;
    }

    const now = new Date();
    const { mode, durationUnit, durationValue, customExpiresAt } = req.body;
    const resolvedMode: 'duration' | 'custom_date' | 'lifetime' =
      mode === 'lifetime' || mode === 'custom_date' || mode === 'duration'
        ? mode
        : customExpiresAt
          ? 'custom_date'
          : 'duration';

    const previousExpiresAtIST = recipient.expiresAtIST || null;
    const extended = calculateExtendedExpiration({
      currentExpiresAt: recipient.expiresAt ? new Date(recipient.expiresAt) : null,
      startsAt: recipient.startsAt ? new Date(recipient.startsAt) : now,
      mode: resolvedMode,
      durationUnit: durationUnit ?? 'days',
      durationValue: durationValue ?? 7,
      customExpiresAt,
      now,
    });

    recipient.accessType = extended.accessType;
    recipient.durationUnit = extended.durationUnit;
    recipient.durationValue = extended.durationValue;
    recipient.expiresAt = extended.expiresAt;
    if (recipient.status === 'expired' && (!recipient.expiresAt || recipient.expiresAt.getTime() > now.getTime())) {
      recipient.status = 'active';
    }
    await recipient.save();

    await recordShareAudit({
      req,
      eventType: 'access_extended',
      actorType: 'owner',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details: `Access extended to ${recipient.expiresAtIST || 'Lifetime'}`,
      metadata: {
        previousExpiresAtIST,
        newExpiresAtIST: recipient.expiresAtIST,
        mode: resolvedMode,
      },
    });

    const activeCount = await SharedSession.countDocuments({
      recipientId: recipient._id,
      accessMethod: 'private_recipient',
      status: 'active',
      expiresAt: { $gt: now },
    });

    res.json(serializeRecipient(recipient.toObject(), activeCount, now, getConfiguredAppOrigin(req)));
  } catch (err) {
    next(err);
  }
}

export async function updateRecipientAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const now = new Date();
    const {
      mode,
      accessType,
      durationUnit,
      durationValue,
      customStartsAt,
      customExpiresAt,
    } = req.body;
    const isRestore = mode === 'restore' || recipient.status === 'revoked' || Boolean(recipient.revokedAt);
    const resolvedAccessType: RecipientAccessType =
      accessType === 'lifetime' || accessType === 'custom_date' || accessType === 'duration'
        ? accessType
        : customExpiresAt
          ? 'custom_date'
          : 'duration';

    const previousExpiresAtIST = recipient.expiresAtIST || null;

    if (mode === 'extend') {
      const extended = calculateExtendedExpiration({
        currentExpiresAt: recipient.expiresAt,
        startsAt: customStartsAt ? new Date(customStartsAt) : recipient.startsAt,
        mode: resolvedAccessType,
        durationUnit: durationUnit ?? (recipient.durationUnit !== 'custom' ? recipient.durationUnit : 'days'),
        durationValue: durationValue ?? recipient.durationValue ?? 7,
        customExpiresAt,
        now,
      });
      recipient.accessType = extended.accessType;
      recipient.durationUnit = extended.durationUnit;
      recipient.durationValue = extended.durationValue;
      if (customStartsAt) {
        recipient.startsAt = calculateAccessWindow({
          accessType: resolvedAccessType,
          durationUnit,
          durationValue,
          customStartsAt,
          customExpiresAt,
          now,
        }).startsAt;
      }
      recipient.expiresAt = extended.expiresAt;
    } else {
      const window = calculateAccessWindow({
        accessType: resolvedAccessType,
        durationUnit: durationUnit ?? (recipient.durationUnit !== 'custom' ? recipient.durationUnit : 'days'),
        durationValue: durationValue ?? recipient.durationValue ?? 7,
        customStartsAt: customStartsAt ?? (isRestore ? now : recipient.startsAt),
        customExpiresAt,
        now,
      });

      recipient.accessType = window.accessType;
      recipient.durationUnit = window.durationUnit;
      recipient.durationValue = window.durationValue;
      recipient.startsAt = window.startsAt;
      recipient.expiresAt = window.expiresAt;
    }

    if (
      (recipient.status === 'expired' || isRestore) &&
      (!recipient.expiresAt || recipient.expiresAt.getTime() > now.getTime())
    ) {
      recipient.status = 'active';
      recipient.revokedAt = null;
      recipient.revokedReason = null;
    }
    await recipient.save();

    await recordShareAudit({
      req,
      eventType: isRestore ? 'recipient_restored' : mode === 'extend' ? 'access_extended' : 'access_modified',
      actorType: 'owner',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details: isRestore
        ? `Access restored until ${recipient.expiresAtIST || 'Lifetime'}`
        : `Access updated to ${recipient.expiresAtIST || 'Lifetime'}`,
      metadata: {
        previousExpiresAtIST,
        newExpiresAtIST: recipient.expiresAtIST,
        accessType: recipient.accessType,
        mode: mode || 'set',
      },
    });

    const activeCount = await SharedSession.countDocuments({
      recipientId: recipient._id,
      accessMethod: 'private_recipient',
      status: 'active',
      expiresAt: { $gt: now },
    });

    res.json(serializeRecipient(recipient.toObject(), activeCount, now, getConfiguredAppOrigin(req)));
  } catch (err) {
    next(err);
  }
}

export async function revokeRecipientAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const existing = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!existing) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 240)
        : 'Revoked by owner';
    const now = new Date();

    const { recipient, revokedSessionCount } = await withOptionalTransaction(async (txSession) => {
      existing.status = 'revoked';
      existing.revokedAt = now;
      existing.revokedReason = reason;
      await existing.save(txSession ? { session: txSession } : undefined);

      const revokedCount = await revokeRecipientSessions(existing._id, reason, txSession);

      await recordShareAudit({
        req,
        eventType: 'recipient_revoked',
        actorType: 'owner',
        accessMethod: 'private_recipient',
        outcome: 'success',
        recipientId: existing._id,
        recipientEmail: existing.email,
        recipientName: existing.name,
        details: `${reason} (${revokedCount} active session(s) revoked)`,
        reason,
        previousState: { status: 'active' },
        newState: { status: 'revoked' },
        metadata: { revokedSessionCount: revokedCount },
        strict: true,
        session: txSession,
      });

      if (revokedCount > 0) {
        await recordShareAudit({
          req,
          eventType: 'session_revoked',
          actorType: 'owner',
          accessMethod: 'private_recipient',
          outcome: 'success',
          recipientId: existing._id,
          recipientEmail: existing.email,
          recipientName: existing.name,
          details: `Revoked ${revokedCount} session(s) on recipient revocation`,
          session: txSession,
        });
      }

      return { recipient: existing, revokedSessionCount: revokedCount };
    });

    res.json({
      message: 'Recipient access revoked successfully',
      revokedSessionCount,
      recipient: serializeRecipient(recipient.toObject(), 0, now, getConfiguredAppOrigin(req)),
    });
  } catch (err) {
    next(err);
  }
}

export async function restoreRecipientAccess(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const now = new Date();
    const { durationUnit, durationValue, customExpiresAt } = req.body || {};
    const hasExtensionParams = Boolean(customExpiresAt || durationUnit || durationValue);

    if (hasExtensionParams) {
      const extended = calculateExtendedExpiration({
        currentExpiresAt: recipient.expiresAt ? new Date(recipient.expiresAt) : null,
        startsAt: recipient.startsAt ? new Date(recipient.startsAt) : now,
        mode: customExpiresAt ? 'custom_date' : 'duration',
        durationUnit: durationUnit ?? 'days',
        durationValue: durationValue ?? 7,
        customExpiresAt,
        now,
      });
      recipient.accessType = extended.accessType;
      recipient.durationUnit = extended.durationUnit;
      recipient.durationValue = extended.durationValue;
      recipient.expiresAt = extended.expiresAt;
    } else if (recipient.expiresAt && new Date(recipient.expiresAt).getTime() <= now.getTime()) {
      res.status(400).json({
        error: 'Recipient access period has already expired. Provide a new duration or expiration date to restore.',
      });
      return;
    }

    recipient.status = 'active';
    recipient.revokedAt = null;
    recipient.revokedReason = null;
    recipient.failedAttempts = 0;
    recipient.lockedUntil = null;
    recipient.lastFailedAt = null;
    await recipient.save();

    await resetRateLimit(`pin:email:${recipient.email}`).catch(() => {});

    await recordShareAudit({
      req,
      eventType: 'recipient_restored',
      actorType: 'owner',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details: 'Owner restored recipient access',
      metadata: { expiresAtIST: recipient.expiresAtIST },
    });

    res.json({
      message: 'Recipient access restored successfully',
      recipient: serializeRecipient(recipient.toObject(), 0, now, getConfiguredAppOrigin(req)),
    });
  } catch (err) {
    next(err);
  }
}

export async function deleteRecipient(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const now = new Date();
    await withOptionalTransaction(async (txSession) => {
      recipient.isDeleted = true;
      recipient.deletedAt = now;
      recipient.status = 'revoked';
      recipient.revokedAt = now;
      recipient.revokedReason = 'Removed by owner';
      await recipient.save(txSession ? { session: txSession } : undefined);

      await revokeRecipientSessions(recipient._id, 'Recipient removed by owner', txSession);

      await recordShareAudit({
        req,
        eventType: 'recipient_deleted',
        actorType: 'owner',
        accessMethod: 'private_recipient',
        outcome: 'success',
        recipientId: recipient._id,
        recipientEmail: recipient.email,
        recipientName: recipient.name,
        details: 'Recipient removed from authorized list',
        session: txSession,
      });
    });

    res.json({ message: 'Recipient removed successfully' });
  } catch (err) {
    next(err);
  }
}

export async function getRecipientHistory(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    }).lean();
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const sessions = await SharedSession.find({ recipientId: recipient._id })
      .sort({ createdAt: -1 })
      .lean();

    const audits = await SharedAccessAudit.find({
      recipientId: recipient._id,
      isHidden: { $ne: true },
    })
      .sort({ timestamp: -1 })
      .limit(100)
      .lean();

    const now = new Date();
    const activeCount = sessions.filter(
      (s) => s.status === 'active' && new Date(s.expiresAt).getTime() > now.getTime()
    ).length;

    res.json({
      recipient: serializeRecipient(recipient as Record<string, any>, activeCount, now, getConfiguredAppOrigin(req)),
      sessions,
      audits,
    });
  } catch (err) {
    next(err);
  }
}

export async function listActiveSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const statusParam = typeof req.query.status === 'string' ? req.query.status.trim() : 'active';
    const filter: Record<string, unknown> = {
      resourceKey: WORKSPACE_RESOURCE_KEY,
    };

    if (statusParam === 'active') {
      filter.status = 'active';
      filter.expiresAt = { $gt: now };
    } else if (statusParam === 'ended') {
      filter.$or = [
        { status: { $in: ['logged_out', 'revoked', 'expired'] } },
        { status: 'active', expiresAt: { $lte: now } },
      ];
    }

    const accessMethod = req.query.accessMethod;
    if (accessMethod === 'public_link' || accessMethod === 'private_recipient') {
      filter.accessMethod = accessMethod;
    }

    const recipientId = req.query.recipientId;
    if (typeof recipientId === 'string' && recipientId.trim()) {
      if (!mongoose.Types.ObjectId.isValid(recipientId.trim())) {
        res.status(400).json({ error: 'Invalid recipient ID filter.' });
        return;
      }
      filter.recipientId = new mongoose.Types.ObjectId(recipientId.trim());
    }

    const sessions = await SharedSession.find(filter)
      .sort({ lastActiveAt: -1 })
      .limit(100);

    res.json({ sessions: sessions.map((s) => s.toObject({ virtuals: true })) });
  } catch (err) {
    next(err);
  }
}

export function streamActiveSessions(_req: Request, res: Response): void {
  addOwnerSessionSubscriber(res);
}

export async function revokeAllSharedSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : 'All shared sessions signed out by owner';

    let intentKey: string | null = null;
    const result = await withOptionalTransaction(async (txSession) => {
      const activeSessionsSnapshot = await SharedSession.find({
        resourceKey: WORKSPACE_RESOURCE_KEY,
        status: 'active',
      })
        .select('_id')
        .lean();
      const targetSessionIds = activeSessionsSnapshot.map((s) => String(s._id));
      const activeBefore = targetSessionIds.length;

      if (!txSession) {
        intentKey = await prepareAuditIntent({
          req,
          eventType: 'session_revoked',
          actorType: 'owner',
          outcome: 'success',
          details: 'Bulk session revocation prepared',
          reason,
          metadata: {
            recoveryKind: 'bulk_session_revoke',
            targetSessionIds,
            targetCount: activeBefore,
          },
        });
      }

      try {
        const updateRes = await SharedSession.updateMany(
          {
            resourceKey: WORKSPACE_RESOURCE_KEY,
            status: 'active',
          },
          {
            $set: {
              status: 'revoked',
              revokedAt: now,
              loggedOutAt: now,
              revokedReason: reason,
              ...(intentKey ? { revocationBatchId: intentKey } : {}),
            },
          },
          txSession ? { session: txSession } : undefined
        );

        const revokedCount = updateRes.modifiedCount || 0;
        if (txSession) {
          await recordShareAudit({
            req,
            eventType: 'session_revoked',
            actorType: 'owner',
            outcome: 'success',
            details: `Signed out ${revokedCount} active shared session(s)`,
            reason,
            previousState: { activeSessionCount: revokedCount },
            newState: { activeSessionCount: 0 },
            metadata: { revokedCount },
            strict: true,
            session: txSession,
          });
        } else if (intentKey) {
          await markAuditMutationCompleted(intentKey, {
            outcome: 'success',
            details: `Signed out ${revokedCount} active shared session(s)`,
            previousState: { activeSessionCount: revokedCount },
            newState: { activeSessionCount: 0 },
            metadata: { revokedCount },
          });
          await commitAuditIntent(intentKey);
        }

        return revokedCount;
      } catch (err) {
        if (!txSession && intentKey) {
          const activeAfter = await SharedSession.countDocuments({
            resourceKey: WORKSPACE_RESOURCE_KEY,
            status: 'active',
          }).catch(() => activeBefore);
          const partialRevoked = Math.max(0, activeBefore - activeAfter);

          if (partialRevoked > 0) {
            await markAuditMutationCompleted(intentKey, {
              outcome: 'failure',
              details: `Partial bulk session revocation: signed out ${partialRevoked} session(s) before failure`,
              reason: err instanceof Error ? err.message : 'Bulk revocation failed partway',
              previousState: { activeSessionCount: activeBefore },
              newState: { activeSessionCount: activeAfter },
              metadata: {
                partial: true,
                revokedCount: partialRevoked,
                remainingActiveCount: activeAfter,
              },
            });
            await commitAuditIntent(intentKey);
          } else {
            await cancelAuditIntent(intentKey);
          }
        }
        throw err;
      }
    });

    res.json({
      revokedCount: result,
      message:
        result > 0
          ? `Signed out ${result} active session(s)`
          : 'No active sessions found to sign out',
    });
  } catch (err) {
    next(err);
  }
}

export async function revokeAllRecipientSessions(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const revokedCount = await revokeRecipientSessions(
      recipient._id,
      'All active sessions disconnected by owner'
    );

    await recordShareAudit({
      req,
      eventType: 'session_revoked',
      actorType: 'owner',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details: `Disconnected ${revokedCount} active session(s) for recipient`,
      metadata: { revokedSessionCount: revokedCount },
    });

    res.json({
      revokedCount,
      message:
        revokedCount > 0
          ? `Disconnected ${revokedCount} active session(s)`
          : 'No active sessions found to disconnect',
    });
  } catch (err) {
    next(err);
  }
}

export async function revokeSharedSession(req: Request, res: Response, next: NextFunction) {
  try {
    const { sessionId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(sessionId)) {
      res.status(400).json({ error: 'Invalid session ID.' });
      return;
    }

    const session = await SharedSession.findOne({
      _id: sessionId,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    });
    if (!session) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }

    if (session.status !== 'revoked') {
      const now = new Date();
      session.status = 'revoked';
      session.revokedAt = now;
      session.loggedOutAt = now;
      session.revokedReason = 'Disconnected by owner';
      await session.save();

      await recordShareAudit({
        req,
        eventType: 'session_revoked',
        actorType: 'owner',
        accessMethod: session.accessMethod,
        outcome: 'success',
        recipientId: session.recipientId,
        recipientEmail: session.email,
        sessionId: session._id,
        details: `Session revoked for ${session.device} (${session.browser})`,
      });
      emitSharingSessionEvent({
        type: 'shared_session_removed',
        sessionId: String(session._id),
      });
    }

    res.json({ message: 'Session revoked successfully', session });
  } catch (err) {
    next(err);
  }
}

const AUDIT_CATEGORIES: Record<string, string[]> = {
  public_link: [
    'public_link_enabled',
    'public_link_disabled',
    'public_link_updated',
    'public_link_token_generated',
    'public_link_token_regenerated',
    'public_link_revoked',
    'public_link_expired',
    'public_link_visited',
    'public_link_rejected',
  ],
  recipient: [
    'recipient_added',
    'pin_generated',
    'pin_regenerated',
    'pin_verified',
    'pin_failed',
    'pin_locked',
    'access_extended',
    'access_modified',
    'recipient_revoked',
    'recipient_restored',
    'recipient_expired',
    'recipient_deleted',
    'email_sent',
    'email_failed',
    'dashboard_visit',
  ],
  session: ['session_created', 'session_expired', 'session_revoked', 'manual_logout'],
  security: ['pin_failed', 'pin_locked', 'suspicious_attempt', 'public_link_rejected'],
};

export async function getAuditLogs(req: Request, res: Response, next: NextFunction) {
  try {
    await reconcileAuditOutbox().catch(() => {});

    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || '20'), 10) || 20));
    const skip = (page - 1) * limit;

    const filter: Record<string, unknown> = {
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isHidden: { $ne: true },
    };

    const eventType = typeof req.query.eventType === 'string' ? req.query.eventType.trim() : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';

    if (eventType) {
      const types = eventType
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (types.length === 1) {
        filter.eventType = types[0];
      } else if (types.length > 1) {
        filter.eventType = { $in: types };
      }
    } else if (category && AUDIT_CATEGORIES[category]) {
      filter.eventType = { $in: AUDIT_CATEGORIES[category] };
    }

    const accessMethod = req.query.accessMethod;
    if (accessMethod === 'public_link' || accessMethod === 'private_recipient') {
      filter.accessMethod = accessMethod;
    }

    const outcome = req.query.outcome;
    if (outcome === 'success' || outcome === 'failure' || outcome === 'blocked') {
      filter.outcome = outcome;
    }

    const actorType = req.query.actorType;
    if (
      actorType === 'owner' ||
      actorType === 'recipient' ||
      actorType === 'public_visitor' ||
      actorType === 'system'
    ) {
      filter.actorType = actorType;
    }

    const recipientId = typeof req.query.recipientId === 'string' ? req.query.recipientId.trim() : '';
    if (recipientId) {
      if (!mongoose.Types.ObjectId.isValid(recipientId)) {
        res.status(400).json({ error: 'Invalid recipientId filter.' });
        return;
      }
      filter.recipientId = new mongoose.Types.ObjectId(recipientId);
    }

    const sessionId = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
    if (sessionId) {
      if (!mongoose.Types.ObjectId.isValid(sessionId)) {
        res.status(400).json({ error: 'Invalid sessionId filter.' });
        return;
      }
      filter.sessionId = new mongoose.Types.ObjectId(sessionId);
    }

    const startDate = typeof req.query.startDate === 'string' ? req.query.startDate.trim() : '';
    const endDate = typeof req.query.endDate === 'string' ? req.query.endDate.trim() : '';
    if (startDate || endDate) {
      const tsRange: Record<string, Date> = {};
      if (startDate) {
        const parsedStart = /^\d{4}-\d{2}-\d{2}$/.test(startDate)
          ? new Date(`${startDate}T00:00:00.000+05:30`)
          : new Date(startDate);
        if (isNaN(parsedStart.getTime())) {
          res.status(400).json({ error: 'Invalid startDate filter.' });
          return;
        }
        tsRange.$gte = parsedStart;
      }
      if (endDate) {
        const parsedEnd = /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? new Date(`${endDate}T23:59:59.999+05:30`)
          : new Date(endDate);
        if (isNaN(parsedEnd.getTime())) {
          res.status(400).json({ error: 'Invalid endDate filter.' });
          return;
        }
        tsRange.$lte = parsedEnd;
      }
      filter.timestamp = tsRange;
    }

    const rawSearch =
      typeof req.query.search === 'string'
        ? req.query.search
        : typeof req.query.q === 'string'
        ? req.query.q
        : '';
    const search = rawSearch.trim();
    if (search) {
      const regex = new RegExp(escapeRegex(search.slice(0, 100)), 'i');
      filter.$or = [
        { recipientName: regex },
        { recipientEmail: regex },
        { details: regex },
        { browser: regex },
        { device: regex },
        { eventType: regex },
      ];
    }

    const [logs, total] = await Promise.all([
      SharedAccessAudit.find(filter).sort({ timestamp: -1 }).skip(skip).limit(limit).lean(),
      SharedAccessAudit.countDocuments(filter),
    ]);

    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function hideRecipient(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid recipient ID.' });
      return;
    }

    const recipient = await SharedRecipient.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isDeleted: false,
    });
    if (!recipient) {
      res.status(404).json({ error: 'Recipient not found.' });
      return;
    }

    const effectiveStatus = getEffectiveRecipientStatus(recipient, new Date());
    if (effectiveStatus !== 'revoked' && effectiveStatus !== 'expired') {
      res.status(400).json({
        error: 'Active or scheduled recipients must be revoked before hiding.',
      });
      return;
    }

    recipient.isHiddenFromView = true;
    recipient.hiddenAt = new Date();
    await recipient.save();

    await recordShareAudit({
      req,
      eventType: 'recipient_hidden',
      actorType: 'owner',
      accessMethod: 'private_recipient',
      outcome: 'success',
      recipientId: recipient._id,
      recipientEmail: recipient.email,
      recipientName: recipient.name,
      details: 'Recipient hidden from active view (history preserved)',
      previousState: { isHiddenFromView: false, status: effectiveStatus },
      newState: { isHiddenFromView: true, status: effectiveStatus },
      strict: true,
    });

    res.json({ message: 'Recipient hidden from active view' });
  } catch (err) {
    next(err);
  }
}

function serializeTemporaryLink(
  link: Record<string, any>,
  req: Request,
  isPublicEnabled: boolean,
  activeSessionCount: number,
  now: Date
) {
  const { tokenHash: _th, tokenCiphertext, ...safe } = link;
  const isExpired = new Date(safe.expiresAt).getTime() <= now.getTime();
  const isRevoked = Boolean(safe.revokedAt) || safe.status === 'revoked';

  const isScheduled = Boolean(safe.startsAt && new Date(safe.startsAt).getTime() > now.getTime());

  let effectiveStatus: 'active' | 'scheduled' | 'expired' | 'revoked' = 'active';
  if (isRevoked) {
    effectiveStatus = 'revoked';
  } else if (isExpired || safe.status === 'expired') {
    effectiveStatus = 'expired';
  } else if (isScheduled) {
    effectiveStatus = 'scheduled';
  }

  let shareUrl: string | null = null;
  if ((effectiveStatus === 'active' || effectiveStatus === 'scheduled') && isPublicEnabled && tokenCiphertext) {
    try {
      const rawToken = decryptPublicToken(tokenCiphertext);
      if (rawToken) {
        const origin = getConfiguredAppOrigin(req);
        shareUrl = `${origin}/status/${rawToken}`;
      }
    } catch {
      shareUrl = null;
    }
  }

  return {
    ...safe,
    effectiveStatus,
    isExpired,
    activeSessionCount,
    shareUrl,
  };
}

export async function listTemporaryLinks(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const publicLink = await ensurePublicShareLink();

    const links = await TemporaryShareLink.find({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isHiddenFromView: { $ne: true },
    })
      .select('+tokenCiphertext')
      .sort({ createdAt: -1 })
      .lean();

    const expiredIds: mongoose.Types.ObjectId[] = [];
    for (const link of links) {
      if (link.status === 'active' && new Date(link.expiresAt).getTime() <= now.getTime()) {
        expiredIds.push(link._id as mongoose.Types.ObjectId);
        link.status = 'expired';
      }
    }

    if (expiredIds.length > 0) {
      await TemporaryShareLink.updateMany(
        { _id: { $in: expiredIds }, status: 'active' },
        { $set: { status: 'expired' } }
      );
      await SharedSession.updateMany(
        { temporaryLinkId: { $in: expiredIds }, status: 'active' },
        { $set: { status: 'expired' } }
      );
    }

    const activeCounts = await SharedSession.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      {
        $match: {
          accessMethod: 'public_link',
          temporaryLinkId: { $ne: null },
          status: 'active',
          expiresAt: { $gt: now },
        },
      },
      { $group: { _id: '$temporaryLinkId', count: { $sum: 1 } } },
    ]);

    const countMap = new Map<string, number>();
    for (const row of activeCounts) {
      if (row._id) countMap.set(String(row._id), row.count);
    }

    const formatted = links.map((l) =>
      serializeTemporaryLink(
        l as Record<string, any>,
        req,
        publicLink.isEnabled,
        countMap.get(String(l._id)) || 0,
        now
      )
    );

    res.json(formatted);
  } catch (err) {
    next(err);
  }
}

export async function createTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { label, durationUnit, durationValue, customStartsAt, customExpiresAt } = req.body;
    const now = new Date();

    const window = calculateAccessWindow({
      accessType: customExpiresAt ? 'custom_date' : 'duration',
      durationUnit: durationUnit ?? 'days',
      durationValue: durationValue ?? 7,
      customStartsAt,
      customExpiresAt,
      now,
    });

    if (!window.expiresAt) {
      res.status(400).json({ error: 'Temporary links require a valid future expiration.' });
      return;
    }

    const rawToken = generatePublicShareToken();
    const publicLink = await ensurePublicShareLink();

    const created = await TemporaryShareLink.create({
      resourceKey: WORKSPACE_RESOURCE_KEY,
      resourceType: 'workspace',
      resourceId: 'default',
      tokenHash: hashPublicToken(rawToken),
      tokenCiphertext: encryptPublicToken(rawToken),
      tokenPrefix: maskTokenPreview(rawToken),
      label: typeof label === 'string' && label.trim() ? label.trim().slice(0, 80) : null,
      durationUnit: window.durationUnit,
      durationValue: window.durationValue,
      startsAt: window.startsAt,
      expiresAt: window.expiresAt,
      status: 'active',
    });

    await recordShareAudit({
      req,
      eventType: 'temporary_link_created',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: created._id,
      details: `Temporary public link created (expires ${created.expiresAtIST})`,
      metadata: {
        durationUnit: created.durationUnit,
        durationValue: created.durationValue,
        expiresAtIST: created.expiresAtIST,
      },
    });

    const payload = serializeTemporaryLink(
      created.toObject({ virtuals: true }),
      req,
      publicLink.isEnabled,
      0,
      now
    );

    res.status(201).json(payload);
  } catch (err) {
    next(err);
  }
}

export async function updateTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    }).select('+tokenCiphertext');

    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    if (link.revokedAt || link.status === 'revoked') {
      res.status(400).json({ error: 'Revoked temporary links cannot be reactivated.' });
      return;
    }

    const { durationUnit, durationValue, customStartsAt, customExpiresAt, label } = req.body;
    const now = new Date();

    if (link.status === 'expired' || new Date(link.expiresAt).getTime() <= now.getTime()) {
      res.status(400).json({ error: 'Expired temporary links cannot be reactivated.' });
      return;
    }

    const window = calculateAccessWindow({
      accessType: customExpiresAt ? 'custom_date' : 'duration',
      durationUnit: durationUnit ?? (link.durationUnit !== 'custom' ? link.durationUnit : 'days'),
      durationValue: durationValue ?? link.durationValue ?? 7,
      customStartsAt: customStartsAt ?? link.startsAt,
      customExpiresAt,
      now,
    });

    if (!window.expiresAt) {
      res.status(400).json({ error: 'A valid future expiration is required.' });
      return;
    }

    link.startsAt = window.startsAt;
    link.expiresAt = window.expiresAt;
    link.durationUnit = window.durationUnit;
    link.durationValue = window.durationValue;
    if (typeof label === 'string') {
      link.label = label.trim() ? label.trim().slice(0, 80) : null;
    }
    await link.save();

    await recordShareAudit({
      req,
      eventType: 'temporary_link_updated',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: link._id,
      details: `Temporary link expiration updated to ${link.expiresAtIST}`,
      metadata: { expiresAtIST: link.expiresAtIST },
    });

    const publicLink = await ensurePublicShareLink();
    res.json(
      serializeTemporaryLink(link.toObject({ virtuals: true }), req, publicLink.isEnabled, 0, now)
    );
  } catch (err) {
    next(err);
  }
}

export async function revokeTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    }).select('+tokenCiphertext');

    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    const now = new Date();
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 200)
        : 'Revoked by owner';

    link.status = 'revoked';
    link.revokedAt = now;
    link.revokedReason = reason;
    await link.save();

    const revokeResult = await SharedSession.updateMany(
      { temporaryLinkId: link._id, status: 'active' },
      { $set: { status: 'revoked', revokedAt: now, loggedOutAt: now, revokedReason: reason } }
    );

    await recordShareAudit({
      req,
      eventType: 'temporary_link_revoked',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: link._id,
      details: `Temporary link revoked (${revokeResult.modifiedCount} active session(s) terminated)`,
      metadata: { reason, revokedSessionCount: revokeResult.modifiedCount },
    });

    const publicLink = await ensurePublicShareLink();
    res.json({
      message: 'Temporary link revoked successfully',
      revokedSessionCount: revokeResult.modifiedCount,
      link: serializeTemporaryLink(link.toObject({ virtuals: true }), req, publicLink.isEnabled, 0, now),
    });
  } catch (err) {
    next(err);
  }
}

export async function getTemporaryLinkHistory(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    })
      .select('+tokenCiphertext')
      .lean();

    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    const [sessions, audits, publicLink] = await Promise.all([
      SharedSession.find({ temporaryLinkId: link._id }).sort({ createdAt: -1 }).lean(),
      SharedAccessAudit.find({ temporaryLinkId: link._id, isHidden: { $ne: true } })
        .sort({ timestamp: -1 })
        .limit(100)
        .lean(),
      ensurePublicShareLink(),
    ]);

    const now = new Date();
    const activeCount = sessions.filter(
      (s) => s.status === 'active' && new Date(s.expiresAt).getTime() > now.getTime()
    ).length;

    res.json({
      link: serializeTemporaryLink(
        link as Record<string, any>,
        req,
        publicLink.isEnabled,
        activeCount,
        now
      ),
      sessions,
      audits,
    });
  } catch (err) {
    next(err);
  }
}

export async function repairTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    }).select('+tokenCiphertext');

    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    const now = new Date();
    const isExpired =
      link.status === 'expired' || new Date(link.expiresAt).getTime() <= now.getTime();
    const isRevoked = Boolean(link.revokedAt) || link.status === 'revoked';
    if (isExpired || isRevoked) {
      res.status(400).json({ error: 'Cannot repair an expired or revoked temporary link.' });
      return;
    }

    const publicLink = await ensurePublicShareLink();
    const existingRaw = link.tokenCiphertext ? decryptPublicToken(link.tokenCiphertext) : null;

    // Never regenerate a link that is already valid
    if (existingRaw) {
      const serialized = serializeTemporaryLink(
        link.toObject({ virtuals: true }),
        req,
        publicLink.isEnabled,
        0,
        now
      );
      res.json({ link: serialized, repaired: false });
      return;
    }

    const newRawToken = generatePublicShareToken();
    link.tokenHash = hashPublicToken(newRawToken);
    link.tokenCiphertext = encryptPublicToken(newRawToken);
    link.tokenPrefix = maskTokenPreview(newRawToken);
    await link.save();

    await recordShareAudit({
      req,
      eventType: 'temporary_link_regenerated',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: link._id,
      details: 'Link was broken and automatically regenerated on copy',
    });

    const serialized = serializeTemporaryLink(
      link.toObject({ virtuals: true }),
      req,
      publicLink.isEnabled,
      0,
      now
    );
    res.json({ link: serialized, repaired: true });
  } catch (err) {
    next(err);
  }
}

export async function restoreTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    }).select('+tokenCiphertext');

    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    const now = new Date();
    if (new Date(link.expiresAt).getTime() <= now.getTime()) {
      res.status(400).json({ error: 'Cannot unrevoke an expired temporary link.' });
      return;
    }

    const isRevoked = Boolean(link.revokedAt) || link.status === 'revoked';
    if (!isRevoked) {
      res.status(400).json({ error: 'Temporary link is not revoked.' });
      return;
    }

    link.status = 'active';
    link.revokedAt = null;
    link.revokedReason = null;
    await link.save();

    await recordShareAudit({
      req,
      eventType: 'temporary_link_restored',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: link._id,
      details: 'Temporary link unrevoked by owner (existing URL restored)',
    });

    const publicLink = await ensurePublicShareLink();
    res.json({
      message: 'Temporary link unrevoked successfully',
      link: serializeTemporaryLink(link.toObject({ virtuals: true }), req, publicLink.isEnabled, 0, now),
    });
  } catch (err) {
    next(err);
  }
}

export async function regenerateTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    }).select('+tokenCiphertext');

    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    const now = new Date();
    const isExpired =
      link.status === 'expired' || new Date(link.expiresAt).getTime() <= now.getTime();
    const isRevoked = Boolean(link.revokedAt) || link.status === 'revoked';
    if (isExpired || isRevoked) {
      res.status(400).json({ error: 'Only active or scheduled temporary links can be regenerated.' });
      return;
    }

    const newRawToken = generatePublicShareToken();
    link.tokenHash = hashPublicToken(newRawToken);
    link.tokenCiphertext = encryptPublicToken(newRawToken);
    link.tokenPrefix = maskTokenPreview(newRawToken);
    await link.save();

    const revokeResult = await SharedSession.updateMany(
      { temporaryLinkId: link._id, status: 'active' },
      {
        $set: {
          status: 'revoked',
          revokedAt: now,
          loggedOutAt: now,
          revokedReason: 'Temporary link regenerated by owner',
        },
      }
    );

    await recordShareAudit({
      req,
      eventType: 'temporary_link_regenerated',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: link._id,
      details: `Temporary link regenerated by owner (${revokeResult.modifiedCount} active session(s) terminated)`,
      metadata: { revokedSessionCount: revokeResult.modifiedCount },
    });

    const publicLink = await ensurePublicShareLink();
    res.json({
      message: 'Temporary link regenerated successfully',
      revokedSessionCount: revokeResult.modifiedCount,
      link: serializeTemporaryLink(link.toObject({ virtuals: true }), req, publicLink.isEnabled, 0, now),
    });
  } catch (err) {
    next(err);
  }
}

export async function hideTemporaryLink(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid temporary link ID.' });
      return;
    }

    const link = await TemporaryShareLink.findOne({
      _id: id,
      resourceKey: WORKSPACE_RESOURCE_KEY,
    });
    if (!link) {
      res.status(404).json({ error: 'Temporary link not found.' });
      return;
    }

    const now = new Date();
    const isExpired =
      link.status === 'expired' || new Date(link.expiresAt).getTime() <= now.getTime();
    const isRevoked = Boolean(link.revokedAt) || link.status === 'revoked';
    if (!isExpired && !isRevoked) {
      res.status(400).json({
        error: 'Active or scheduled temporary links must be revoked before hiding.',
      });
      return;
    }

    link.isHiddenFromView = true;
    link.hiddenAt = now;
    await link.save();

    await recordShareAudit({
      req,
      eventType: 'temporary_link_hidden',
      actorType: 'owner',
      accessMethod: 'public_link',
      outcome: 'success',
      temporaryLinkId: link._id,
      details: 'Temporary link hidden from active view (history preserved)',
      previousState: { isHiddenFromView: false },
      newState: { isHiddenFromView: true },
      strict: true,
    });

    res.json({ message: 'Temporary link hidden from active view' });
  } catch (err) {
    next(err);
  }
}

export async function clearShareHistory(req: Request, res: Response, next: NextFunction) {
  try {
    const { scope = 'all', targetId } = req.body || {};
    const now = new Date();

    const auditFilter: Record<string, unknown> = {
      resourceKey: WORKSPACE_RESOURCE_KEY,
      isHidden: { $ne: true },
    };

    if (scope === 'recipient') {
      if (!targetId || !mongoose.Types.ObjectId.isValid(String(targetId))) {
        res.status(400).json({ error: 'Valid recipient targetId is required.' });
        return;
      }
      auditFilter.recipientId = new mongoose.Types.ObjectId(String(targetId));
    } else if (scope === 'temporary_link') {
      if (!targetId || !mongoose.Types.ObjectId.isValid(String(targetId))) {
        res.status(400).json({ error: 'Valid temporary_link targetId is required.' });
        return;
      }
      auditFilter.temporaryLinkId = new mongoose.Types.ObjectId(String(targetId));
    }

    const auditResult = await SharedAccessAudit.updateMany(auditFilter, {
      $set: { isHidden: true, hiddenAt: now },
    });

    await recordShareAudit({
      req,
      eventType: 'history_cleared',
      actorType: 'owner',
      outcome: 'success',
      recipientId: scope === 'recipient' ? (auditFilter.recipientId as mongoose.Types.ObjectId) : null,
      temporaryLinkId:
        scope === 'temporary_link' ? (auditFilter.temporaryLinkId as mongoose.Types.ObjectId) : null,
      details: `Cleared ${auditResult.modifiedCount} history event(s) from view`,
      metadata: {
        scope,
        hiddenCount: auditResult.modifiedCount,
        terminatedSessionCount: 0,
      },
      strict: true,
    });

    res.json({
      message: 'Activity history cleared from view',
      hiddenCount: auditResult.modifiedCount,
      terminatedSessionCount: 0,
    });
  } catch (err) {
    next(err);
  }
}
