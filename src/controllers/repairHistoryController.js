import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/repair-history
 * List repair and upgrade history items with device and handler details.
 */
export const getRepairHistory = async (req, res, next) => {
  try {
    const { device_id, status, action_type, handler_id, q } = req.query;

    const whereClauses = [];
    const params = [];

    if (device_id) {
      whereClauses.push('rh.device_id = ?');
      params.push(parseInt(device_id, 10));
    }

    if (status) {
      whereClauses.push('rh.status = ?');
      params.push(status);
    }

    if (action_type) {
      whereClauses.push('rh.action_type = ?');
      params.push(action_type);
    }

    if (handler_id) {
      whereClauses.push('rh.handler_id = ?');
      params.push(parseInt(handler_id, 10));
    }

    if (q) {
      whereClauses.push('(d.code LIKE ? OR d.name LIKE ? OR rh.problem_description LIKE ?)');
      params.push(`%${q.trim()}%`, `%${q.trim()}%`, `%${q.trim()}%`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const [rows] = await pool.query(
      `SELECT 
        rh.id, rh.device_id, rh.assessment_id, rh.action_type, rh.problem_description,
        rh.action_taken, rh.estimated_cost, rh.actual_cost, rh.status, rh.handler_id,
        rh.opened_at, rh.completed_at, rh.created_by, rh.created_at,
        d.code as device_code, d.name as device_name, d.brand, d.model,
        d.condition_status, d.operational_status,
        c.name as category_name,
        l.name as location_name,
        u_handler.full_name as handler_name,
        u_creator.full_name as creator_name
       FROM repair_history rh
       JOIN peripheral_devices d ON rh.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       LEFT JOIN users u_handler ON rh.handler_id = u_handler.id
       LEFT JOIN users u_creator ON rh.created_by = u_creator.id
       ${whereSql}
       ORDER BY rh.opened_at DESC, rh.id DESC`,
      params
    );

    const formatted = rows.map((r) => ({
      ...r,
      estimated_cost: parseFloat(r.estimated_cost) || 0,
      actual_cost: r.actual_cost !== null ? parseFloat(r.actual_cost) : null,
    }));

    res.status(200).json({ data: formatted });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/repair-history/:id
 */
export const getRepairHistoryById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);

    const [rows] = await pool.query(
      `SELECT 
        rh.id, rh.device_id, rh.assessment_id, rh.action_type, rh.problem_description,
        rh.action_taken, rh.estimated_cost, rh.actual_cost, rh.status, rh.handler_id,
        rh.opened_at, rh.completed_at, rh.created_by, rh.created_at,
        d.code as device_code, d.name as device_name, d.brand, d.model,
        d.condition_status, d.operational_status,
        c.name as category_name,
        l.name as location_name,
        u_handler.full_name as handler_name,
        u_creator.full_name as creator_name
       FROM repair_history rh
       JOIN peripheral_devices d ON rh.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       LEFT JOIN users u_handler ON rh.handler_id = u_handler.id
       LEFT JOIN users u_creator ON rh.created_by = u_creator.id
       WHERE rh.id = ? LIMIT 1`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Riwayat perbaikan tidak ditemukan', details: [] },
      });
    }

    const item = rows[0];
    item.estimated_cost = parseFloat(item.estimated_cost) || 0;
    item.actual_cost = item.actual_cost !== null ? parseFloat(item.actual_cost) : null;

    res.status(200).json({ data: item });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/repair-history (Admin & Teknisi)
 * Manually create a repair/upgrade/maintenance record.
 */
export const createRepairHistory = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const {
      device_id,
      assessment_id = null,
      action_type = 'repair',
      problem_description,
      estimated_cost = 0,
      status = 'planned',
      handler_id = null,
      opened_at = new Date(),
    } = req.body;

    if (!device_id) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Perangkat (device_id) wajib dipilih', details: [] },
      });
    }

    if (!problem_description || problem_description.trim() === '') {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Deskripsi permasalahan wajib diisi', details: [] },
      });
    }

    const validActions = ['inspection', 'repair', 'upgrade', 'replacement', 'maintenance'];
    if (!validActions.includes(action_type)) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Jenis tindakan (action_type) tidak valid', details: [] },
      });
    }

    await connection.beginTransaction();

    const [result] = await connection.query(
      `INSERT INTO repair_history 
        (device_id, assessment_id, action_type, problem_description, estimated_cost, status, handler_id, opened_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        device_id,
        assessment_id,
        action_type,
        problem_description.trim(),
        parseFloat(estimated_cost) || 0,
        status,
        handler_id ? parseInt(handler_id, 10) : null,
        opened_at,
        req.user.id,
      ]
    );

    const historyId = result.insertId;

    // Update device operational status if repairing
    if (action_type === 'repair' || action_type === 'upgrade') {
      await connection.query(
        `UPDATE peripheral_devices SET operational_status = 'dalam_perbaikan' WHERE id = ?`,
        [device_id]
      );
    }

    await connection.commit();

    await logActivity({
      actorId: req.user.id,
      actionKey: 'repair_history.created',
      entityType: 'repair_history',
      entityId: historyId,
      summary: `Membuat tugas tindak lanjut ${action_type} untuk perangkat ID ${device_id}`,
      ipAddress: req.ip,
    });

    res.status(201).json({
      data: {
        id: historyId,
        device_id,
        action_type,
        status,
        message: 'Tindak lanjut perbaikan/upgrade berhasil dicatat',
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

/**
 * PATCH /api/v1/repair-history/:id (Admin & Teknisi)
 * Update progress: action taken, actual cost, status, or completion.
 */
export const updateRepairHistory = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const id = parseInt(req.params.id, 10);
    const {
      status,
      action_taken,
      actual_cost,
      handler_id,
      completed_at,
      update_device_condition, // boolean: whether to set device condition to 'baik' on completion
      new_condition_status, // e.g. 'baik' | 'rusak_ringan'
    } = req.body;

    const [existing] = await connection.query(
      'SELECT rh.*, d.code as device_code FROM repair_history rh JOIN peripheral_devices d ON rh.device_id = d.id WHERE rh.id = ? LIMIT 1',
      [id]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Tugas tindak lanjut tidak ditemukan', details: [] },
      });
    }

    const current = existing[0];
    const newStatus = status || current.status;
    const isNowCompleted = newStatus === 'completed' && current.status !== 'completed';
    const completionTimestamp = isNowCompleted
      ? completed_at || new Date()
      : current.completed_at;

    await connection.beginTransaction();

    await connection.query(
      `UPDATE repair_history SET
        status = ?,
        action_taken = COALESCE(?, action_taken),
        actual_cost = COALESCE(?, actual_cost),
        handler_id = COALESCE(?, handler_id),
        completed_at = ?
       WHERE id = ?`,
      [
        newStatus,
        action_taken !== undefined ? action_taken.trim() : null,
        actual_cost !== undefined ? parseFloat(actual_cost) : null,
        handler_id !== undefined ? (handler_id ? parseInt(handler_id, 10) : null) : null,
        completionTimestamp,
        id,
      ]
    );

    // If marked as completed and requested, update device condition & operational status
    if (newStatus === 'completed') {
      const nextCondition = new_condition_status || 'baik';
      await connection.query(
        `UPDATE peripheral_devices SET
          condition_status = ?,
          operational_status = 'aktif'
         WHERE id = ?`,
        [nextCondition, current.device_id]
      );
    } else if (newStatus === 'in_progress') {
      await connection.query(
        `UPDATE peripheral_devices SET operational_status = 'dalam_perbaikan' WHERE id = ?`,
        [current.device_id]
      );
    }

    await connection.commit();

    await logActivity({
      actorId: req.user.id,
      actionKey: 'repair_history.updated',
      entityType: 'repair_history',
      entityId: id,
      summary: `Memperbarui status tindak lanjut ${current.device_code} menjadi "${newStatus}"`,
      metadata: {
        status: newStatus,
        actual_cost: actual_cost !== undefined ? parseFloat(actual_cost) : current.actual_cost,
        device_id: current.device_id,
      },
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id,
        device_id: current.device_id,
        status: newStatus,
        completed_at: completionTimestamp,
        message: 'Progress tindak lanjut berhasil diperbarui',
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};

/**
 * DELETE /api/v1/repair-history/:id (Admin only)
 */
export const deleteRepairHistory = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);

    const [result] = await pool.query('DELETE FROM repair_history WHERE id = ?', [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Tugas tindak lanjut tidak ditemukan', details: [] },
      });
    }

    await logActivity({
      actorId: req.user.id,
      actionKey: 'repair_history.deleted',
      entityType: 'repair_history',
      entityId: id,
      summary: `Menghapus riwayat tindak lanjut ID ${id}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: { id, message: 'Riwayat tindak lanjut berhasil dihapus' },
    });
  } catch (error) {
    next(error);
  }
};
