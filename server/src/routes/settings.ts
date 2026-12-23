import { Router } from 'express';
import {
  getSettings,
  updateSettings,
  regenerateToken,
  verifyMasterPassword,
  updateMasterPassword,
  getPasswordStatus,
  lockSession,
} from '../controllers/settingsController';

const router = Router();

router.get('/', getSettings);
router.patch('/', updateSettings);
router.get('/password-status', getPasswordStatus);
router.post('/regenerate-token', regenerateToken);
router.post('/verify-password', verifyMasterPassword);
router.post('/update-password', updateMasterPassword);
router.post('/session/lock', lockSession);

export default router;
