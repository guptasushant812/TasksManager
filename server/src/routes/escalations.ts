import { Router } from 'express';
import {
  getEscalationSettings,
  updateEscalationSettings,
  getTaskEscalationHistory,
} from '../controllers/escalationController';

const router = Router();

router.get('/', getEscalationSettings);
router.put('/', updateEscalationSettings);
router.get('/tasks/:taskId/history', getTaskEscalationHistory);

export default router;
