import { Router } from 'express';
import { getScaleGuides, updateScaleGuide } from '../controllers/scaleGuideController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// Retrieve rubrics (accessible by all roles including teknisi as guide)
router.get('/', requireAuth, getScaleGuides);

// Update rubric descriptions (Admin only)
router.put('/:id', requireAuth, requireRole('admin'), updateScaleGuide);

export default router;
