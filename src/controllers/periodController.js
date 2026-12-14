import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/assessment-periods
 */
export const getPeriods = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT p.id, p.name, p.start_date, p.end_date, p.is_active, p.created_at,
              u.full_name as created_by_name,
              (SELECT COUNT(*) FROM assessments a WHERE a.period_id = p.id) as assessment_count
       FROM assessment_periods p
       LEFT JOIN users u ON p.created_by = u.id
       ORDER BY p.is_active DESC, p.start_date DESC`
    );

    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/assessment-periods/active
 */
export const getActivePeriod = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT id, name, start_date, end_date, is_active, created_at
       FROM assessment_periods
       WHERE is_active = 1
       LIMIT 1`
    );

    if (rows.length === 0) {
      return res.status(200).json({ data: null, message: 'Tidak ada periode penilaian aktif saat ini' });
    }

    res.status(200).json({ data: rows[0] });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/assessment-periods (Admin only)
 */
export const createPeriod = async (req, res, next) => {
  try {
    const { name, start_date, end_date, is_active = 0 } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Nama periode wajib diisi', details: [] },
      });
    }

    if (!start_date || !end_date) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Tanggal mulai dan tanggal selesai wajib diisi', details: [] },
      });
    }

    if (new Date(end_date) < new Date(start_date)) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai',
          details: [],
        },
      });
    }

    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();

      if (is_active) {
        // Deactivate all others
        await connection.query('UPDATE assessment_periods SET is_active = 0');
      }

      const [result] = await connection.query(
        `INSERT INTO assessment_periods (name, start_date, end_date, is_active, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [name.trim(), start_date, end_date, is_active ? 1 : 0, req.user.id]
      );

      const periodId = result.insertId;
      await connection.commit();

      await logActivity({
        actorId: req.user.id,
        actionKey: 'period.created',
        entityType: 'assessment_period',
        entityId: periodId,
        summary: `Membuat periode penilaian baru: ${name.trim()}`,
        ipAddress: req.ip,
      });

      res.status(201).json({
        data: {
          id: periodId,
          name: name.trim(),
          is_active: is_active ? 1 : 0,
          message: 'Periode penilaian berhasil dibuat',
        },
      });
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/assessment-periods/:id/activate (Admin only)
 */
export const activatePeriod = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const id = parseInt(req.params.id, 10);

    const [rows] = await connection.query('SELECT id, name FROM assessment_periods WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'PERIOD_NOT_FOUND', message: 'Periode penilaian tidak ditemukan', details: [] },
      });
    }

    await connection.beginTransaction();
    // Deactivate all
    await connection.query('UPDATE assessment_periods SET is_active = 0');
    // Activate targeted
    await connection.query('UPDATE assessment_periods SET is_active = 1 WHERE id = ?', [id]);
    await connection.commit();

    await logActivity({
      actorId: req.user.id,
      actionKey: 'period.activated',
      entityType: 'assessment_period',
      entityId: id,
      summary: `Mengaktifkan periode penilaian: ${rows[0].name}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id,
        name: rows[0].name,
        is_active: 1,
        message: `Periode '${rows[0].name}' sekarang aktif sebagai periode penilaian sistem`,
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};
