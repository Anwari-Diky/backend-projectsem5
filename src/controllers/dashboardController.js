import { pool } from '../config/db.js';

/**
 * GET /api/v1/dashboard/stats
 * Aggregates high-level laboratory indicators, SAW summaries, and decision statuses.
 * Accessible by: Admin, Pimpinan, Teknisi.
 */
export const getDashboardStats = async (req, res, next) => {
  try {
    // 1. Devices summary
    const [devTotal] = await pool.query('SELECT COUNT(*) as total FROM peripheral_devices');
    const [docTotal] = await pool.query('SELECT COUNT(*) as total FROM damage_documentation');
    const [devConditions] = await pool.query(
      `SELECT condition_status, COUNT(*) as count 
       FROM peripheral_devices 
       GROUP BY condition_status`
    );
    const [devOperational] = await pool.query(
      `SELECT operational_status, COUNT(*) as count 
       FROM peripheral_devices 
       GROUP BY operational_status`
    );
    const [devCategories] = await pool.query(
      `SELECT c.id, c.name, COUNT(d.id) as device_count
       FROM device_categories c
       LEFT JOIN peripheral_devices d ON c.id = d.category_id
       GROUP BY c.id`
    );

    // 2. Active Period & Assessment progress
    const [activePeriodRows] = await pool.query(
      'SELECT id, name, start_date, end_date FROM assessment_periods WHERE is_active = 1 LIMIT 1'
    );
    const activePeriod = activePeriodRows[0] || null;

    let assessmentStats = { total_submitted: 0, total_draft: 0 };
    let latestSawStats = null;
    let recommendationStats = { pending: 0, approved: 0, rejected: 0, deferred: 0 };

    if (activePeriod) {
      const [assRows] = await pool.query(
        `SELECT status, COUNT(*) as count 
         FROM assessments 
         WHERE period_id = ? 
         GROUP BY status`,
        [activePeriod.id]
      );
      for (const a of assRows) {
        if (a.status === 'submitted' || a.status === 'assessed') {
          assessmentStats.total_submitted += a.count;
        } else if (a.status === 'draft') {
          assessmentStats.total_draft += a.count;
        }
      }

      // Latest SAW run for active period
      const [latestRunRows] = await pool.query(
        `SELECT id, run_at 
         FROM saw_runs 
         WHERE period_id = ? 
         ORDER BY run_at DESC, id DESC LIMIT 1`,
        [activePeriod.id]
      );

      if (latestRunRows.length > 0) {
        const runId = latestRunRows[0].id;
        const [bandRows] = await pool.query(
          `SELECT priority_band, COUNT(*) as count 
           FROM saw_run_results 
           WHERE saw_run_id = ? 
           GROUP BY priority_band`,
          [runId]
        );

        const [upgradeRows] = await pool.query(
          `SELECT COUNT(*) as count 
           FROM saw_run_results 
           WHERE saw_run_id = ? AND recommendation LIKE '%Upgrade%'`,
          [runId]
        );

        const [decRows] = await pool.query(
          `SELECT decision_status, COUNT(*) as count 
           FROM saw_run_results 
           WHERE saw_run_id = ? 
           GROUP BY decision_status`,
          [runId]
        );

        const bandMap = { Tinggi: 0, Sedang: 0, Rendah: 0 };
        for (const b of bandRows) {
          bandMap[b.priority_band] = b.count;
        }

        const decMap = { pending: 0, approved: 0, rejected: 0, deferred: 0 };
        for (const d of decRows) {
          decMap[d.decision_status] = d.count;
        }
        recommendationStats = decMap;

        latestSawStats = {
          run_id: runId,
          run_at: latestRunRows[0].run_at,
          priority_bands: bandMap,
          upgrade_candidates: upgradeRows[0]?.count || 0,
        };
      }
    }

    // 3. Repair history summary & Cost aggregation
    const [repairStatusRows] = await pool.query(
      `SELECT status, COUNT(*) as count 
       FROM repair_history 
       GROUP BY status`
    );
    const repairStatusMap = { planned: 0, in_progress: 0, completed: 0, cancelled: 0 };
    for (const r of repairStatusRows) {
      repairStatusMap[r.status] = r.count;
    }

    const [costRows] = await pool.query(
      `SELECT 
        SUM(estimated_cost) as total_estimated_cost,
        SUM(actual_cost) as total_actual_cost
       FROM repair_history`
    );

    // 4. Recent activity logs (5 latest items)
    const [recentLogs] = await pool.query(
      `SELECT 
        al.id, al.action_key, al.entity_type, al.entity_id, al.summary, al.created_at,
        u.full_name as actor_name, u.role as actor_role
       FROM activity_logs al
       LEFT JOIN users u ON al.actor_id = u.id
       ORDER BY al.created_at DESC LIMIT 6`
    );

    // Format condition map
    const conditionMap = { baik: 0, rusak_ringan: 0, rusak_berat: 0 };
    for (const c of devConditions) {
      conditionMap[c.condition_status] = c.count;
    }

    const operationalMap = { aktif: 0, dalam_perbaikan: 0, tidak_aktif: 0 };
    for (const o of devOperational) {
      operationalMap[o.operational_status] = o.count;
    }

    res.status(200).json({
      data: {
        devices: {
          total: devTotal[0]?.total || 0,
          conditions: conditionMap,
          operational: operationalMap,
          categories: devCategories,
        },
        damage_docs: {
          total: docTotal[0]?.total || 0,
        },
        period: activePeriod,
        assessments: assessmentStats,
        latest_saw_run: latestSawStats,
        recommendations: recommendationStats,
        repairs: {
          counts: repairStatusMap,
          total_estimated_cost: parseFloat(costRows[0]?.total_estimated_cost) || 0,
          total_actual_cost: parseFloat(costRows[0]?.total_actual_cost) || 0,
        },
        recent_activities: recentLogs,
      },
    });
  } catch (error) {
    next(error);
  }
};
