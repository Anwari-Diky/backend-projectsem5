import { Router } from 'express';
import { getUsers, createUser, updateUser, toggleUserStatus } from '../controllers/userController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// PRD Section 4: Users management restricted to Admin only
router.get('/', requireAuth, requireRole('admin'), getUsers);
router.post('/', requireAuth, requireRole('admin'), createUser);
router.put('/:id', requireAuth, requireRole('admin'), updateUser);
router.patch('/:id/status', requireAuth, requireRole('admin'), toggleUserStatus);

export default router;
