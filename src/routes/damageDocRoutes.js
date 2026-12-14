import { Router } from 'express';
import { deleteDoc, getAllDamageDocs, uploadDoc } from '../controllers/damageDocController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';
import { uploadDamageDoc } from '../middlewares/uploadMiddleware.js';

const router = Router();

// GET all damage documentation across all devices (with search and filters)
router.get('/', requireAuth, getAllDamageDocs);

// Direct POST upload for damage documentation with device_id in body
router.post(
  '/',
  requireAuth,
  requireRole('admin', 'teknisi'),
  uploadDamageDoc.single('photo'),
  uploadDoc
);

// DELETE damage documentation (admin only)
router.delete('/:id', requireAuth, requireRole('admin'), deleteDoc);

export default router;
