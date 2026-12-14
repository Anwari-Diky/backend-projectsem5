import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/assessments
 * List assessments with device, period, technician details, and score summary.
 */
export const getAssessments = async (req, res, next) => {
  try {
    const { period_id, device_id, status } = req.query;

    const whereClauses = [];
    const params = [];

    if (period_id) {
      whereClauses.push('a.period_id = ?');
      params.push(parseInt(period_id, 10));
    }
    if (device_id) {
      whereClauses.push('a.device_id = ?');
      params.push(parseInt(device_id, 10));
    }
    if (status) {
      whereClauses.push('a.status = ?');
      params.push(status);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const [rows] = await pool.query(
      `SELECT 
        a.id, a.period_id, a.device_id, a.technician_id, a.assessment_date, 
        a.damage_notes, a.status, a.submitted_at, a.created_at, a.updated_at,
        d.code as device_code, d.name as device_name, d.condition_status,
        c.name as category_name,
        l.name as location_name,
        u.full_name as technician_name,
        p.name as period_name
       FROM assessments a
       JOIN peripheral_devices d ON a.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       LEFT JOIN users u ON a.technician_id = u.id
       JOIN assessment_periods p ON a.period_id = p.id
       ${whereSql}
       ORDER BY a.assessment_date DESC, a.id DESC`,
      params
    );

    // Fetch all scores for these assessments
    if (rows.length > 0) {
      const assessmentIds = rows.map((r) => r.id);
      const [scoreRows] = await pool.query(
        `SELECT s.assessment_id, s.criterion_id, s.numeric_value, s.notes,
                crit.criterion_key, crit.name as criterion_name, crit.attribute_type
         FROM assessment_scores s
         JOIN criteria crit ON s.criterion_id = crit.id
         WHERE s.assessment_id IN (?)`,
        [assessmentIds]
      );

      const scoresByAssessment = {};
      for (const s of scoreRows) {
        if (!scoresByAssessment[s.assessment_id]) {
          scoresByAssessment[s.assessment_id] = {};
        }
        scoresByAssessment[s.assessment_id][s.criterion_key] = {
          criterion_id: s.criterion_id,
          name: s.criterion_name,
          value: parseFloat(s.numeric_value),
          attribute_type: s.attribute_type,
          notes: s.notes,
        };
      }

      for (const row of rows) {
        row.scores = scoresByAssessment[row.id] || {};
      }
    }

    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/assessments/:id
 */
export const getAssessmentById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);

    const [rows] = await pool.query(
      `SELECT 
        a.id, a.period_id, a.device_id, a.technician_id, a.assessment_date, 
        a.damage_notes, a.status, a.submitted_at, a.created_at,
        d.code as device_code, d.name as device_name, d.brand, d.model,
        c.name as category_name, l.name as location_name,
        u.full_name as technician_name,
        p.name as period_name
       FROM assessments a
       JOIN peripheral_devices d ON a.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       JOIN users u ON a.technician_id = u.id
       JOIN assessment_periods p ON a.period_id = p.id
       WHERE a.id = ? LIMIT 1`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'ASSESSMENT_NOT_FOUND', message: 'Penilaian tidak ditemukan', details: [] },
      });
    }

    const assessment = rows[0];

    // Fetch scores with criteria info
    const [scoreRows] = await pool.query(
      `SELECT s.id, s.criterion_id, s.numeric_value, s.notes,
              crit.criterion_key, crit.name as criterion_name, crit.attribute_type, crit.input_type
       FROM assessment_scores s
       JOIN criteria crit ON s.criterion_id = crit.id
       WHERE s.assessment_id = ?
       ORDER BY crit.sort_order ASC`,
      [id]
    );

    assessment.scores = scoreRows.map((s) => ({
      ...s,
      numeric_value: parseFloat(s.numeric_value),
    }));

    res.status(200).json({ data: assessment });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/assessments (Admin & Teknisi)
 * Creates or updates an assessment and its criterion scores in an atomic transaction.
 */
export const saveAssessment = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const {
      id,
      device_id,
      period_id,
      assessment_date = new Date().toISOString().slice(0, 10),
      damage_notes,
      status = 'submitted',
      scores = [],
    } = req.body;

    if (!device_id) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Perangkat (device_id) wajib dipilih', details: [] },
      });
    }

    if (!period_id) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Periode penilaian wajib ditentukan', details: [] },
      });
    }

    // Verify active criteria
    const [critRows] = await connection.query('SELECT id, criterion_key, input_type FROM criteria WHERE is_active = 1');
    const critMap = {};
    for (const c of critRows) {
      critMap[c.id] = c;
    }

    // Validate scores
    for (const s of scores) {
      const crit = critMap[s.criterion_id];
      if (!crit) {
        return res.status(400).json({
          error: { code: 'INVALID_CRITERION', message: `Kriteria ID ${s.criterion_id} tidak valid`, details: [] },
        });
      }

      const val = parseFloat(s.numeric_value);
      if (Number.isNaN(val) || val < 0) {
        return res.status(400).json({
          error: { code: 'INVALID_SCORE', message: `Nilai kriteria ${crit.criterion_key} tidak valid`, details: [] },
        });
      }

      if (crit.input_type === 'scale_1_5' && (val < 1 || val > 5 || !Number.isInteger(val))) {
        return res.status(400).json({
          error: {
            code: 'INVALID_SCORE',
            message: `Nilai kriteria ${crit.criterion_key} harus berupa bilangan bulat 1 sampai 5`,
            details: [],
          },
        });
      }
    }

    await connection.beginTransaction();

    let assessmentId = id ? parseInt(id, 10) : null;
    const isSubmitted = status === 'submitted';
    const submittedAt = isSubmitted ? new Date() : null;

    if (assessmentId) {
      // Update existing
      await connection.query(
        `UPDATE assessments SET
          assessment_date = ?, damage_notes = ?, status = ?, submitted_at = COALESCE(submitted_at, ?)
         WHERE id = ?`,
        [assessment_date, damage_notes ? damage_notes.trim() : null, status, submittedAt, assessmentId]
      );
    } else {
      // Check if assessment already exists for device in this period
      const [existing] = await connection.query(
        'SELECT id FROM assessments WHERE device_id = ? AND period_id = ? LIMIT 1',
        [device_id, period_id]
      );

      if (existing.length > 0) {
        assessmentId = existing[0].id;
        await connection.query(
          `UPDATE assessments SET
            technician_id = ?, assessment_date = ?, damage_notes = ?, status = ?, submitted_at = COALESCE(submitted_at, ?)
           WHERE id = ?`,
          [req.user.id, assessment_date, damage_notes ? damage_notes.trim() : null, status, submittedAt, assessmentId]
        );
      } else {
        const [result] = await connection.query(
          `INSERT INTO assessments (period_id, device_id, technician_id, assessment_date, damage_notes, status, submitted_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [period_id, device_id, req.user.id, assessment_date, damage_notes ? damage_notes.trim() : null, status, submittedAt]
        );
        assessmentId = result.insertId;
      }
    }

    // Upsert scores
    for (const s of scores) {
      await connection.query(
        `INSERT INTO assessment_scores (assessment_id, criterion_id, numeric_value, notes)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE numeric_value = VALUES(numeric_value), notes = VALUES(notes)`,
        [assessmentId, s.criterion_id, parseFloat(s.numeric_value), s.notes ? s.notes.trim() : null]
      );
    }

    await connection.commit();

    await logActivity({
      actorId: req.user.id,
      actionKey: isSubmitted ? 'assessment.submitted' : 'assessment.saved',
      entityType: 'assessment',
      entityId: assessmentId,
      summary: `${isSubmitted ? 'Mengirim' : 'Menyimpan draft'} penilaian untuk perangkat ID ${device_id}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id: assessmentId,
        device_id,
        period_id,
        status,
        message: isSubmitted ? 'Penilaian berhasil dikirim dan siap untuk kalkulasi SAW' : 'Draft penilaian berhasil disimpan',
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};
