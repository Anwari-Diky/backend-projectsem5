import { Router } from 'express';
import { getActivityLogs } from '../controllers/activityLogController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// Retrieve activity logs (Admin and Pimpinan per PRD Section 4)
router.get('/', requireAuth, requireRole('admin', 'pimpinan'), getActivityLogs);

export default router;
