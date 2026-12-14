import { Router } from 'express';
import healthRoutes from './healthRoutes.js';
import authRoutes from './authRoutes.js';
import deviceRoutes from './deviceRoutes.js';
import categoryRoutes from './categoryRoutes.js';
import locationRoutes from './locationRoutes.js';
import conditionRoutes from './conditionRoutes.js';
import damageDocRoutes from './damageDocRoutes.js';
import criteriaRoutes from './criteriaRoutes.js';
import scaleGuideRoutes from './scaleGuideRoutes.js';
import periodRoutes from './periodRoutes.js';
import settingsRoutes from './settingsRoutes.js';
import assessmentRoutes from './assessmentRoutes.js';
import sawRoutes from './sawRoutes.js';
import recommendationRoutes from './recommendationRoutes.js';
import repairHistoryRoutes from './repairHistoryRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import dashboardRoutes from './dashboardRoutes.js';
import reportRoutes from './reportRoutes.js';
import activityLogRoutes from './activityLogRoutes.js';
import userRoutes from './userRoutes.js';

const apiRouter = Router();

// Phase 1: Health check endpoint
apiRouter.use('/health', healthRoutes);

// Phase 2: Authentication & RBAC endpoints
apiRouter.use('/auth', authRoutes);

// Phase 3: Device management, categories, locations, and damage documentation
apiRouter.use('/devices', deviceRoutes);
apiRouter.use('/device-categories', categoryRoutes);
apiRouter.use('/locations', locationRoutes);
apiRouter.use('/device-conditions', conditionRoutes);
apiRouter.use('/damage-documentation', damageDocRoutes);


// Phase 4: SAW Configuration (Criteria & weights, scale rubrics, periods, settings)
apiRouter.use('/criteria', criteriaRoutes);
apiRouter.use('/assessment-scales', scaleGuideRoutes);
apiRouter.use('/assessment-periods', periodRoutes);
apiRouter.use('/settings', settingsRoutes);

// Phase 5: Assessments & SAW Calculation Engine
apiRouter.use('/assessments', assessmentRoutes);
apiRouter.use('/saw-runs', sawRoutes);

// Phase 6: Recommendations, Leadership Decisions, Repair History & Follow-up
apiRouter.use('/recommendations', recommendationRoutes);
apiRouter.use('/repair-history', repairHistoryRoutes);
apiRouter.use('/notifications', notificationRoutes);

// Phase 7: Dashboard Statistics, Comprehensive Reports & Export, and Activity Logs
apiRouter.use('/dashboard', dashboardRoutes);
apiRouter.use('/reports', reportRoutes);
apiRouter.use('/activity-logs', activityLogRoutes);

// Phase 8: Administration & Users Management
apiRouter.use('/users', userRoutes);

export default apiRouter;

