import { Router } from 'express';
import {
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  dismissNotification,
  clearAllNotifications,
} from '../controllers/notificationController';

const router = Router();

router.get('/', listNotifications);
router.patch('/:taskId/read', markNotificationRead);
router.post('/mark-all-read', markAllNotificationsRead);
router.post('/:taskId/dismiss', dismissNotification);
router.post('/clear-all', clearAllNotifications);

export default router;
