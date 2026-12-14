import { Router } from 'express';
import { getDashboardStats } from '../controllers/dashboardController.js';
import { requireAuth } from '../middlewares/authMiddleware.js';

const router = Router();

// Aggregate dashboard stats (accessible by all authenticated roles)
router.get('/stats', requireAuth, getDashboardStats);

export default router;
