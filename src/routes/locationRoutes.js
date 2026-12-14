import { Router } from 'express';
import {
  getLocations,
  createLocation,
  updateLocation,
  deleteLocation,
} from '../controllers/locationController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

router.get('/', requireAuth, getLocations);
router.post('/', requireAuth, requireRole('admin'), createLocation);
router.put('/:id', requireAuth, requireRole('admin'), updateLocation);
router.delete('/:id', requireAuth, requireRole('admin'), deleteLocation);

export default router;

