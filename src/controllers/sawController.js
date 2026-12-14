import { pool } from '../config/db.js';
import { computeSAW } from '../utils/sawEngine.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * POST /api/v1/saw-runs (Admin only)
 * Executes the complete SAW calculation for a given period.
 */
export const createSawRun = async (req, res, next) => {
  const connection = await pool.getConnection();
  try {
    let { period_id } = req.body;

    // If period_id not provided, find currently active period
    if (!period_id) {
      const [activePeriods] = await connection.query(
        'SELECT id, name FROM assessment_periods WHERE is_active = 1 LIMIT 1'
      );
      if (activePeriods.length === 0) {
        return res.status(400).json({
          error: {
            code: 'NO_ACTIVE_PERIOD',
            message: 'Tidak ada periode penilaian yang aktif saat ini. Tentukan period_id atau aktifkan satu periode.',
            details: [],
          },
        });
      }
      period_id = activePeriods[0].id;
    }

    // Verify period exists
    const [periodRows] = await connection.query(
      'SELECT id, name, is_active FROM assessment_periods WHERE id = ?',
      [period_id]
    );
    if (periodRows.length === 0) {
      return res.status(404).json({
        error: { code: 'PERIOD_NOT_FOUND', message: 'Periode penilaian tidak ditemukan', details: [] },
      });
    }
    const period = periodRows[0];

    // Load active criteria
    const [critRows] = await connection.query(
      'SELECT id, criterion_key, name, attribute_type, weight FROM criteria WHERE is_active = 1 ORDER BY sort_order ASC'
    );
    if (critRows.length === 0) {
      return res.status(400).json({
        error: { code: 'NO_CRITERIA', message: 'Tidak ada kriteria aktif dalam sistem', details: [] },
      });
    }

    // Check weights sum
    const totalWeight = critRows.reduce((sum, c) => sum + parseFloat(c.weight), 0);
    const roundedWeight = Math.round(totalWeight * 100000) / 100000;
    if (Math.abs(roundedWeight - 1.0) >= 0.0001) {
      return res.status(400).json({
        error: {
          code: 'INVALID_WEIGHT_SUM',
          message: `Total bobot kriteria harus tepat 1,00 sebelum kalkulasi SAW dapat dijalankan (total saat ini: ${roundedWeight}).`,
          details: [],
        },
      });
    }

    const criteria = critRows.map((c) => ({
      key: c.criterion_key,
      name: c.name,
      type: c.attribute_type,
      weight: parseFloat(c.weight),
    }));

    // Fetch submitted or assessed assessments for this period
    const [assessmentRows] = await connection.query(
      `SELECT a.id as assessment_id, a.device_id, d.code as device_code, d.name as device_name
       FROM assessments a
       JOIN peripheral_devices d ON a.device_id = d.id
       WHERE a.period_id = ? AND a.status IN ('submitted', 'assessed')`,
      [period_id]
    );

    if (assessmentRows.length === 0) {
      return res.status(400).json({
        error: {
          code: 'NO_SUBMITTED_ASSESSMENTS',
          message: `Tidak ada data penilaian berstatus 'submitted' pada periode "${period.name}". Pastikan teknisi telah mengirimkan penilaian perangkat terlebih dahulu.`,
          details: [],
        },
      });
    }

    // Fetch scores for all these assessments
    const assessmentIds = assessmentRows.map((a) => a.assessment_id);
    const [scoreRows] = await connection.query(
      `SELECT s.assessment_id, crit.criterion_key, s.numeric_value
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
      scoresByAssessment[s.assessment_id][s.criterion_key] = parseFloat(s.numeric_value);
    }

    // Assemble alternatives
    const alternatives = [];
    for (const a of assessmentRows) {
      const rawScores = scoresByAssessment[a.assessment_id] || {};
      
      // Ensure all active criteria have numeric scores
      for (const c of criteria) {
        if (rawScores[c.key] === undefined || Number.isNaN(rawScores[c.key])) {
          return res.status(400).json({
            error: {
              code: 'INCOMPLETE_ASSESSMENT',
              message: `Perangkat ${a.device_code} (${a.device_name}) belum memiliki nilai untuk kriteria ${c.key} (${c.name}).`,
              details: [],
            },
          });
        }
      }

      alternatives.push({
        device_id: a.device_id,
        device_code: a.device_code,
        device_name: a.device_name,
        assessment_id: a.assessment_id,
        scores: rawScores,
      });
    }

    // Run pure SAW calculation engine
    const { results, criteriaSnapshot, weightsSnapshot } = computeSAW({
      criteria,
      alternatives,
    });

    // Save calculation run in atomic transaction
    await connection.beginTransaction();

    const [runInsert] = await connection.query(
      `INSERT INTO saw_runs (period_id, run_by, criteria_snapshot, weights_snapshot, status, run_at)
       VALUES (?, ?, ?, ?, 'completed', NOW())`,
      [
        period_id,
        req.user.id,
        JSON.stringify(criteriaSnapshot),
        JSON.stringify(weightsSnapshot),
      ]
    );

    const sawRunId = runInsert.insertId;

    // Insert results
    for (const r of results) {
      await connection.query(
        `INSERT INTO saw_run_results 
          (saw_run_id, device_id, assessment_id, preference_value, rank_position, priority_band, normalized_values, recommendation, recommendation_reason, decision_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          sawRunId,
          r.device_id,
          r.assessment_id,
          r.preference_value,
          r.rank_position,
          r.priority_band,
          JSON.stringify(r.normalized_values),
          r.recommendation,
          r.recommendation_reason,
        ]
      );
    }

    // Update assessment status to 'assessed'
    await connection.query(
      `UPDATE assessments SET status = 'assessed' WHERE id IN (?)`,
      [assessmentIds]
    );

    // Notify Pimpinan
    const [pimpinanUsers] = await connection.query(
      "SELECT id FROM users WHERE role = 'pimpinan' AND is_active = 1"
    );
    for (const p of pimpinanUsers) {
      await connection.query(
        `INSERT INTO notifications (user_id, notification_type, title, message, target_url)
         VALUES (?, 'saw_run_completed', 'Kalkulasi SAW Selesai', ?, ?)`,
        [
          p.id,
          `Kalkulasi SAW periode ${period.name} telah selesai dijalankan (${results.length} perangkat). Rekomendasi siap ditinjau.`,
          `/recommendations?run_id=${sawRunId}`,
        ]
      );
    }

    await connection.commit();

    // Audit log
    await logActivity({
      actorId: req.user.id,
      actionKey: 'saw.run.completed',
      entityType: 'saw_run',
      entityId: sawRunId,
      summary: `Menjalankan perhitungan SAW periode "${period.name}" untuk ${results.length} perangkat`,
      metadata: {
        period_id,
        period_name: period.name,
        device_count: results.length,
      },
      ipAddress: req.ip,
    });

    res.status(201).json({
      data: {
        id: sawRunId,
        period_id,
        period_name: period.name,
        run_at: new Date(),
        device_count: results.length,
        results,
        criteria_snapshot: criteriaSnapshot,
        weights_snapshot: weightsSnapshot,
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
 * GET /api/v1/saw-runs
 * List historical calculation runs.
 */
export const getSawRuns = async (req, res, next) => {
  try {
    const { period_id } = req.query;
    const params = [];
    let whereSql = '';

    if (period_id) {
      whereSql = 'WHERE sr.period_id = ?';
      params.push(parseInt(period_id, 10));
    }

    const [rows] = await pool.query(
      `SELECT 
        sr.id, sr.period_id, sr.run_by, sr.status, sr.run_at, sr.created_at,
        ap.name as period_name,
        u.full_name as run_by_name,
        COUNT(srr.id) as device_count,
        MAX(srr.preference_value) as max_score,
        MIN(srr.preference_value) as min_score
       FROM saw_runs sr
       JOIN assessment_periods ap ON sr.period_id = ap.id
       LEFT JOIN users u ON sr.run_by = u.id
       LEFT JOIN saw_run_results srr ON sr.id = srr.saw_run_id
       ${whereSql}
       GROUP BY sr.id
       ORDER BY sr.run_at DESC, sr.id DESC`,
      params
    );

    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/saw-runs/:id
 * Retrieve details of a specific SAW calculation run, including decision matrix and ranking.
 */
export const getSawRunById = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);

    const [runRows] = await pool.query(
      `SELECT 
        sr.id, sr.period_id, sr.run_by, sr.criteria_snapshot, sr.weights_snapshot, sr.status, sr.run_at, sr.created_at,
        ap.name as period_name,
        u.full_name as run_by_name
       FROM saw_runs sr
       JOIN assessment_periods ap ON sr.period_id = ap.id
       LEFT JOIN users u ON sr.run_by = u.id
       WHERE sr.id = ? LIMIT 1`,
      [id]
    );

    if (runRows.length === 0) {
      return res.status(404).json({
        error: { code: 'SAW_RUN_NOT_FOUND', message: 'Kalkulasi SAW tidak ditemukan', details: [] },
      });
    }

    const run = runRows[0];

    // Parse snapshots if returned as JSON strings
    if (typeof run.criteria_snapshot === 'string') {
      try {
        run.criteria_snapshot = JSON.parse(run.criteria_snapshot);
      } catch (e) {
        // keep as is
      }
    }
    if (typeof run.weights_snapshot === 'string') {
      try {
        run.weights_snapshot = JSON.parse(run.weights_snapshot);
      } catch (e) {
        // keep as is
      }
    }

    // Fetch calculation results
    const [resultsRows] = await pool.query(
      `SELECT 
        srr.id, srr.saw_run_id, srr.device_id, srr.assessment_id,
        srr.preference_value, srr.rank_position, srr.priority_band,
        srr.normalized_values, srr.recommendation, srr.recommendation_reason,
        srr.decision_status, srr.decision_by, srr.decision_at, srr.decision_note,
        d.code as device_code, d.name as device_name, d.brand, d.model,
        d.condition_status, d.operational_status,
        c.name as category_name,
        l.name as location_name,
        du.full_name as decision_by_name
       FROM saw_run_results srr
       JOIN peripheral_devices d ON srr.device_id = d.id
       LEFT JOIN device_categories c ON d.category_id = c.id
       LEFT JOIN locations l ON d.location_id = l.id
       LEFT JOIN users du ON srr.decision_by = du.id
       WHERE srr.saw_run_id = ?
       ORDER BY srr.rank_position ASC, d.code ASC`,
      [id]
    );

    // Fetch raw scores from assessment_scores for matrix display
    if (resultsRows.length > 0) {
      const assessmentIds = resultsRows.map((r) => r.assessment_id);
      const [scoreRows] = await pool.query(
        `SELECT s.assessment_id, crit.criterion_key, s.numeric_value
         FROM assessment_scores s
         JOIN criteria crit ON s.criterion_id = crit.id
         WHERE s.assessment_id IN (?)`,
        [assessmentIds]
      );

      const rawScoresByAssessment = {};
      for (const s of scoreRows) {
        if (!rawScoresByAssessment[s.assessment_id]) {
          rawScoresByAssessment[s.assessment_id] = {};
        }
        rawScoresByAssessment[s.assessment_id][s.criterion_key] = parseFloat(s.numeric_value);
      }

      for (const r of resultsRows) {
        r.raw_scores = rawScoresByAssessment[r.assessment_id] || {};
        r.preference_value = parseFloat(r.preference_value);
        r.display_score = Math.round(r.preference_value * 100) / 100;
        if (typeof r.normalized_values === 'string') {
          try {
            r.normalized_values = JSON.parse(r.normalized_values);
          } catch (e) {
            // keep as is
          }
        }
      }
    }

    run.results = resultsRows;

    res.status(200).json({ data: run });
  } catch (error) {
    next(error);
  }
};
