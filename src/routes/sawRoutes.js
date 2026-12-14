import { Router } from 'express';
import {
  createSawRun,
  getSawRuns,
  getSawRunById,
} from '../controllers/sawController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// Execute SAW run (Admin only)
router.post('/', requireAuth, requireRole('admin'), createSawRun);

// List historical runs (Admin, Pimpinan, Teknisi)
router.get('/', requireAuth, getSawRuns);

// View specific run results and decision matrix (Admin, Pimpinan, Teknisi)
router.get('/:id', requireAuth, getSawRunById);

export default router;
