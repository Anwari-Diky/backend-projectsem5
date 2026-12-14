import { Router } from 'express';
import {
  getDevices,
  getDeviceById,
  createDevice,
  updateDevice,
  updateDeviceCondition,
  deleteDevice,
  importDevicesFromExcel,
} from '../controllers/deviceController.js';
import { uploadDoc, getDocsByDevice } from '../controllers/damageDocController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';
import { uploadDamageDoc, uploadDeviceImport } from '../middlewares/uploadMiddleware.js';

const router = Router();

// Device Listing & Detail (Admin, Pimpinan, Teknisi)
router.get('/', requireAuth, getDevices);

// Bulk Import from Excel/CSV Template (Admin only) - placed before /:id
router.post(
  '/import',
  requireAuth,
  requireRole('admin'),
  uploadDeviceImport.single('file'),
  importDevicesFromExcel
);

router.get('/:id', requireAuth, getDeviceById);

// Device Creation & Updates (Admin only)
router.post('/', requireAuth, requireRole('admin'), createDevice);
router.put('/:id', requireAuth, requireRole('admin'), updateDevice);
router.delete('/:id', requireAuth, requireRole('admin'), deleteDevice);

// Condition Status Updates (Admin & Teknisi per PRD matrix)
router.patch('/:id/condition', requireAuth, requireRole('admin', 'teknisi'), updateDeviceCondition);

// Damage Documentation Sub-routes (Admin & Teknisi upload; all authenticated roles view)
router.get('/:id/damage-documentation', requireAuth, getDocsByDevice);
router.post(
  '/:id/damage-documentation',
  requireAuth,
  requireRole('admin', 'teknisi'),
  uploadDamageDoc.single('photo'),
  uploadDoc
);

export default router;
