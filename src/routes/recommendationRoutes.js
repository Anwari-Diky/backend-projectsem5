import { Router } from 'express';
import {
  getRecommendations,
  getRecommendationById,
  decideRecommendation,
} from '../controllers/recommendationController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// List recommendations (Admin, Pimpinan, Teknisi)
router.get('/', requireAuth, getRecommendations);

// Get single recommendation details
router.get('/:id', requireAuth, getRecommendationById);

// Submit decision (Pimpinan and Admin)
router.post('/:id/decision', requireAuth, requireRole('pimpinan', 'admin'), decideRecommendation);

export default router;
