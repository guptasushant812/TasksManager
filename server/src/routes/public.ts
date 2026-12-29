import { Router } from 'express';
import {
  exchangePublicLinkToken,
  getPublicLinkSession,
  getPublicLinkTasks,
  getPublicStatus,
  heartbeatPublicLinkSession,
  logoutPublicLinkSession,
  markPublicSessionInactive,
} from '../controllers/publicController';
import {
  verifyAccessPin,
  getRecipientSession,
  recordDashboardVisit,
  getSharedTasks,
  heartbeatRecipientSession,
  logoutRecipient,
  markRecipientSessionInactive,
} from '../controllers/recipientAuthController';

const router = Router();

router.get('/status/:token', getPublicStatus);
router.post('/links/exchange', exchangePublicLinkToken);
router.get('/links/session', getPublicLinkSession);
router.get('/links/tasks', getPublicLinkTasks);
router.post('/links/logout', logoutPublicLinkSession);
router.post('/links/heartbeat', heartbeatPublicLinkSession);
router.post('/links/inactive', markPublicSessionInactive);

router.post('/recipient/verify-pin', verifyAccessPin);
router.get('/recipient/session', getRecipientSession);
router.post('/recipient/visit', recordDashboardVisit);
router.get('/recipient/tasks', getSharedTasks);
router.post('/recipient/logout', logoutRecipient);
router.post('/recipient/heartbeat', heartbeatRecipientSession);
router.post('/recipient/inactive', markRecipientSessionInactive);

export default router;
