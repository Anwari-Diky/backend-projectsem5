import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from backend directory first, fallback to root if not found
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const parseCorsOrigins = (rawOrigins) => {
  if (!rawOrigins) return ['http://localhost:5173'];
  return rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
};

export const config = {
  env: process.env.NODE_ENV || 'development',
  isProduction: process.env.NODE_ENV === 'production',
  port: parseInt(process.env.PORT || '5000', 10),
  cors: {
    allowedOrigins: parseCorsOrigins(process.env.CORS_ORIGIN),
  },
  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: parseInt(process.env.DB_PORT || '3306', 10),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'spk_periferal_lab',
    connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT || '10', 10),
    connectTimeout: 5000,
  },
  jwt: {
    secret: process.env.JWT_SECRET || 'dev_insecure_jwt_secret_change_in_production_key_2026',
    expiresIn: process.env.JWT_EXPIRES_IN || '8h',
  },
  upload: {
    dir: path.resolve(__dirname, '../../uploads'),
    maxSizeBytes: 5 * 1024 * 1024, // 5MB
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
  },
  rateLimit: {
    loginMax: parseInt(process.env.LOGIN_RATE_LIMIT_MAX || '25', 10),
    loginWindowMs: parseInt(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || String(15 * 60 * 1000), 10),
  },
  smtp: {
    host: (process.env.SMTP_HOST || '').trim(),
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: process.env.SMTP_PASS || '',
    from: (process.env.SMTP_FROM || process.env.SMTP_USER || 'noreply@spk-periferal.local').trim(),
  },
};
