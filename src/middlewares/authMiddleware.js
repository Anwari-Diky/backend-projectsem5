import { verifyToken } from '../utils/token.js';
import { pool } from '../config/db.js';

/**
 * Middleware to require valid JWT authentication.
 */
export const requireAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Autentikasi diperlukan: Token tidak ditemukan atau format tidak valid',
          details: [],
        },
      });
    }

    const token = authHeader.substring(7).trim();
    let decoded;
    try {
      decoded = verifyToken(token);
    } catch (jwtErr) {
      return res.status(401).json({
        error: {
          code: 'INVALID_TOKEN',
          message: 'Sesi telah kedaluwarsa atau token tidak valid. Silakan login kembali.',
          details: [],
        },
      });
    }

    // Verify user exists and remains active in the database
    const [rows] = await pool.query(
      'SELECT id, username, email, full_name, role, is_active FROM users WHERE id = ? LIMIT 1',
      [decoded.id]
    );

    if (!rows || rows.length === 0) {
      return res.status(401).json({
        error: {
          code: 'USER_NOT_FOUND',
          message: 'Pengguna yang terkait dengan token ini tidak ditemukan',
          details: [],
        },
      });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({
        error: {
          code: 'ACCOUNT_INACTIVE',
          message: 'Akun Anda telah dinonaktifkan. Silakan hubungi Administrator.',
          details: [],
        },
      });
    }

    // Attach user to request object
    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      full_name: user.full_name,
      role: user.role,
    };

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Middleware factory for Role-Based Access Control (RBAC).
 *
 * @param  {...string} allowedRoles - Allowed roles, e.g. ('admin', 'pimpinan').
 */
export const requireRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Autentikasi diperlukan sebelum memeriksa otorisasi peran',
          details: [],
        },
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Akses ditolak: Peran '${req.user.role}' tidak memiliki izin untuk tindakan ini`,
          details: [
            {
              requiredRoles: allowedRoles,
              currentRole: req.user.role,
            },
          ],
        },
      });
    }

    next();
  };
};
