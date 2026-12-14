import { pool } from '../config/db.js';

/**
 * GET /api/v1/notifications
 * Get notifications for current user with unread count.
 */
export const getNotifications = async (req, res, next) => {
  try {
    const userId = req.user.id;

    const [rows] = await pool.query(
      `SELECT id, user_id, device_id, notification_type, title, message, target_url, read_at, created_at
       FROM notifications
       WHERE user_id = ?
       ORDER BY created_at DESC LIMIT 30`,
      [userId]
    );

    const [countRows] = await pool.query(
      'SELECT COUNT(*) as unread_count FROM notifications WHERE user_id = ? AND read_at IS NULL',
      [userId]
    );

    res.status(200).json({
      data: {
        items: rows,
        unread_count: countRows[0]?.unread_count || 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/notifications/:id/read
 * Mark a single notification as read.
 */
export const markAsRead = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const userId = req.user.id;

    await pool.query(
      'UPDATE notifications SET read_at = NOW() WHERE id = ? AND user_id = ?',
      [id, userId]
    );

    res.status(200).json({ data: { id, read_at: new Date() } });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/notifications/read-all
 * Mark all notifications for current user as read.
 */
export const markAllAsRead = async (req, res, next) => {
  try {
    const userId = req.user.id;

    await pool.query(
      'UPDATE notifications SET read_at = NOW() WHERE user_id = ? AND read_at IS NULL',
      [userId]
    );

    res.status(200).json({ data: { message: 'Semua notifikasi telah ditandai dibaca' } });
  } catch (error) {
    next(error);
  }
};
