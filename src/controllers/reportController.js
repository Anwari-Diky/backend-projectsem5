import { pool } from '../config/db.js';

// Helper to escape CSV cell
const escapeCsv = (val) => {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
};

/**
 * GET /api/v1/reports/data
 * Generates unified tabular report dataset based on type.
 */
export const getReportData = async (req, res, next) => {
  try {
    const {
      type = 'saw_ranking', // 'inventory' | 'saw_ranking' | 'decisions' | 'repairs'
      period_id,
      category_id,
      location_id,
      condition_status,
      saw_run_id,
    } = req.query;

    let items = [];
    let title = '';
    let columns = [];
    let summary = {};

    // Fetch real active users for official report signees (Teknisi, Pimpinan, Admin)
    const [roleUsers] = await pool.query(
      `SELECT id, full_name, email, role
       FROM users
       WHERE is_active = 1 AND role IN ('teknisi', 'pimpinan', 'admin')
       ORDER BY id ASC`
    );

    const pickUserByRole = (roleName) => {
      const currentMatch = roleUsers.find((u) => u.role === roleName && u.id === req.user?.id);
      return currentMatch || roleUsers.find((u) => u.role === roleName) || null;
    };

    const signees = {
      teknisi: pickUserByRole('teknisi'),
      pimpinan: pickUserByRole('pimpinan'),
      admin: pickUserByRole('admin'),
    };

    if (type === 'inventory') {
      title = 'Laporan Inventaris dan Kondisi Perangkat Periferal';
      columns = [
        { key: 'code', label: 'Kode Perangkat' },
        { key: 'name', label: 'Nama Perangkat' },
        { key: 'category_name', label: 'Kategori' },
        { key: 'location_name', label: 'Lokasi' },
        { key: 'brand_model', label: 'Merek / Model' },
        { key: 'condition_status', label: 'Kondisi Fisik' },
        { key: 'operational_status', label: 'Status Operasional' },
        { key: 'purchase_value', label: 'Nilai Perolehan (IDR)' },
      ];

      const where = [];
      const params = [];
      if (category_id) {
        where.push('d.category_id = ?');
        params.push(parseInt(category_id, 10));
      }
      if (location_id) {
        where.push('d.location_id = ?');
        params.push(parseInt(location_id, 10));
      }
      if (condition_status) {
        where.push('d.condition_status = ?');
        params.push(condition_status);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

      const [rows] = await pool.query(
        `SELECT 
          d.code, d.name, d.brand, d.model, d.condition_status, d.operational_status,
          d.purchase_value, d.acquisition_date,
          c.name as category_name,
          l.name as location_name
         FROM peripheral_devices d
         LEFT JOIN device_categories c ON d.category_id = c.id
         LEFT JOIN locations l ON d.location_id = l.id
         ${whereSql}
         ORDER BY d.code ASC`,
        params
      );

      items = rows.map((r) => ({
        ...r,
        brand_model: `${r.brand || '-'} ${r.model || ''}`.trim(),
        purchase_value: parseFloat(r.purchase_value) || 0,
      }));

      const categoryCounts = {};
      const conditionCounts = { baik: 0, perlu_perhatian: 0, rusak_ringan: 0, rusak_berat: 0, tidak_berfungsi: 0 };
      let totalValue = 0;

      for (const item of items) {
        totalValue += item.purchase_value;
        const cat = item.category_name || 'Lainnya';
        categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
        if (Object.prototype.hasOwnProperty.call(conditionCounts, item.condition_status)) {
          conditionCounts[item.condition_status] += 1;
        }
      }

      summary = {
        total_units: items.length,
        total_value: totalValue,
        by_condition: conditionCounts,
        by_category: Object.entries(categoryCounts).map(([name, count]) => ({ name, count })),
      };
    } else if (type === 'saw_ranking') {
      title = 'Laporan Hasil Perhitungan SAW dan Pemeringkatan Prioritas';
      columns = [
        { key: 'rank_position', label: 'Peringkat' },
        { key: 'device_code', label: 'Kode Perangkat' },
        { key: 'device_name', label: 'Nama Perangkat' },
        { key: 'category_name', label: 'Kategori' },
        { key: 'location_name', label: 'Lokasi' },
        { key: 'preference_value', label: 'Nilai Preferensi (V)' },
        { key: 'priority_band', label: 'Kategori Prioritas' },
        { key: 'recommendation', label: 'Rekomendasi Sistem' },
      ];

      let targetRun = null;
      if (saw_run_id) {
        const [runs] = await pool.query(
          `SELECT sr.id, sr.run_at, sr.criteria_snapshot, sr.weights_snapshot,
                  ap.name as period_name, u.full_name as run_by_name
           FROM saw_runs sr
           LEFT JOIN assessment_periods ap ON sr.period_id = ap.id
           LEFT JOIN users u ON sr.run_by = u.id
           WHERE sr.id = ? LIMIT 1`,
          [parseInt(saw_run_id, 10)]
        );
        if (runs.length > 0) targetRun = runs[0];
      } else {
        let runQuery = `
          SELECT sr.id, sr.run_at, sr.criteria_snapshot, sr.weights_snapshot,
                 ap.name as period_name, u.full_name as run_by_name
          FROM saw_runs sr
          LEFT JOIN assessment_periods ap ON sr.period_id = ap.id
          LEFT JOIN users u ON sr.run_by = u.id
        `;
        const runParams = [];
        if (period_id) {
          runQuery += ' WHERE sr.period_id = ?';
          runParams.push(parseInt(period_id, 10));
        }
        runQuery += ' ORDER BY sr.run_at DESC LIMIT 1';
        const [latest] = await pool.query(runQuery, runParams);
        if (latest.length > 0) targetRun = latest[0];
      }

      if (targetRun) {
        const [rows] = await pool.query(
          `SELECT 
            srr.rank_position, srr.preference_value, srr.priority_band,
            srr.recommendation, srr.recommendation_reason,
            d.code as device_code, d.name as device_name,
            c.name as category_name, l.name as location_name
           FROM saw_run_results srr
           JOIN peripheral_devices d ON srr.device_id = d.id
           LEFT JOIN device_categories c ON d.category_id = c.id
           LEFT JOIN locations l ON d.location_id = l.id
           WHERE srr.saw_run_id = ?
           ORDER BY srr.rank_position ASC, d.code ASC`,
          [targetRun.id]
        );

        items = rows.map((r) => ({
          ...r,
          preference_value: parseFloat(r.preference_value).toFixed(4),
        }));

        const parseJson = (val) => {
          if (!val) return null;
          if (typeof val === 'object') return val;
          try {
            return JSON.parse(val);
          } catch {
            return null;
          }
        };

        const bands = { Tinggi: 0, Sedang: 0, Rendah: 0 };
        let upgradeCandidates = 0;
        for (const it of items) {
          if (Object.prototype.hasOwnProperty.call(bands, it.priority_band)) {
            bands[it.priority_band] += 1;
          }
          if ((it.recommendation || '').toLowerCase().includes('upgrade')) {
            upgradeCandidates += 1;
          }
        }

        summary = {
          run_id: targetRun.id,
          run_at: targetRun.run_at,
          period_name: targetRun.period_name,
          run_by_name: targetRun.run_by_name,
          priority_bands: bands,
          upgrade_candidates: upgradeCandidates,
          criteria_snapshot: parseJson(targetRun.criteria_snapshot) || [],
          weights_snapshot: parseJson(targetRun.weights_snapshot) || {},
        };
      }
    } else if (type === 'decisions') {
      title = 'Laporan Keputusan Pimpinan atas Rekomendasi SAW';
      columns = [
        { key: 'rank_position', label: 'Peringkat' },
        { key: 'device_code', label: 'Kode Perangkat' },
        { key: 'device_name', label: 'Nama Perangkat' },
        { key: 'priority_band', label: 'Prioritas' },
        { key: 'recommendation', label: 'Rekomendasi Sistem' },
        { key: 'decision_status', label: 'Keputusan Pimpinan' },
        { key: 'decision_note', label: 'Arahan / Catatan' },
        { key: 'decision_by_name', label: 'Ditetapkan Oleh' },
        { key: 'decision_at', label: 'Tanggal Keputusan' },
      ];

      const where = [];
      const params = [];
      if (period_id) {
        where.push('sr.period_id = ?');
        params.push(parseInt(period_id, 10));
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

      const [rows] = await pool.query(
        `SELECT 
          srr.rank_position, srr.priority_band, srr.recommendation,
          srr.decision_status, srr.decision_note, srr.decision_at,
          d.code as device_code, d.name as device_name,
          u.full_name as decision_by_name
         FROM saw_run_results srr
         JOIN saw_runs sr ON srr.saw_run_id = sr.id
         JOIN peripheral_devices d ON srr.device_id = d.id
         LEFT JOIN users u ON srr.decision_by = u.id
         ${whereSql}
         ORDER BY srr.saw_run_id DESC, srr.rank_position ASC`,
        params
      );

      const decisionCounts = { approved: 0, rejected: 0, deferred: 0, pending: 0 };
      items = rows.map((r) => {
        const statusKey = (r.decision_status || 'pending').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(decisionCounts, statusKey)) {
          decisionCounts[statusKey] += 1;
        }
        return {
          ...r,
          decision_status: statusKey.toUpperCase(),
          decision_at: r.decision_at ? new Date(r.decision_at).toLocaleDateString('id-ID') : '-',
          decision_note: r.decision_note || '-',
          decision_by_name: r.decision_by_name || '-',
        };
      });

      summary = {
        total: items.length,
        ...decisionCounts,
      };
    } else if (type === 'repairs') {
      title = 'Laporan Pelaksanaan Tindak Lanjut Perbaikan & Upgrade';
      columns = [
        { key: 'id', label: 'ID Tugas' },
        { key: 'device_code', label: 'Kode Perangkat' },
        { key: 'device_name', label: 'Nama Perangkat' },
        { key: 'action_type', label: 'Jenis Tindakan' },
        { key: 'problem_description', label: 'Permasalahan' },
        { key: 'action_taken', label: 'Tindakan Teknisi' },
        { key: 'estimated_cost', label: 'Estimasi Biaya' },
        { key: 'actual_cost', label: 'Biaya Riil' },
        { key: 'status', label: 'Status' },
        { key: 'handler_name', label: 'Petugas' },
      ];

      const [rows] = await pool.query(
        `SELECT 
          rh.id, rh.action_type, rh.problem_description, rh.action_taken,
          rh.estimated_cost, rh.actual_cost, rh.status,
          d.code as device_code, d.name as device_name,
          u.full_name as handler_name
         FROM repair_history rh
         JOIN peripheral_devices d ON rh.device_id = d.id
         LEFT JOIN users u ON rh.handler_id = u.id
         ORDER BY rh.opened_at DESC, rh.id DESC`
      );

      const statusCounts = { planned: 0, in_progress: 0, completed: 0, cancelled: 0 };
      let totalEstimated = 0;
      let totalActual = 0;

      items = rows.map((r) => {
        const st = (r.status || 'planned').toLowerCase();
        if (Object.prototype.hasOwnProperty.call(statusCounts, st)) {
          statusCounts[st] += 1;
        }
        const est = parseFloat(r.estimated_cost) || 0;
        const act = r.actual_cost !== null ? parseFloat(r.actual_cost) : null;
        totalEstimated += est;
        if (act !== null) totalActual += act;

        return {
          ...r,
          action_type: r.action_type.toUpperCase(),
          status: st.toUpperCase(),
          estimated_cost: est,
          actual_cost: act,
          handler_name: r.handler_name || 'Belum Ditugaskan',
          action_taken: r.action_taken || '-',
        };
      });

      summary = {
        total_tasks: items.length,
        ...statusCounts,
        total_estimated_cost: totalEstimated,
        total_actual_cost: totalActual,
      };
    }

    res.status(200).json({
      data: {
        type,
        title,
        columns,
        generated_at: new Date(),
        total_items: items.length,
        summary,
        signees,
        items,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/reports/export/csv
 * Generates and downloads CSV file with UTF-8 BOM.
 */
export const exportReportCsv = async (req, res, next) => {
  try {
    const { type = 'saw_ranking' } = req.query;

    // Use internal handler logic by simulating request
    let reportData = null;
    const mockRes = {
      status: () => ({
        json: (payload) => {
          reportData = payload.data;
        },
      }),
    };

    await getReportData(req, mockRes, next);

    if (!reportData) {
      return res.status(500).json({
        error: { code: 'EXPORT_FAILED', message: 'Gagal mengekstrak data laporan', details: [] },
      });
    }

    const { title, columns, items } = reportData;

    // Build CSV string
    // UTF-8 Byte Order Mark (BOM) so Excel opens UTF-8 Indonesian accents cleanly
    let csvContent = '\uFEFF';

    // Title & Metadata rows
    csvContent += `${escapeCsv(title)}\r\n`;
    csvContent += `${escapeCsv(`Dicetak pada: ${new Date().toLocaleString('id-ID')}`)}\r\n`;
    csvContent += `${escapeCsv(`Total Data: ${items.length}`)}\r\n\r\n`;

    // Header row
    const headers = columns.map((col) => escapeCsv(col.label)).join(',');
    csvContent += `${headers}\r\n`;

    // Data rows
    for (const item of items) {
      const row = columns.map((col) => {
        let val = item[col.key];
        return escapeCsv(val);
      });
      csvContent += `${row.join(',')}\r\n`;
    }

    const filename = `laporan_${type}_${new Date().toISOString().slice(0, 10)}.csv`;

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(csvContent);
  } catch (error) {
    next(error);
  }
};
