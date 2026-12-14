import { Router } from 'express';
import { getCriteria, updateBatchWeights, updateCriterion } from '../controllers/criteriaController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// Retrieve all criteria (accessible by admin, pimpinan, teknisi)
router.get('/', requireAuth, getCriteria);

// Batch update weights (Admin only, strictly validates sum = 1.00)
router.put('/weights', requireAuth, requireRole('admin'), updateBatchWeights);

// Update single criterion metadata (Admin only)
router.put('/:id', requireAuth, requireRole('admin'), updateCriterion);

export default router;
