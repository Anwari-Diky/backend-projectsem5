import app from './app.js';
import { config } from './config/env.js';
import { pool } from './config/db.js';

const server = app.listen(config.port, () => {
  console.log(`[SPK-Backend] Server running in ${config.env} mode on http://localhost:${config.port}`);
  console.log(`[SPK-Backend] Allowed CORS origins: ${config.cors.allowedOrigins.join(', ')}`);
});

const gracefulShutdown = async (signal) => {
  console.log(`\n[SPK-Backend] Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    try {
      await pool.end();
      console.log('[SPK-Backend] Database pool closed.');
      process.exit(0);
    } catch (err) {
      console.error('[SPK-Backend] Error closing database pool:', err.message);
      process.exit(1);
    }
  });
};

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

export default server;
