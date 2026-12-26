import { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import path from 'path';
import fs from 'fs';
import FollowUpAttachment from '../models/FollowUpAttachment';
import FollowUp from '../models/FollowUp';
import AttachmentAccessToken, { AttachmentTokenSource } from '../models/AttachmentAccessToken';
import {
  generateAttachmentAccessToken,
  hashAttachmentAccessToken,
  maskTokenPreview,
} from '../utils/security';
import { recordShareAudit } from '../services/shareAccessService';

const uploadDir = path.join(__dirname, '../../uploads');
const DEFAULT_ATTACHMENT_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export async function createScopedAttachmentToken(params: {
  attachmentId: mongoose.Types.ObjectId | string;
  taskId?: mongoose.Types.ObjectId | string | null;
  filename?: string;
  source?: AttachmentTokenSource;
  ttlMs?: number;
}): Promise<{ rawToken: string; expiresAt: Date }> {
  const rawToken = generateAttachmentAccessToken();
  const expiresAt = new Date(Date.now() + (params.ttlMs || DEFAULT_ATTACHMENT_TOKEN_TTL_MS));
  await AttachmentAccessToken.create({
    attachmentId: new mongoose.Types.ObjectId(String(params.attachmentId)),
    taskId: params.taskId ? new mongoose.Types.ObjectId(String(params.taskId)) : null,
    tokenHash: hashAttachmentAccessToken(rawToken),
    tokenPrefix: maskTokenPreview(rawToken),
    filename: params.filename || 'attachment',
    source: params.source || 'pdf_export',
    expiresAt,
  });
  return { rawToken, expiresAt };
}

export async function uploadAttachments(req: Request, res: Response, next: NextFunction) {
  try {
    const { taskId, followUpId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(followUpId)) {
      res.status(400).json({ error: 'Invalid follow-up ID' });
      return;
    }

    if (!req.files || !Array.isArray(req.files) || req.files.length === 0) {
      res.status(400).json({ error: 'No files uploaded' });
      return;
    }

    const followUp = await FollowUp.findById(followUpId);
    if (!followUp) {
      res.status(404).json({ error: 'Follow-up not found' });
      return;
    }

    const attachments = [];
    for (const file of req.files) {
      const attachment = new FollowUpAttachment({
        followUpId,
        taskId,
        originalName: path.basename(file.originalname),
        mimeType: file.mimetype,
        sizeBytes: file.size,
        data: file.buffer,
      });
      await attachment.save();
      const attObj = attachment.toObject();
      const { data, ...rest } = attObj;
      attachments.push(rest);
    }

    res.status(201).json(attachments);
  } catch (err) {
    next(err);
  }
}

export async function listAttachments(req: Request, res: Response, next: NextFunction) {
  try {
    const { followUpId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(followUpId)) {
      res.status(400).json({ error: 'Invalid follow-up ID' });
      return;
    }
    const attachments = await FollowUpAttachment.find({ followUpId }).select('-data').sort({ createdAt: 1 }).lean();
    res.json({ data: attachments });
  } catch (err) {
    next(err);
  }
}

export async function downloadAttachment(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid attachment ID' });
      return;
    }

    const rawToken = typeof req.query?.token === 'string' ? req.query.token.trim() : '';
    const now = new Date();
    let accessMode: 'owner' | 'scoped_token' = 'owner';

    if (rawToken) {
      accessMode = 'scoped_token';
      const tokenHash = hashAttachmentAccessToken(rawToken);
      const tokenDoc = await AttachmentAccessToken.findOne({
        tokenHash,
        attachmentId: new mongoose.Types.ObjectId(id),
      });

      if (!tokenDoc) {
        await recordShareAudit({
          req,
          eventType: 'attachment_access_denied',
          actorType: 'public_visitor',
          outcome: 'blocked',
          details: 'Invalid attachment access token',
          metadata: { attachmentId: id },
        });
        res.status(403).json({ error: 'Invalid or unauthorized attachment access link.' });
        return;
      }

      if (tokenDoc.revokedAt) {
        await recordShareAudit({
          req,
          eventType: 'attachment_access_denied',
          actorType: 'public_visitor',
          outcome: 'blocked',
          details: 'Attempted download with revoked attachment token',
          metadata: { attachmentId: id, tokenPrefix: tokenDoc.tokenPrefix },
        });
        res.status(403).json({ error: 'This attachment link has been revoked by the owner.' });
        return;
      }

      if (new Date(tokenDoc.expiresAt).getTime() <= now.getTime()) {
        await recordShareAudit({
          req,
          eventType: 'attachment_access_denied',
          actorType: 'public_visitor',
          outcome: 'blocked',
          details: 'Attempted download with expired attachment token',
          metadata: { attachmentId: id, tokenPrefix: tokenDoc.tokenPrefix },
        });
        res.status(403).json({ error: 'This attachment link has expired.' });
        return;
      }

      tokenDoc.accessCount = (tokenDoc.accessCount || 0) + 1;
      tokenDoc.lastAccessedAt = now;
      await tokenDoc.save().catch(() => {});
    }

    const attachment = await FollowUpAttachment.findById(id);
    if (!attachment) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }

    await recordShareAudit({
      req,
      eventType: 'attachment_accessed',
      actorType: accessMode === 'owner' ? 'owner' : 'public_visitor',
      outcome: 'success',
      details: `Attachment downloaded (${attachment.originalName}) via ${accessMode === 'owner' ? 'owner session' : 'scoped link'}`,
      metadata: { attachmentId: id, filename: attachment.originalName, accessMode },
    });

    if (attachment.data) {
      res.setHeader('Content-Type', attachment.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(attachment.originalName)}"`);
      res.send(attachment.data);
    } else {
      const safeName = path.basename(attachment.storedName || '');
      const filePath = path.resolve(uploadDir, safeName);
      const resolvedBase = path.resolve(uploadDir);

      if (!filePath.startsWith(resolvedBase) || !fs.existsSync(filePath)) {
        res.status(404).json({ error: 'File not found on disk or database' });
        return;
      }
      res.setHeader('Content-Type', attachment.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(attachment.originalName)}"`);
      res.sendFile(filePath);
    }
  } catch (err) {
    next(err);
  }
}

export async function deleteAttachment(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({ error: 'Invalid attachment ID' });
      return;
    }

    const attachment = await FollowUpAttachment.findByIdAndDelete(id);
    if (!attachment) {
      res.status(404).json({ error: 'Attachment not found' });
      return;
    }

    await AttachmentAccessToken.updateMany(
      { attachmentId: attachment._id, revokedAt: null },
      { $set: { revokedAt: new Date(), revokedReason: 'Attachment deleted' } }
    ).catch(() => {});

    if (attachment.storedName) {
      const safeName = path.basename(attachment.storedName);
      const filePath = path.resolve(uploadDir, safeName);
      const resolvedBase = path.resolve(uploadDir);
      if (filePath.startsWith(resolvedBase) && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    res.json({ message: 'Attachment deleted' });
  } catch (err) {
    next(err);
  }
}
