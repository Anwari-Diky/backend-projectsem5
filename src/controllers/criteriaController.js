import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/criteria
 * Returns all criteria with total weight validation and associated scale guides.
 */
export const getCriteria = async (req, res, next) => {
  try {
    const [criteriaRows] = await pool.query(
      `SELECT id, criterion_key, name, description, attribute_type, input_type, 
              weight, sort_order, is_active, created_at, updated_at
       FROM criteria
       ORDER BY sort_order ASC, id ASC`
    );

    // Fetch all scale guides
    const [guideRows] = await pool.query(
      `SELECT id, criterion_id, score, label, description
       FROM assessment_scale_guides
       ORDER BY criterion_id ASC, score ASC`
    );

    // Group guides by criterion_id
    const guidesByCriterion = {};
    for (const guide of guideRows) {
      if (!guidesByCriterion[guide.criterion_id]) {
        guidesByCriterion[guide.criterion_id] = [];
      }
      guidesByCriterion[guide.criterion_id].push(guide);
    }

    // Calculate total weight and attach guides
    let totalWeight = 0;
    const items = criteriaRows.map((c) => {
      const numWeight = parseFloat(c.weight);
      totalWeight += numWeight;
      return {
        ...c,
        weight: numWeight,
        scale_guides: guidesByCriterion[c.id] || [],
      };
    });

    const roundedTotal = Math.round(totalWeight * 100000) / 100000;
    const isValidTotal = Math.abs(roundedTotal - 1.0) < 0.0001;

    res.status(200).json({
      data: {
        items,
        totalWeight: roundedTotal,
        isValidTotal,
        message: isValidTotal
          ? 'Total bobot kriteria valid (tepat 1,00 / 100%)'
          : `Total bobot tidak valid: ${roundedTotal} (harus tepat 1,00)`,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/criteria/weights (Admin only)
 * Batch update criteria weights with atomic validation: total must be EXACTLY 1.00.
 */
export const updateBatchWeights = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const { weights } = req.body;

    if (!Array.isArray(weights) || weights.length === 0) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Daftar pembaruan bobot kriteria wajib disertakan dalam bentuk array',
          details: [],
        },
      });
    }

    // Validate individual weights and compute sum
    let totalWeight = 0;
    const updates = [];

    for (const item of weights) {
      const id = parseInt(item.id, 10);
      const weight = parseFloat(item.weight);

      if (Number.isNaN(id) || Number.isNaN(weight) || weight < 0) {
        return res.status(400).json({
          error: {
            code: 'INVALID_WEIGHT',
            message: `Nilai bobot untuk kriteria ID ${item.id} tidak valid (harus angka desimal non-negatif)`,
            details: [],
          },
        });
      }

      totalWeight += weight;
      updates.push({ id, weight });
    }

    // Check sum precision: must equal 1.00 (tolerance 0.0001)
    const roundedTotal = Math.round(totalWeight * 100000) / 100000;
    if (Math.abs(roundedTotal - 1.0) >= 0.0001) {
      return res.status(400).json({
        error: {
          code: 'INVALID_TOTAL_WEIGHT',
          message: `Total bobot kriteria harus berjumlah tepat 1,00 (100%). Total yang dimasukkan: ${roundedTotal}`,
          details: [
            {
              currentSum: roundedTotal,
              expectedSum: 1.0,
              difference: Math.round((roundedTotal - 1.0) * 100000) / 100000,
            },
          ],
        },
      });
    }

    // Execute batch update in atomic transaction
    await connection.beginTransaction();

    for (const update of updates) {
      await connection.query('UPDATE criteria SET weight = ? WHERE id = ?', [update.weight, update.id]);
    }

    await connection.commit();

    await logActivity({
      actorId: req.user.id,
      actionKey: 'criteria.weights_updated',
      entityType: 'criteria',
      summary: `Memperbarui bobot kriteria SAW (Total: ${roundedTotal})`,
      metadata: { updates, totalWeight: roundedTotal },
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        totalWeight: roundedTotal,
        updatedCount: updates.length,
        message: 'Bobot kriteria berhasil diperbarui dan divalidasi berjumlah tepat 1,00',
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
 * PUT /api/v1/criteria/:id (Admin only)
 * Updates single criterion metadata.
 */
export const updateCriterion = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { name, description, attribute_type, sort_order, is_active } = req.body;

    const [rows] = await pool.query('SELECT * FROM criteria WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'CRITERION_NOT_FOUND', message: 'Kriteria tidak ditemukan', details: [] },
      });
    }

    const current = rows[0];

    if (attribute_type && !['benefit', 'cost'].includes(attribute_type)) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: "Tipe atribut harus 'benefit' atau 'cost'", details: [] },
      });
    }

    await pool.query(
      `UPDATE criteria SET
        name = ?, description = ?, attribute_type = ?, sort_order = ?, is_active = ?
       WHERE id = ?`,
      [
        name ? name.trim() : current.name,
        description !== undefined ? (description ? description.trim() : null) : current.description,
        attribute_type || current.attribute_type,
        sort_order !== undefined ? parseInt(sort_order, 10) : current.sort_order,
        is_active !== undefined ? (is_active ? 1 : 0) : current.is_active,
        id,
      ]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'criteria.updated',
      entityType: 'criteria',
      entityId: id,
      summary: `Memperbarui informasi kriteria ${current.criterion_key}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id,
        message: `Kriteria ${current.criterion_key} berhasil diperbarui`,
      },
    });
  } catch (error) {
    next(error);
  }
};
