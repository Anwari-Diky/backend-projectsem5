import { Router } from 'express';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
} from '../controllers/notificationController.js';
import { requireAuth } from '../middlewares/authMiddleware.js';

const router = Router();

// Get notifications for current user
router.get('/', requireAuth, getNotifications);

// Mark single notification as read
router.patch('/:id/read', requireAuth, markAsRead);

// Mark all as read
router.patch('/read-all', requireAuth, markAllAsRead);

export default router;
