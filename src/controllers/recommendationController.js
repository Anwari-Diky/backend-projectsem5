import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/recommendations
 * List recommendations (saw_run_results) with filters and device details.
 * Accessible by: Admin, Pimpinan, Teknisi.
 */
export const getRecommendations = async (req, res, next) => {
  try {
    const {
      period_id,
      saw_run_id,
      decision_status,
      priority_band,
      q,
    } = req.query;

    const whereClauses = [];
    const params = [];

    if (saw_run_id) {
      whereClauses.push('srr.saw_run_id = ?');
      params.push(parseInt(saw_run_id, 10));
    } else if (period_id) {
      whereClauses.push('sr.period_id = ?');
      params.push(parseInt(period_id, 10));
    }

    if (decision_status) {
      whereClauses.push('srr.decision_status = ?');
      params.push(decision_status);
    }

    if (priority_band) {
      whereClauses.push('srr.priority_band = ?');
      params.push(priority_band);
    }

    if (q) {
      whereClauses.push('(d.code LIKE ? OR d.name LIKE ?)');
      params.push(`%${q.trim()}%`, `%${q.trim()}%`);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    const [rows] = await pool.query(
      `SELECT 
        srr.id, srr.saw_run_id, srr.device_id, srr.assessment_id,
        srr.preference_value, srr.rank_position, srr.priority_band,
        srr.normalized_values, srr.recommendation, srr.recommendation_reason,
        srr.decision_status, srr.decision_by, srr.decision_at, srr.decision_note,
        srr.created_at,
        d.code as device_code, d.name as device_name, d.brand, d.model,
        d.condition_status, d.operational_status,
        c.name as category_name,
        l.name as location_name,
        du.full_name as decision_by_name,
        sr.run_at,
        ap.id as period_id, ap.name as period_name
       FROM saw_run_results srr
       JOIN saw_runs sr ON srr.saw_run_id = sr.id
       JOIN assessment_periods ap ON sr.period_id = ap.id
       JOIN peripheral_devices d ON srr.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       LEFT JOIN users du ON srr.decision_by = du.id
       ${whereSql}
       ORDER BY sr.run_at DESC, srr.rank_position ASC, d.code ASC`,
      params
    );

    // Format scores
    const items = rows.map((r) => ({
      ...r,
      preference_value: parseFloat(r.preference_value),
      display_score: Math.round(parseFloat(r.preference_value) * 100) / 100,
      normalized_values:
        typeof r.normalized_values === 'string'
          ? JSON.parse(r.normalized_values)
          : r.normalized_values,
    }));

    res.status(200).json({ data: items });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/recommendations/:id
 * Retrieve a specific recommendation result with raw assessment scores.
 */
export const getRecommendationById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);

    const [rows] = await pool.query(
      `SELECT 
        srr.id, srr.saw_run_id, srr.device_id, srr.assessment_id,
        srr.preference_value, srr.rank_position, srr.priority_band,
        srr.normalized_values, srr.recommendation, srr.recommendation_reason,
        srr.decision_status, srr.decision_by, srr.decision_at, srr.decision_note,
        srr.created_at,
        d.code as device_code, d.name as device_name, d.brand, d.model,
        d.condition_status, d.operational_status,
        c.name as category_name,
        l.name as location_name,
        du.full_name as decision_by_name,
        sr.run_at,
        ap.id as period_id, ap.name as period_name
       FROM saw_run_results srr
       JOIN saw_runs sr ON srr.saw_run_id = sr.id
       JOIN assessment_periods ap ON sr.period_id = ap.id
       JOIN peripheral_devices d ON srr.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       LEFT JOIN users du ON srr.decision_by = du.id
       WHERE srr.id = ? LIMIT 1`,
      [id]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Rekomendasi tidak ditemukan', details: [] },
      });
    }

    const rec = rows[0];
    rec.preference_value = parseFloat(rec.preference_value);
    rec.display_score = Math.round(rec.preference_value * 100) / 100;
    if (typeof rec.normalized_values === 'string') {
      try {
        rec.normalized_values = JSON.parse(rec.normalized_values);
      } catch (e) {
        // keep as is
      }
    }

    // Fetch assessment scores
    const [scoreRows] = await pool.query(
      `SELECT s.criterion_id, s.numeric_value, crit.criterion_key, crit.name as criterion_name
       FROM assessment_scores s
       JOIN criteria crit ON s.criterion_id = crit.id
       WHERE s.assessment_id = ?`,
      [rec.assessment_id]
    );

    const scoresMap = {};
    for (const s of scoreRows) {
      scoresMap[s.criterion_key] = parseFloat(s.numeric_value);
    }
    rec.raw_scores = scoresMap;

    res.status(200).json({ data: rec });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/recommendations/:id/decision
 * Record decision made by leadership (Pimpinan).
 * Allowed roles: Pimpinan (and Admin for process coordination).
 */
export const decideRecommendation = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    const id = parseInt(req.params.id, 10);
    const {
      decision_status,
      decision_note,
      create_follow_up = true,
      action_type, // 'repair' | 'upgrade' | 'replacement' | 'maintenance' | 'inspection'
      handler_id,
      estimated_cost,
    } = req.body;

    // Validate decision status
    const validStatuses = ['approved', 'rejected', 'deferred'];
    if (!validStatuses.includes(decision_status)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_STATUS',
          message: 'Status keputusan harus salah satu dari: approved, rejected, deferred',
          details: [],
        },
      });
    }

    // Check existing recommendation
    const [existing] = await connection.query(
      `SELECT srr.*, d.code as device_code, d.name as device_name, a.damage_notes,
              ap.name as period_name
       FROM saw_run_results srr
       JOIN peripheral_devices d ON srr.device_id = d.id
       JOIN assessments a ON srr.assessment_id = a.id
       JOIN saw_runs sr ON srr.saw_run_id = sr.id
       JOIN assessment_periods ap ON sr.period_id = ap.id
       WHERE srr.id = ? LIMIT 1`,
      [id]
    );

    if (existing.length === 0) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Rekomendasi tidak ditemukan', details: [] },
      });
    }

    const rec = existing[0];

    await connection.beginTransaction();

    // 1. Update decision in saw_run_results
    await connection.query(
      `UPDATE saw_run_results SET
        decision_status = ?,
        decision_by = ?,
        decision_at = NOW(),
        decision_note = ?
       WHERE id = ?`,
      [decision_status, req.user.id, decision_note ? decision_note.trim() : null, id]
    );

    let followUpId = null;

    // 2. If decision is 'approved' and follow-up requested, create repair_history entry
    if (decision_status === 'approved' && create_follow_up) {
      // Determine action type based on recommendation text if not explicitly provided
      let determinedAction = action_type;
      if (!determinedAction) {
        if (rec.recommendation.toLowerCase().includes('upgrade')) {
          determinedAction = 'upgrade';
        } else if (rec.recommendation.toLowerCase().includes('perbaiki')) {
          determinedAction = 'repair';
        } else if (rec.recommendation.toLowerCase().includes('pemeriksaan')) {
          determinedAction = 'inspection';
        } else {
          determinedAction = 'maintenance';
        }
      }

      // Fetch estimated cost from raw assessment if not supplied
      let estCost = parseFloat(estimated_cost);
      if (Number.isNaN(estCost) || estCost < 0) {
        const [c4Score] = await connection.query(
          `SELECT s.numeric_value
           FROM assessment_scores s
           JOIN criteria c ON s.criterion_id = c.id
           WHERE s.assessment_id = ? AND c.criterion_key = 'C4' LIMIT 1`,
          [rec.assessment_id]
        );
        estCost = c4Score.length > 0 ? parseFloat(c4Score[0].numeric_value) : 0;
      }

      const problemDesc = `[Hasil Rekomendasi SAW] ${rec.recommendation}. Alasan: ${rec.recommendation_reason}${
        decision_note ? ` — Catatan Pimpinan: ${decision_note.trim()}` : ''
      }`;

      const [historyResult] = await connection.query(
        `INSERT INTO repair_history 
          (device_id, assessment_id, action_type, problem_description, estimated_cost, status, handler_id, opened_at, created_by)
         VALUES (?, ?, ?, ?, ?, 'planned', ?, NOW(), ?)`,
        [
          rec.device_id,
          rec.assessment_id,
          determinedAction,
          problemDesc,
          estCost,
          handler_id ? parseInt(handler_id, 10) : null,
          req.user.id,
        ]
      );

      followUpId = historyResult.insertId;

      // Update device operational status to 'dalam_perbaikan' if repair or upgrade
      if (determinedAction === 'repair' || determinedAction === 'upgrade') {
        await connection.query(
          `UPDATE peripheral_devices SET operational_status = 'dalam_perbaikan' WHERE id = ?`,
          [rec.device_id]
        );
      }

      // Notify technicians and admin
      const [techUsers] = await connection.query(
        "SELECT id FROM users WHERE role IN ('teknisi', 'admin') AND is_active = 1"
      );

      for (const t of techUsers) {
        await connection.query(
          `INSERT INTO notifications (user_id, device_id, notification_type, title, message, target_url)
           VALUES (?, ?, 'follow_up_assigned', 'Tindak Lanjut Disetujui Pimpinan', ?, ?)`,
          [
            t.id,
            rec.device_id,
            `Pimpinan telah menyetujui rekomendasi untuk ${rec.device_code} (${rec.device_name}). Tugas tindak lanjut #${followUpId} telah dijadwalkan.`,
            `/repair-history`,
          ]
        );
      }
    }

    await connection.commit();

    // 3. Log Activity
    await logActivity({
      actorId: req.user.id,
      actionKey: 'recommendation.decision',
      entityType: 'saw_run_result',
      entityId: id,
      summary: `Pimpinan ${req.user.full_name} menetapkan keputusan "${decision_status.toUpperCase()}" untuk ${rec.device_code}`,
      metadata: {
        device_id: rec.device_id,
        device_code: rec.device_code,
        decision_status,
        follow_up_created: !!followUpId,
        follow_up_id: followUpId,
      },
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id,
        device_code: rec.device_code,
        decision_status,
        decision_note,
        decision_at: new Date(),
        follow_up_id: followUpId,
        message: `Keputusan berhasil disimpan dengan status: ${decision_status}`,
      },
    });
  } catch (error) {
    await connection.rollback();
    next(error);
  } finally {
    connection.release();
  }
};
