import { Router } from 'express';
import {
  getAssessments,
  getAssessmentById,
  saveAssessment,
} from '../controllers/assessmentController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// List assessments (admin, pimpinan, teknisi)
router.get('/', requireAuth, getAssessments);

// Get single assessment details
router.get('/:id', requireAuth, getAssessmentById);

// Create or update assessment scores (Admin & Teknisi only)
router.post('/', requireAuth, requireRole('admin', 'teknisi'), saveAssessment);

export default router;
