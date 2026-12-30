import { Router } from 'express';
import {
  getSettings,
  updateSettings,
  regenerateToken,
  verifyMasterPassword,
  updateMasterPassword,
  getPasswordStatus,
  lockSession,
  recordSessionPresence,
} from '../controllers/settingsController';

const router = Router();

router.get('/', getSettings);
router.patch('/', updateSettings);
router.get('/password-status', getPasswordStatus);
router.post('/regenerate-token', regenerateToken);
router.post('/verify-password', verifyMasterPassword);
router.post('/update-password', updateMasterPassword);
router.post('/session/lock', lockSession);
router.post('/session/presence', recordSessionPresence);

export default router;
