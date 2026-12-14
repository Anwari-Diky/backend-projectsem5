import { Router } from 'express';
import {
  getPeriods,
  getActivePeriod,
  createPeriod,
  activatePeriod,
} from '../controllers/periodController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// Period listings
router.get('/', requireAuth, getPeriods);
router.get('/active', requireAuth, getActivePeriod);

// Period mutations (Admin only)
router.post('/', requireAuth, requireRole('admin'), createPeriod);
router.patch('/:id/activate', requireAuth, requireRole('admin'), activatePeriod);

export default router;
