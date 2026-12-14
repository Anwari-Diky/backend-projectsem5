import { Router } from 'express';
import {
  getConditions,
  createCondition,
  updateCondition,
  deleteCondition,
} from '../controllers/conditionController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

router.get('/', requireAuth, getConditions);
router.post('/', requireAuth, requireRole('admin'), createCondition);
router.put('/:id', requireAuth, requireRole('admin'), updateCondition);
router.delete('/:id', requireAuth, requireRole('admin'), deleteCondition);

export default router;
