import { pool } from '../config/db.js';
import { hashPassword } from '../utils/crypto.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * Controller for GET /api/v1/users (Admin only)
 * Safe retrieval of user accounts without exposing password hashes.
 */
export const getUsers = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit || '20', 10)));
    const offset = (page - 1) * limit;
    const search = (req.query.q || '').trim();
    const roleFilter = (req.query.role || '').trim();

    const conditions = [];
    const params = [];

    if (search) {
      conditions.push('(username LIKE ? OR full_name LIKE ? OR email LIKE ?)');
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }

    if (roleFilter && ['admin', 'pimpinan', 'teknisi'].includes(roleFilter)) {
      conditions.push('role = ?');
      params.push(roleFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    // Total count query
    const [countRows] = await pool.query(
      `SELECT COUNT(*) as total FROM users ${whereClause}`,
      params
    );
    const total = countRows[0]?.total || 0;

    // Items query with pagination (excluding password_hash)
    const [items] = await pool.query(
      `SELECT id, username, email, full_name, role, is_active, last_login_at, created_at, updated_at
       FROM users ${whereClause}
       ORDER BY id ASC
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.status(200).json({
      data: {
        items,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit) || 1,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller for PUT /api/v1/users/:id (Admin only)
 * Allows Admin to update any user's profile, role, status, and/or reset password.
 */
export const updateUser = async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (!targetId || Number.isNaN(targetId)) {
      return res.status(400).json({
        error: { code: 'INVALID_ID', message: 'ID pengguna tidak valid', details: [] },
      });
    }

    const [existingRows] = await pool.query(
      'SELECT id, username, email, full_name, role, is_active, password_hash FROM users WHERE id = ? LIMIT 1',
      [targetId]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        error: { code: 'USER_NOT_FOUND', message: 'Akun pengguna tidak ditemukan', details: [] },
      });
    }

    const currentUser = existingRows[0];
    const { full_name, username, email, role, is_active, new_password } = req.body;

    const trimmedName = (full_name !== undefined ? String(full_name) : currentUser.full_name).trim();
    const trimmedUsername = (username !== undefined ? String(username) : currentUser.username).trim();
    const trimmedEmail = (email !== undefined ? String(email) : currentUser.email).trim().toLowerCase();
    const targetRole = role !== undefined ? String(role).trim() : currentUser.role;
    const targetActive = is_active !== undefined ? (is_active ? 1 : 0) : currentUser.is_active;
    const trimmedPass = new_password ? String(new_password).trim() : '';

    const errors = [];
    if (!trimmedName || trimmedName.length < 2) {
      errors.push({ field: 'full_name', message: 'Nama lengkap minimal 2 karakter' });
    }
    if (!trimmedUsername || trimmedUsername.length < 3) {
      errors.push({ field: 'username', message: 'Nama pengguna minimal 3 karakter' });
    } else if (!/^[a-zA-Z0-9._ -]+$/.test(trimmedUsername)) {
      errors.push({ field: 'username', message: 'Nama pengguna hanya boleh mengandung huruf, angka, spasi, titik, strip, dan garis bawah' });
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.push({ field: 'email', message: 'Format alamat email tidak valid' });
    }
    if (!['admin', 'pimpinan', 'teknisi'].includes(targetRole)) {
      errors.push({ field: 'role', message: 'Peran harus salah satu dari: admin, pimpinan, teknisi' });
    }
    if (trimmedPass && trimmedPass.length < 6) {
      errors.push({ field: 'new_password', message: 'Kata sandi baru minimal 6 karakter' });
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Validasi data akun gagal', details: errors },
      });
    }

    // Check username uniqueness
    const [existingUser] = await pool.query(
      'SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1',
      [trimmedUsername, targetId]
    );
    if (existingUser.length > 0) {
      return res.status(409).json({
        error: {
          code: 'USERNAME_EXISTS',
          message: 'Nama pengguna sudah digunakan oleh akun lain',
          details: [{ field: 'username', message: 'Nama pengguna tidak tersedia' }],
        },
      });
    }

    // Check email uniqueness
    const [existingEmail] = await pool.query(
      'SELECT id FROM users WHERE email = ? AND id != ? LIMIT 1',
      [trimmedEmail, targetId]
    );
    if (existingEmail.length > 0) {
      return res.status(409).json({
        error: {
          code: 'EMAIL_EXISTS',
          message: 'Alamat email sudah digunakan oleh akun lain',
          details: [{ field: 'email', message: 'Email tidak tersedia' }],
        },
      });
    }

    // SOT/PRD.md Rule: Cannot deactivate or demote the last active admin
    if (currentUser.role === 'admin' && currentUser.is_active === 1 && (targetRole !== 'admin' || targetActive === 0)) {
      const [adminCount] = await pool.query(
        'SELECT COUNT(*) as count FROM users WHERE role = "admin" AND is_active = 1 AND id != ?',
        [targetId]
      );
      if ((adminCount[0]?.count || 0) < 1) {
        return res.status(400).json({
          error: {
            code: 'LAST_ADMIN_PROTECTED',
            message: 'Tidak dapat menonaktifkan atau mengubah peran akun Administrator terakhir dalam sistem.',
            details: [],
          },
        });
      }
    }

    let passwordUpdated = false;
    let finalHash = currentUser.password_hash;
    if (trimmedPass) {
      finalHash = await hashPassword(trimmedPass);
      passwordUpdated = true;
    }

    await pool.query(
      `UPDATE users 
       SET full_name = ?, username = ?, email = ?, role = ?, is_active = ?, password_hash = ?
       WHERE id = ?`,
      [trimmedName, trimmedUsername, trimmedEmail, targetRole, targetActive, finalHash, targetId]
    );

    // Audit log
    await logActivity({
      actorId: req.user.id,
      actionKey: passwordUpdated ? 'user.password_reset' : 'user.updated',
      entityType: 'user',
      entityId: targetId,
      summary: `Administrator ${req.user.username} memperbarui data akun ${trimmedUsername} (ID ${targetId})${passwordUpdated ? ' dan mereset kata sandi' : ''}.`,
      metadata: { target_id: targetId, username: trimmedUsername, role: targetRole, is_active: targetActive, password_reset: passwordUpdated },
      ipAddress: req.ip,
    });

    const [updatedRows] = await pool.query(
      'SELECT id, username, email, full_name, role, is_active, last_login_at, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
      [targetId]
    );

    return res.status(200).json({
      data: {
        user: updatedRows[0],
        message: 'Data akun pengguna berhasil diperbarui',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller for POST /api/v1/users (Admin only)
 * Creates a new user account.
 */
export const createUser = async (req, res, next) => {
  try {
    const { full_name, username, email, role, password } = req.body;

    const trimmedName = (full_name || '').trim();
    const trimmedUsername = (username || '').trim();
    const trimmedEmail = (email || '').trim().toLowerCase();
    const targetRole = (role || 'teknisi').trim();
    const trimmedPass = (password || '').trim();

    const errors = [];
    if (!trimmedName || trimmedName.length < 2) {
      errors.push({ field: 'full_name', message: 'Nama lengkap minimal 2 karakter' });
    }
    if (!trimmedUsername || trimmedUsername.length < 3) {
      errors.push({ field: 'username', message: 'Nama pengguna minimal 3 karakter' });
    } else if (!/^[a-zA-Z0-9._ -]+$/.test(trimmedUsername)) {
      errors.push({ field: 'username', message: 'Nama pengguna hanya boleh mengandung huruf, angka, spasi, titik, strip, dan garis bawah' });
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.push({ field: 'email', message: 'Format alamat email tidak valid' });
    }
    if (!['admin', 'pimpinan', 'teknisi'].includes(targetRole)) {
      errors.push({ field: 'role', message: 'Peran harus salah satu dari: admin, pimpinan, teknisi' });
    }
    if (!trimmedPass || trimmedPass.length < 6) {
      errors.push({ field: 'password', message: 'Kata sandi minimal 6 karakter' });
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Validasi data akun baru gagal', details: errors },
      });
    }

    // Check username uniqueness
    const [existingUser] = await pool.query('SELECT id FROM users WHERE username = ? LIMIT 1', [trimmedUsername]);
    if (existingUser.length > 0) {
      return res.status(409).json({
        error: {
          code: 'USERNAME_EXISTS',
          message: 'Nama pengguna sudah terdaftar',
          details: [{ field: 'username', message: 'Nama pengguna tidak tersedia' }],
        },
      });
    }

    // Check email uniqueness
    const [existingEmail] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [trimmedEmail]);
    if (existingEmail.length > 0) {
      return res.status(409).json({
        error: {
          code: 'EMAIL_EXISTS',
          message: 'Alamat email sudah terdaftar',
          details: [{ field: 'email', message: 'Email tidak tersedia' }],
        },
      });
    }

    const passwordHash = await hashPassword(trimmedPass);

    const [result] = await pool.query(
      `INSERT INTO users (full_name, username, email, password_hash, role, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`,
      [trimmedName, trimmedUsername, trimmedEmail, passwordHash, targetRole]
    );

    const newUserId = result.insertId;

    await logActivity({
      actorId: req.user.id,
      actionKey: 'user.created',
      entityType: 'user',
      entityId: newUserId,
      summary: `Administrator ${req.user.username} menambahkan akun baru: ${trimmedUsername} (${targetRole}).`,
      metadata: { target_id: newUserId, username: trimmedUsername, role: targetRole },
      ipAddress: req.ip,
    });

    const [createdRows] = await pool.query(
      'SELECT id, username, email, full_name, role, is_active, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
      [newUserId]
    );

    return res.status(201).json({
      data: {
        user: createdRows[0],
        message: 'Akun pengguna berhasil dibuat',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Controller for PATCH /api/v1/users/:id/status (Admin only)
 * Quick activate/deactivate endpoint with safety checks.
 */
export const toggleUserStatus = async (req, res, next) => {
  try {
    const targetId = parseInt(req.params.id, 10);
    if (!targetId || Number.isNaN(targetId)) {
      return res.status(400).json({
        error: { code: 'INVALID_ID', message: 'ID pengguna tidak valid', details: [] },
      });
    }

    const { is_active } = req.body;
    if (is_active === undefined) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Status is_active wajib ditentukan (0 atau 1)', details: [] },
      });
    }
    const newStatus = is_active ? 1 : 0;

    const [existingRows] = await pool.query(
      'SELECT id, username, email, full_name, role, is_active FROM users WHERE id = ? LIMIT 1',
      [targetId]
    );

    if (existingRows.length === 0) {
      return res.status(404).json({
        error: { code: 'USER_NOT_FOUND', message: 'Akun pengguna tidak ditemukan', details: [] },
      });
    }

    const currentUser = existingRows[0];

    // Cannot deactivate oneself
    if (req.user.id === targetId && newStatus === 0) {
      return res.status(400).json({
        error: {
          code: 'SELF_DEACTIVATION_FORBIDDEN',
          message: 'Anda tidak dapat menonaktifkan akun Anda sendiri saat sedang login.',
          details: [],
        },
      });
    }

    // Last admin protection
    if (currentUser.role === 'admin' && currentUser.is_active === 1 && newStatus === 0) {
      const [adminCount] = await pool.query(
        'SELECT COUNT(*) as count FROM users WHERE role = "admin" AND is_active = 1 AND id != ?',
        [targetId]
      );
      if ((adminCount[0]?.count || 0) < 1) {
        return res.status(400).json({
          error: {
            code: 'LAST_ADMIN_PROTECTED',
            message: 'Tidak dapat menonaktifkan akun Administrator terakhir dalam sistem.',
            details: [],
          },
        });
      }
    }

    await pool.query('UPDATE users SET is_active = ? WHERE id = ?', [newStatus, targetId]);

    const actionText = newStatus === 1 ? 'mengaktifkan kembali' : 'menonaktifkan';
    await logActivity({
      actorId: req.user.id,
      actionKey: newStatus === 1 ? 'user.activated' : 'user.deactivated',
      entityType: 'user',
      entityId: targetId,
      summary: `Administrator ${req.user.username} ${actionText} akun @${currentUser.username} (${currentUser.full_name}).`,
      metadata: { target_id: targetId, username: currentUser.username, is_active: newStatus },
      ipAddress: req.ip,
    });

    const [updatedRows] = await pool.query(
      'SELECT id, username, email, full_name, role, is_active, last_login_at, created_at, updated_at FROM users WHERE id = ? LIMIT 1',
      [targetId]
    );

    return res.status(200).json({
      data: {
        user: updatedRows[0],
        message: `Akun @${currentUser.username} berhasil ${newStatus === 1 ? 'diaktifkan kembali' : 'dinonaktifkan'}.`,
      },
    });
  } catch (error) {
    next(error);
  }
};
