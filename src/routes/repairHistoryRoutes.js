import { Router } from 'express';
import {
  getRepairHistory,
  getRepairHistoryById,
  createRepairHistory,
  updateRepairHistory,
  deleteRepairHistory,
} from '../controllers/repairHistoryController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// List repair history (Admin, Pimpinan, Teknisi)
router.get('/', requireAuth, getRepairHistory);

// Get single record
router.get('/:id', requireAuth, getRepairHistoryById);

// Create record (Admin & Teknisi)
router.post('/', requireAuth, requireRole('admin', 'teknisi'), createRepairHistory);

// Update progress & status (Admin & Teknisi)
router.patch('/:id', requireAuth, requireRole('admin', 'teknisi'), updateRepairHistory);

// Delete record (Admin only)
router.delete('/:id', requireAuth, requireRole('admin'), deleteRepairHistory);

export default router;
