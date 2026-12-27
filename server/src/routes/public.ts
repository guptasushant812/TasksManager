import { Router } from 'express';
import {
  exchangePublicLinkToken,
  getPublicLinkSession,
  getPublicLinkTasks,
  getPublicStatus,
  logoutPublicLinkSession,
  markPublicSessionInactive,
} from '../controllers/publicController';
import {
  verifyAccessPin,
  getRecipientSession,
  recordDashboardVisit,
  getSharedTasks,
  logoutRecipient,
} from '../controllers/recipientAuthController';

const router = Router();

router.get('/status/:token', getPublicStatus);
router.post('/links/exchange', exchangePublicLinkToken);
router.get('/links/session', getPublicLinkSession);
router.get('/links/tasks', getPublicLinkTasks);
router.post('/links/logout', logoutPublicLinkSession);
router.post('/links/inactive', markPublicSessionInactive);

router.post('/recipient/verify-pin', verifyAccessPin);
router.get('/recipient/session', getRecipientSession);
router.post('/recipient/visit', recordDashboardVisit);
router.get('/recipient/tasks', getSharedTasks);
router.post('/recipient/logout', logoutRecipient);

export default router;
