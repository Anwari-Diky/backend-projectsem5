import { Router } from 'express';
import {
  getSettings,
  updateSetting,
  uploadAppLogo,
  uploadLoginBackground,
  getPublicBranding,
} from '../controllers/settingsController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';
import { uploadLogo, uploadLoginBg } from '../middlewares/uploadMiddleware.js';

const router = Router();

// Public route for login screen branding (No auth required)
router.get('/public-branding', getPublicBranding);

// Retrieve system settings (All authenticated users can read configuration)
router.get('/', requireAuth, getSettings);

// Update system setting (Admin only)
router.put('/:key', requireAuth, requireRole('admin'), updateSetting);

// Upload application branding logo (Admin only)
router.post('/logo', requireAuth, requireRole('admin'), uploadLogo.single('logo'), uploadAppLogo);

// Upload login page left panel background image (Admin only)
router.post('/login-bg', requireAuth, requireRole('admin'), uploadLoginBg.single('login_bg'), uploadLoginBackground);

export default router;
