import { Router } from 'express';
import {
  login,
  logout,
  getMe,
  updateProfile,
} from '../controllers/authController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';
import { loginRateLimiter } from '../middlewares/rateLimiter.js';

const router = Router();

// Public routes (protected by brute-force rate limiter)
router.post('/login', loginRateLimiter, login);

// Protected routes (any valid role)
router.post('/logout', requireAuth, logout);
router.get('/me', requireAuth, getMe);
router.put('/profile', requireAuth, updateProfile);

// Role verification endpoints (for RBAC auditing and testing)
router.get('/verify-role/admin', requireAuth, requireRole('admin'), (req, res) => {
  res.status(200).json({
    data: {
      message: 'Akses diizinkan untuk Admin',
      role: req.user.role,
      scope: 'administrative_full',
    },
  });
});

router.get('/verify-role/pimpinan', requireAuth, requireRole('pimpinan', 'admin'), (req, res) => {
  res.status(200).json({
    data: {
      message: 'Akses diizinkan untuk Pimpinan / Eksekutif',
      role: req.user.role,
      scope: 'executive_decision',
    },
  });
});

router.get('/verify-role/teknisi', requireAuth, requireRole('teknisi', 'admin'), (req, res) => {
  res.status(200).json({
    data: {
      message: 'Akses diizinkan untuk Teknisi Lapangan',
      role: req.user.role,
      scope: 'inspection_assessment',
    },
  });
});

export default router;
