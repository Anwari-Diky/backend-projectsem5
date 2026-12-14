import mysql from 'mysql2/promise';
import { config } from './env.js';

// Create MySQL connection pool
export const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  waitForConnections: true,
  connectionLimit: config.db.connectionLimit,
  queueLimit: 0,
  connectTimeout: config.db.connectTimeout,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0,
});

/**
 * Checks MySQL database connectivity safely without leaking credentials.
 * @returns {Promise<{ connected: boolean, message: string, responseTimeMs?: number }>}
 */
export const checkDatabaseConnection = async () => {
  const startTime = Date.now();
  let connection;
  try {
    // Acquire a connection from the pool and execute a simple ping query
    connection = await pool.getConnection();
    await connection.query('SELECT 1');
    const responseTimeMs = Date.now() - startTime;
    return {
      connected: true,
      message: 'Database connection operational',
      responseTimeMs,
    };
  } catch (error) {
    // Do NOT return credentials or raw stack trace
    let safeMessage = 'Database connection unavailable';
    if (error.code === 'ECONNREFUSED') {
      safeMessage = 'Database connection refused: MySQL service is not responding on specified port';
    } else if (error.code === 'ER_ACCESS_DENIED_ERROR') {
      safeMessage = 'Database authentication failed: Access denied for configured user';
    } else if (error.code === 'ER_BAD_DB_ERROR') {
      safeMessage = 'Database schema not found: Configured database does not exist';
    } else if (error.code === 'ETIMEDOUT') {
      safeMessage = 'Database connection timed out';
    }

    return {
      connected: false,
      message: safeMessage,
    };
  } finally {
    if (connection) {
      connection.release();
    }
  }
};
