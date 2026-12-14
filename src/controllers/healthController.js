import { checkDatabaseConnection } from '../config/db.js';
import { config } from '../config/env.js';

export const getHealth = async (req, res, next) => {
  try {
    const dbCheck = await checkDatabaseConnection();

    const isHealthy = dbCheck.connected;
    const responsePayload = {
      status: isHealthy ? 'ok' : 'degraded',
      timestamp: new Date().toISOString(),
      environment: config.env,
      services: {
        api: {
          status: 'healthy',
          uptimeSeconds: Math.floor(process.uptime()),
        },
        database: {
          status: dbCheck.connected ? 'connected' : 'disconnected',
          message: dbCheck.message,
          ...(dbCheck.responseTimeMs !== undefined ? { responseTimeMs: dbCheck.responseTimeMs } : {}),
        },
      },
    };

    // Return 200 when fully operational, 503 when critical service (MySQL) is disconnected
    return res.status(isHealthy ? 200 : 503).json(responsePayload);
  } catch (error) {
    // Pass to centralized error handler without exposing secrets
    next(error);
  }
};
