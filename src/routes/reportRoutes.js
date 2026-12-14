import { Router } from 'express';
import { getReportData, exportReportCsv } from '../controllers/reportController.js';
import { requireAuth, requireRole } from '../middlewares/authMiddleware.js';

const router = Router();

// Retrieve report data (Admin and Pimpinan)
router.get('/data', requireAuth, requireRole('admin', 'pimpinan'), getReportData);

// Download report as CSV (Admin and Pimpinan)
router.get('/export/csv', requireAuth, requireRole('admin', 'pimpinan'), exportReportCsv);

export default router;
