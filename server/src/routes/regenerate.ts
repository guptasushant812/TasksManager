import { Router } from 'express';
import { improveTaskRegenerate, applyTaskRegenerate } from '../controllers/regenerateController';

const router = Router();

router.post('/improve', improveTaskRegenerate);
router.post('/apply', applyTaskRegenerate);

export default router;
