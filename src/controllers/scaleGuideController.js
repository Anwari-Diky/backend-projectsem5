import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/assessment-scales
 * Returns all rubrics and scale guides grouped by criterion.
 */
export const getScaleGuides = async (req, res, next) => {
  try {
    const { criterion_id } = req.query;
    const whereClause = criterion_id ? 'WHERE g.criterion_id = ?' : '';
    const params = criterion_id ? [parseInt(criterion_id, 10)] : [];

    const [rows] = await pool.query(
      `SELECT g.id, g.criterion_id, g.score, g.label, g.description,
              c.criterion_key, c.name as criterion_name, c.attribute_type, c.input_type
       FROM assessment_scale_guides g
       JOIN criteria c ON g.criterion_id = c.id
       ${whereClause}
       ORDER BY c.sort_order ASC, g.score ASC`,
      params
    );

    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/assessment-scales/:id (Admin only)
 * Updates operational rubric description or label.
 */
export const updateScaleGuide = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { label, description } = req.body;

    const [rows] = await pool.query('SELECT * FROM assessment_scale_guides WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'GUIDE_NOT_FOUND', message: 'Panduan skala tidak ditemukan', details: [] },
      });
    }

    const current = rows[0];

    await pool.query(
      `UPDATE assessment_scale_guides SET
        label = ?, description = ?
       WHERE id = ?`,
      [
        label ? label.trim() : current.label,
        description ? description.trim() : current.description,
        id,
      ]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'scale_guide.updated',
      entityType: 'assessment_scale_guide',
      entityId: id,
      summary: `Memperbarui deskripsi rubrik skor ${current.score}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id,
        message: 'Rubrik panduan skala penilaian berhasil diperbarui',
      },
    });
  } catch (error) {
    next(error);
  }
};
