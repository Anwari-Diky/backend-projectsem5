/**
 * Rate Limiting Middleware for Brute-Force & Denial of Service Protection
 * Conforming to SOT/PRD.md Section 10
 */

import { config } from '../config/env.js';

const hitStore = new Map();

/**
 * Creates a rate limiting middleware.
 * @param {Object} options
 * @param {number} options.windowMs - Time window in milliseconds (default: 15 minutes)
 * @param {number} options.max - Maximum requests allowed per window (default: 15)
 * @param {string} options.message - Error message when limit is exceeded
 */
export const createRateLimiter = ({
  windowMs = 15 * 60 * 1000,
  max = 15,
  message = 'Terlalu banyak permintaan atau percobaan login. Silakan coba kembali setelah beberapa saat.',
} = {}) => {
  return (req, res, next) => {
    // Generate identifier key from client IP or X-Forwarded-For
    const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown-ip';
    const key = `${req.baseUrl}${req.path}:${clientIp}`;

    const now = Date.now();
    let record = hitStore.get(key);

    if (!record || now > record.resetTime) {
      record = {
        count: 1,
        resetTime: now + windowMs,
      };
      hitStore.set(key, record);
    } else {
      record.count += 1;
    }

    const remaining = Math.max(0, max - record.count);
    const retryAfterSeconds = Math.ceil((record.resetTime - now) / 1000);

    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', remaining);
    res.setHeader('X-RateLimit-Reset', Math.ceil(record.resetTime / 1000));

    if (record.count > max) {
      res.setHeader('Retry-After', retryAfterSeconds);
      return res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message,
          details: [
            {
              field: 'ip',
              message: `Batas percobaan (${max} kali per ${Math.round(windowMs / 60000)} menit) terlampaui. Coba lagi dalam ${retryAfterSeconds} detik.`,
            },
          ],
        },
      });
    }

    next();
  };
};

/**
 * Pre-configured limiter for login endpoint:
 * Maximum failed/repeated login requests within windowMs per IP.
 */
export const loginRateLimiter = (req, res, next) => {
  const limiter = createRateLimiter({
    windowMs: config.rateLimit?.loginWindowMs || 15 * 60 * 1000,
    max: config.rateLimit?.loginMax || 25,
    message: 'Terlalu banyak percobaan login yang gagal. Akun/IP dibatasi sementara demi keamanan. Silakan coba lagi nanti.',
  });
  return limiter(req, res, next);
};

/**
 * Reset memory store (useful for automated testing)
 */
export const resetRateLimiterStore = () => {
  hitStore.clear();
};

// Periodic garbage collection every 10 minutes to prevent memory leaks in production
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, record] of hitStore.entries()) {
    if (now > record.resetTime) {
      hitStore.delete(key);
    }
  }
}, 10 * 60 * 1000);

// Prevent cleanup interval from blocking process shutdown
if (cleanupTimer.unref) {
  cleanupTimer.unref();
}
