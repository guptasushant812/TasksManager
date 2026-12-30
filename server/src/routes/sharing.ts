import { Router } from 'express';
import {
  getSharingConfig,
  updatePublicSharing,
  regeneratePublicToken,
  revokePublicAccess,
  getRecipients,
  addRecipient,
  revealRecipientPin,
  regenerateRecipientPin,
  extendRecipientAccess,
  updateRecipientAccess,
  revokeRecipientAccess,
  restoreRecipientAccess,
  hideRecipient,
  deleteRecipient,
  getRecipientHistory,
  listTemporaryLinks,
  createTemporaryLink,
  updateTemporaryLink,
  revokeTemporaryLink,
  restoreTemporaryLink,
  regenerateTemporaryLink,
  repairTemporaryLink,
  getTemporaryLinkHistory,
  hideTemporaryLink,
  clearShareHistory,
  listActiveSessions,
  streamActiveSessions,
  revokeAllSharedSessions,
  revokeAllRecipientSessions,
  revokeSharedSession,
  getAuditLogs,
} from '../controllers/sharingController';
import {
  listOwnerSessions,
  revokeOwnerSession,
  revokeOtherOwnerSessions,
  listAccessRestrictions,
  blockAccess,
  unblockAccess,
  listSecurityOverview,
  dismissSecurityIncident,
  updateSecurityPreferences,
} from '../controllers/securityController';

const router = Router();

// Owner Sharing Management Endpoints (gated by sessionValidator)
router.get('/config', getSharingConfig);
router.put('/public', updatePublicSharing);
router.post('/public/regenerate', regeneratePublicToken);
router.post('/public/revoke', revokePublicAccess);

// Recipient Management
router.get('/recipients', getRecipients);
router.post('/recipients', addRecipient);
router.get('/recipients/:id/reveal-pin', revealRecipientPin);
router.post('/recipients/:id/regenerate-pin', regenerateRecipientPin);
router.post('/recipients/:id/extend', extendRecipientAccess);
router.patch('/recipients/:id/access', updateRecipientAccess);
router.post('/recipients/:id/revoke', revokeRecipientAccess);
router.post('/recipients/:id/restore', restoreRecipientAccess);
router.post('/recipients/:id/hide', hideRecipient);
router.delete('/recipients/:id', deleteRecipient);

// Temporary Links Management
router.get('/temporary-links', listTemporaryLinks);
router.post('/temporary-links', createTemporaryLink);
router.patch('/temporary-links/:id', updateTemporaryLink);
router.post('/temporary-links/:id/revoke', revokeTemporaryLink);
router.post('/temporary-links/:id/restore', restoreTemporaryLink);
router.post('/temporary-links/:id/regenerate', regenerateTemporaryLink);
router.post('/temporary-links/:id/repair', repairTemporaryLink);
router.get('/temporary-links/:id/history', getTemporaryLinkHistory);
router.post('/temporary-links/:id/hide', hideTemporaryLink);

// History, Sessions & Audit Logs
router.post('/history/clear', clearShareHistory);
router.get('/recipients/:id/history', getRecipientHistory);
router.post('/recipients/:id/revoke-sessions', revokeAllRecipientSessions);
router.get('/sessions', listActiveSessions);
router.get('/sessions/stream', streamActiveSessions);
router.post('/sessions/revoke-all', revokeAllSharedSessions);
router.post('/sessions/:sessionId/revoke', revokeSharedSession);
router.get('/audit-logs', getAuditLogs);

// Owner Login Sessions, Access Restrictions & Security Alerts
router.get('/owner-sessions', listOwnerSessions);
router.post('/owner-sessions/revoke-others', revokeOtherOwnerSessions);
router.post('/owner-sessions/:sessionId/revoke', revokeOwnerSession);

router.get('/restrictions', listAccessRestrictions);
router.post('/restrictions/block', blockAccess);
router.post('/restrictions/:id/unblock', unblockAccess);

router.get('/security/overview', listSecurityOverview);
router.post('/security/incidents/:id/dismiss', dismissSecurityIncident);
router.put('/security/preferences', updateSecurityPreferences);

export default router;
