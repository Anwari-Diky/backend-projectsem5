import { pool } from '../config/db.js';

/**
 * GET /api/v1/activity-logs
 * Retrieves paginated audit logs.
 * Allowed roles: Admin (full logs), Pimpinan (audit view).
 */
export const getActivityLogs = async (req, res, next) => {
  try {
    const {
      page = 1,
      limit = 25,
      action_key,
      entity_type,
      actor_id,
      q,
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit, 10) || 25));
    const offset = (pageNum - 1) * limitNum;

    const whereClauses = [];
    const params = [];

    // Role filter: If Pimpinan, show only relevant logs (recommendations, saw runs, decisions)
    if (req.user.role === 'pimpinan') {
      whereClauses.push("(al.action_key LIKE 'saw.%' OR al.action_key LIKE 'recommendation.%' OR al.actor_id = ?)");
      params.push(req.user.id);
    }

    if (action_key) {
      whereClauses.push('al.action_key = ?');
      params.push(action_key);
    }

    if (entity_type) {
      whereClauses.push('al.entity_type = ?');
      params.push(entity_type);
    }

    if (actor_id) {
      whereClauses.push('al.actor_id = ?');
      params.push(parseInt(actor_id, 10));
    }

    if (q) {
      whereClauses.push('(al.summary LIKE ? OR u.full_name LIKE ?)');
      params.push(`%${q.trim()}%`, `%${q.trim()}%`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Total count
    const [countRows] = await pool.query(
      `SELECT COUNT(*) as total 
       FROM activity_logs al
       LEFT JOIN users u ON al.actor_id = u.id
       ${whereSql}`,
      params
    );
    const total = countRows[0]?.total || 0;

    // Fetch page rows
    const [rows] = await pool.query(
      `SELECT 
        al.id, al.actor_id, al.action_key, al.entity_type, al.entity_id,
        al.summary, al.metadata, al.ip_address, al.created_at,
        u.username as actor_username, u.full_name as actor_name, u.role as actor_role
       FROM activity_logs al
       LEFT JOIN users u ON al.actor_id = u.id
       ${whereSql}
       ORDER BY al.created_at DESC, al.id DESC
       LIMIT ? OFFSET ?`,
      [...params, limitNum, offset]
    );

    const formatted = rows.map((r) => ({
      ...r,
      metadata:
        typeof r.metadata === 'string'
          ? (() => {
              try {
                return JSON.parse(r.metadata);
              } catch (e) {
                return r.metadata;
              }
            })()
          : r.metadata,
    }));

    res.status(200).json({
      data: {
        items: formatted,
        pagination: {
          page: pageNum,
          limit: limitNum,
          total,
          totalPages: Math.ceil(total / limitNum),
        },
      },
    });
  } catch (error) {
    next(error);
  }
};
