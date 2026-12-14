import fs from 'fs';
import path from 'path';
import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';
import { parseXlsxBuffer, parseCsvBuffer, parseExcelDate } from '../utils/xlsxParser.js';

const VALID_CONDITIONS = ['baik', 'perlu_perhatian', 'rusak_ringan', 'rusak_berat', 'tidak_berfungsi'];
const VALID_OPERATIONALS = ['aktif', 'perlu_pemeriksaan', 'dalam_perbaikan', 'di-upgrade', 'nonaktif'];

export const getValidConditions = async () => {
  try {
    const [rows] = await pool.query('SELECT code FROM device_conditions');
    if (rows && rows.length > 0) return rows.map((r) => r.code);
  } catch (e) {
    // fallback
  }
  return VALID_CONDITIONS;
};

/**
 * GET /api/v1/devices
 * Paginated device listing with multi-field search and filters.
 */
export const getDevices = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit || '10', 10)));
    const offset = (page - 1) * limit;

    const { q, search, category_id, location_id, condition_status, operational_status } = req.query;
    const searchTerm = (q || search || '').trim();

    const whereClauses = [];
    const queryParams = [];

    if (searchTerm) {
      whereClauses.push('(d.code LIKE ? OR d.name LIKE ? OR d.brand LIKE ? OR d.model LIKE ?)');
      const wild = `%${searchTerm}%`;
      queryParams.push(wild, wild, wild, wild);
    }

    if (category_id) {
      whereClauses.push('d.category_id = ?');
      queryParams.push(parseInt(category_id, 10));
    }

    if (location_id) {
      whereClauses.push('d.location_id = ?');
      queryParams.push(parseInt(location_id, 10));
    }

    if (condition_status) {
      const validConditions = await getValidConditions();
      if (validConditions.includes(condition_status)) {
        whereClauses.push('d.condition_status = ?');
        queryParams.push(condition_status);
      }
    }


    if (operational_status && VALID_OPERATIONALS.includes(operational_status)) {
      whereClauses.push('d.operational_status = ?');
      queryParams.push(operational_status);
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

    // Total count query
    const [countRows] = await pool.query(
      `SELECT COUNT(*) as total FROM peripheral_devices d ${whereSql}`,
      queryParams
    );
    const total = countRows[0].total;

    // Items query with category and location joins
    const itemsQuery = `
      SELECT 
        d.id, d.code, d.name, d.category_id, d.brand, d.model, 
        d.specification, d.serial_number, d.location_id, d.acquisition_date,
        d.condition_status, d.operational_status, d.purchase_value, d.notes,
        d.created_at, d.updated_at,
        c.name as category_name,
        l.name as location_name,
        (SELECT COUNT(*) FROM damage_documentation dd WHERE dd.device_id = d.id) as documentation_count
      FROM peripheral_devices d
      LEFT JOIN device_categories c ON d.category_id = c.id
      LEFT JOIN locations l ON d.location_id = l.id
      ${whereSql}
      ORDER BY d.code ASC
      LIMIT ? OFFSET ?
    `;

    const [items] = await pool.query(itemsQuery, [...queryParams, limit, offset]);

    res.status(200).json({
      data: {
        items,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/devices/:id
 */
export const getDeviceById = async (req, res, next) => {
  try {
    const deviceId = parseInt(req.params.id, 10);

    const [rows] = await pool.query(
      `SELECT 
        d.id, d.code, d.name, d.category_id, d.brand, d.model, 
        d.specification, d.serial_number, d.location_id, d.acquisition_date,
        d.condition_status, d.operational_status, d.purchase_value, d.notes,
        d.created_at, d.updated_at,
        c.name as category_name,
        l.name as location_name,
        u1.full_name as created_by_name,
        u2.full_name as updated_by_name
      FROM peripheral_devices d
      LEFT JOIN device_categories c ON d.category_id = c.id
      LEFT JOIN locations l ON d.location_id = l.id
      LEFT JOIN users u1 ON d.created_by = u1.id
      LEFT JOIN users u2 ON d.updated_by = u2.id
      WHERE d.id = ? LIMIT 1`,
      [deviceId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'DEVICE_NOT_FOUND',
          message: `Perangkat dengan ID ${deviceId} tidak ditemukan`,
          details: [],
        },
      });
    }

    const device = rows[0];

    // Fetch damage documentation photos
    const [docs] = await pool.query(
      `SELECT dd.id, dd.original_filename, dd.storage_path, dd.mime_type, dd.file_size_bytes, 
              dd.caption, dd.created_at, u.full_name as uploader_name
       FROM damage_documentation dd
       LEFT JOIN users u ON dd.uploaded_by = u.id
       WHERE dd.device_id = ?
       ORDER BY dd.created_at DESC`,
      [deviceId]
    );

    device.damage_documentation = docs;

    res.status(200).json({ data: device });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/devices (Admin only)
 */
export const createDevice = async (req, res, next) => {
  try {
    const {
      code,
      name,
      category_id,
      brand,
      model,
      specification,
      serial_number,
      location_id,
      acquisition_date,
      condition_status = 'baik',
      operational_status = 'aktif',
      purchase_value = 0,
      notes,
    } = req.body;

    // Validation
    const errors = [];
    if (!code || !code.trim()) errors.push({ field: 'code', message: 'Kode perangkat wajib diisi' });
    if (!name || !name.trim()) errors.push({ field: 'name', message: 'Nama perangkat wajib diisi' });
    if (!category_id) errors.push({ field: 'category_id', message: 'Kategori perangkat wajib dipilih' });
    if (!location_id) errors.push({ field: 'location_id', message: 'Lokasi lab wajib dipilih' });
    const validConditions = await getValidConditions();
    if (condition_status && !validConditions.includes(condition_status)) {
      errors.push({ field: 'condition_status', message: 'Kondisi perangkat tidak valid' });
    }
    if (operational_status && !VALID_OPERATIONALS.includes(operational_status)) {
      errors.push({ field: 'operational_status', message: 'Status operasional tidak valid' });
    }

    if (errors.length > 0) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validasi form perangkat gagal',
          details: errors,
        },
      });
    }

    // Check unique code
    const [existingCode] = await pool.query('SELECT id FROM peripheral_devices WHERE code = ?', [code.trim()]);
    if (existingCode.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_CODE',
          message: `Kode perangkat '${code.trim()}' sudah terdaftar`,
          details: [],
        },
      });
    }

    const cleanPurchaseValue = Math.max(0, parseFloat(purchase_value) || 0);

    const [result] = await pool.query(
      `INSERT INTO peripheral_devices (
        code, name, category_id, brand, model, specification, serial_number, 
        location_id, acquisition_date, condition_status, operational_status, 
        purchase_value, notes, created_by, updated_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        code.trim().toUpperCase(),
        name.trim(),
        parseInt(category_id, 10),
        brand ? brand.trim() : null,
        model ? model.trim() : null,
        specification ? specification.trim() : null,
        serial_number ? serial_number.trim() : null,
        parseInt(location_id, 10),
        acquisition_date || null,
        condition_status,
        operational_status,
        cleanPurchaseValue,
        notes ? notes.trim() : null,
        req.user.id,
        req.user.id,
      ]
    );

    const newId = result.insertId;

    // Log audit
    await logActivity({
      actorId: req.user.id,
      actionKey: 'device.created',
      entityType: 'peripheral_device',
      entityId: newId,
      summary: `Menambahkan perangkat baru: ${code.trim().toUpperCase()} (${name.trim()})`,
      ipAddress: req.ip,
    });

    res.status(201).json({
      data: {
        id: newId,
        code: code.trim().toUpperCase(),
        name: name.trim(),
        message: 'Perangkat berhasil ditambahkan',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/devices/:id (Admin only)
 */
export const updateDevice = async (req, res, next) => {
  try {
    const deviceId = parseInt(req.params.id, 10);
    const {
      name,
      category_id,
      brand,
      model,
      specification,
      serial_number,
      location_id,
      acquisition_date,
      condition_status,
      operational_status,
      purchase_value,
      notes,
    } = req.body;

    const [rows] = await pool.query('SELECT * FROM peripheral_devices WHERE id = ?', [deviceId]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'DEVICE_NOT_FOUND', message: 'Perangkat tidak ditemukan', details: [] },
      });
    }

    const current = rows[0];

    const validConditions = await getValidConditions();
    const cleanPurchaseValue = purchase_value !== undefined ? Math.max(0, parseFloat(purchase_value) || 0) : current.purchase_value;

    await pool.query(
      `UPDATE peripheral_devices SET
        name = ?, category_id = ?, brand = ?, model = ?, specification = ?,
        serial_number = ?, location_id = ?, acquisition_date = ?, condition_status = ?,
        operational_status = ?, purchase_value = ?, notes = ?, updated_by = ?
      WHERE id = ?`,
      [
        name ? name.trim() : current.name,
        category_id ? parseInt(category_id, 10) : current.category_id,
        brand !== undefined ? (brand ? brand.trim() : null) : current.brand,
        model !== undefined ? (model ? model.trim() : null) : current.model,
        specification !== undefined ? (specification ? specification.trim() : null) : current.specification,
        serial_number !== undefined ? (serial_number ? serial_number.trim() : null) : current.serial_number,
        location_id ? parseInt(location_id, 10) : current.location_id,
        acquisition_date !== undefined ? acquisition_date || null : current.acquisition_date,
        condition_status && validConditions.includes(condition_status) ? condition_status : current.condition_status,
        operational_status && VALID_OPERATIONALS.includes(operational_status) ? operational_status : current.operational_status,
        cleanPurchaseValue,
        notes !== undefined ? (notes ? notes.trim() : null) : current.notes,
        req.user.id,
        deviceId,
      ]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'device.updated',
      entityType: 'peripheral_device',
      entityId: deviceId,
      summary: `Memperbarui data perangkat: ${current.code}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id: deviceId,
        message: 'Data perangkat berhasil diperbarui',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/v1/devices/:id/condition (Admin & Teknisi)
 */
export const updateDeviceCondition = async (req, res, next) => {
  try {
    const deviceId = parseInt(req.params.id, 10);
    const { condition_status, operational_status, notes } = req.body;

    const [rows] = await pool.query('SELECT id, code, condition_status, operational_status, notes FROM peripheral_devices WHERE id = ?', [deviceId]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'DEVICE_NOT_FOUND', message: 'Perangkat tidak ditemukan', details: [] },
      });
    }

    const current = rows[0];

    const validConditions = await getValidConditions();
    if (!condition_status || !validConditions.includes(condition_status)) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Status kondisi perangkat tidak valid', details: [] },
      });
    }

    const newOperational = operational_status && VALID_OPERATIONALS.includes(operational_status)
      ? operational_status
      : current.operational_status;

    await pool.query(
      `UPDATE peripheral_devices SET condition_status = ?, operational_status = ?, notes = ?, updated_by = ? WHERE id = ?`,
      [condition_status, newOperational, notes ? notes.trim() : current.notes, req.user.id, deviceId]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'device.condition_updated',
      entityType: 'peripheral_device',
      entityId: deviceId,
      summary: `Memperbarui kondisi perangkat ${current.code}: ${current.condition_status} -> ${condition_status}`,
      metadata: { before: current.condition_status, after: condition_status, operational: newOperational },
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        id: deviceId,
        condition_status,
        operational_status: newOperational,
        message: 'Kondisi perangkat berhasil diperbarui',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/v1/devices/:id (Admin only)
 * Safely removes a peripheral device and all its related dependencies
 * (damage documentation, saw run results, repair history, assessments & scores)
 * in an atomic database transaction, ensuring relational integrity and cleaning up physical files.
 */
export const deleteDevice = async (req, res, next) => {
  const deviceId = parseInt(req.params.id, 10);
  if (isNaN(deviceId)) {
    return res.status(400).json({
      error: { code: 'INVALID_ID', message: 'ID perangkat tidak valid', details: [] },
    });
  }

  let connection;
  try {
    // 1. Check if device exists
    const [rows] = await pool.query('SELECT id, code, name FROM peripheral_devices WHERE id = ?', [deviceId]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'DEVICE_NOT_FOUND', message: 'Perangkat tidak ditemukan', details: [] },
      });
    }
    const device = rows[0];

    connection = await pool.getConnection();
    await connection.beginTransaction();

    // 2. Fetch damage documentation to remove physical files later
    const [docRows] = await connection.query(
      'SELECT storage_path FROM damage_documentation WHERE device_id = ?',
      [deviceId]
    );

    // 3. Delete dependent SAW run results
    await connection.query('DELETE FROM saw_run_results WHERE device_id = ?', [deviceId]);

    // 4. Delete dependent repair history
    await connection.query('DELETE FROM repair_history WHERE device_id = ?', [deviceId]);

    // 5. Delete damage documentation records
    await connection.query('DELETE FROM damage_documentation WHERE device_id = ?', [deviceId]);

    // 6. Delete assessment scores and assessments
    const [assessmentRows] = await connection.query(
      'SELECT id FROM assessments WHERE device_id = ?',
      [deviceId]
    );
    if (assessmentRows.length > 0) {
      const assessmentIds = assessmentRows.map((r) => r.id);
      await connection.query(
        'DELETE FROM assessment_scores WHERE assessment_id IN (?)',
        [assessmentIds]
      );
      await connection.query('DELETE FROM assessments WHERE device_id = ?', [deviceId]);
    }

    // 7. Unlink notifications pointing to this device
    await connection.query('UPDATE notifications SET device_id = NULL WHERE device_id = ?', [deviceId]);

    // 8. Delete the device itself
    await connection.query('DELETE FROM peripheral_devices WHERE id = ?', [deviceId]);

    // Commit transaction
    await connection.commit();

    // 9. Clean up physical image files on disk (post-commit, safe)
    for (const doc of docRows) {
      if (doc.storage_path) {
        const filename = path.basename(doc.storage_path);
        const candidates = [
          path.join(process.cwd(), 'backend', 'uploads', 'damage_docs', filename),
          path.join(process.cwd(), 'uploads', 'damage_docs', filename),
        ];
        for (const filePath of candidates) {
          if (fs.existsSync(filePath)) {
            try {
              fs.unlinkSync(filePath);
            } catch (err) {
              console.error('Gagal menghapus berkas foto fisik:', filePath, err.message);
            }
          }
        }
      }
    }

    // 10. Record audit log
    await logActivity({
      actorId: req.user.id,
      actionKey: 'device.deleted',
      entityType: 'peripheral_device',
      entityId: deviceId,
      summary: `Menghapus perangkat ${device.code} (${device.name}) beserta seluruh data riwayat terkait`,
      ipAddress: req.ip,
    });

    return res.status(200).json({
      data: {
        id: deviceId,
        code: device.code,
        name: device.name,
        message: `Perangkat ${device.code} (${device.name}) beserta seluruh riwayat terkait berhasil dihapus`,
      },
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rbErr) {
        console.error('Gagal rollback transaksi penghapusan perangkat:', rbErr);
      }
    }
    next(error);
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

const CONDITION_LABEL_MAP = {
  baik: 'baik',
  'perlu perhatian': 'perlu_perhatian',
  perlu_perhatian: 'perlu_perhatian',
  'rusak ringan': 'rusak_ringan',
  rusak_ringan: 'rusak_ringan',
  'rusak berat': 'rusak_berat',
  rusak_berat: 'rusak_berat',
  'tidak berfungsi': 'tidak_berfungsi',
  tidak_berfungsi: 'tidak_berfungsi',
};

const OPERATIONAL_LABEL_MAP = {
  aktif: 'aktif',
  'perlu pemeriksaan': 'perlu_pemeriksaan',
  perlu_pemeriksaan: 'perlu_pemeriksaan',
  'dalam perbaikan': 'dalam_perbaikan',
  dalam_perbaikan: 'dalam_perbaikan',
  'di-upgrade': 'di-upgrade',
  di_upgrade: 'di-upgrade',
  diupgrade: 'di-upgrade',
  nonaktif: 'nonaktif',
};

/**
 * POST /api/v1/devices/import (Admin only)
 * Imports peripheral devices in bulk from a filled Excel (.xlsx) or CSV (.csv) template.
 */
export const importDevicesFromExcel = async (req, res, next) => {
  let connection;
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({
        error: {
          code: 'FILE_REQUIRED',
          message: 'Silakan pilih berkas Excel (.xlsx) atau CSV (.csv) yang sudah diisi.',
          details: [],
        },
      });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase();
    let rawRows;
    try {
      rawRows = ext === '.csv' ? parseCsvBuffer(req.file.buffer) : parseXlsxBuffer(req.file.buffer);
    } catch (parseErr) {
      return res.status(400).json({
        error: {
          code: 'INVALID_EXCEL_FILE',
          message: parseErr.message || 'Berkas Excel tidak dapat dibaca. Pastikan menggunakan template resmi (.xlsx).',
          details: [],
        },
      });
    }

    if (!rawRows || rawRows.length < 2) {
      return res.status(400).json({
        error: {
          code: 'EMPTY_IMPORT_FILE',
          message: 'Berkas tidak memiliki baris data perangkat (hanya header atau kosong).',
          details: [],
        },
      });
    }

    // Load master lookups from database
    const [categories] = await pool.query('SELECT id, name FROM device_categories');
    const [locations] = await pool.query('SELECT id, name FROM locations');
    const [existingDevices] = await pool.query('SELECT code FROM peripheral_devices');
    const validConditions = await getValidConditions();

    const categoryByName = new Map(categories.map((c) => [c.name.trim().toLowerCase(), c.id]));
    const locationByName = new Map(locations.map((l) => [l.name.trim().toLowerCase(), l.id]));
    const existingCodes = new Set(existingDevices.map((d) => String(d.code || '').trim().toUpperCase()));

    // Also map custom conditions by name if device_conditions table exists
    const customConditionMap = { ...CONDITION_LABEL_MAP };
    try {
      const [condRows] = await pool.query('SELECT code, name FROM device_conditions');
      for (const c of condRows || []) {
        if (c.code) customConditionMap[c.code.trim().toLowerCase()] = c.code;
        if (c.name) customConditionMap[c.name.trim().toLowerCase()] = c.code;
      }
    } catch {
      // fallback to default map
    }

    // Map header row indexes (supports exact template headers or positional fallback)
    const headerRow = rawRows[0].map((h) => String(h || '').trim().toLowerCase());
    const findCol = (keywords, fallbackIdx) => {
      const idx = headerRow.findIndex((h) => keywords.some((kw) => h.includes(kw)));
      return idx >= 0 ? idx : fallbackIdx;
    };

    const colIdx = {
      code: findCol(['kode'], 0),
      name: findCol(['nama'], 1),
      category: findCol(['kategori'], 2),
      location: findCol(['lokasi'], 3),
      brand: findCol(['merek'], 4),
      model: findCol(['model'], 5),
      condition: findCol(['kondisi'], 6),
      operational: findCol(['status operasional', 'operasional'], 7),
      purchaseValue: findCol(['nilai perolehan', 'harga', 'nilai'], 8),
      acquisitionDate: findCol(['tanggal'], 9),
      notes: findCol(['catatan', 'spesifikasi'], 10),
    };

    const validRows = [];
    const errors = [];
    const seenCodesInFile = new Set();
    let totalDataRows = 0;

    for (let i = 1; i < rawRows.length; i++) {
      const row = rawRows[i] || [];
      const isCompletelyBlank = row.every((cell) => String(cell ?? '').trim() === '');
      if (isCompletelyBlank) continue;

      totalDataRows += 1;
      const excelRowNum = i + 1;
      const getVal = (idx) => String(row[idx] ?? '').trim();

      const code = getVal(colIdx.code).toUpperCase();
      const name = getVal(colIdx.name);
      const categoryName = getVal(colIdx.category);
      const locationName = getVal(colIdx.location);
      const brand = getVal(colIdx.brand) || null;
      const model = getVal(colIdx.model) || null;
      const rawCondition = getVal(colIdx.condition);
      const rawOperational = getVal(colIdx.operational);
      const rawPrice = getVal(colIdx.purchaseValue);
      const rawDate = getVal(colIdx.acquisitionDate);
      const notes = getVal(colIdx.notes) || null;

      const rowErrors = [];
      if (!code) rowErrors.push('Kode Perangkat wajib diisi');
      if (!name) rowErrors.push('Nama Perangkat wajib diisi');

      const categoryId = categoryByName.get(categoryName.toLowerCase());
      if (!categoryName) {
        rowErrors.push('Kategori wajib diisi');
      } else if (!categoryId) {
        rowErrors.push(`Kategori "${categoryName}" tidak ditemukan di master kategori`);
      }

      const locationId = locationByName.get(locationName.toLowerCase());
      if (!locationName) {
        rowErrors.push('Lokasi Lab wajib diisi');
      } else if (!locationId) {
        rowErrors.push(`Lokasi "${locationName}" tidak ditemukan di master lokasi`);
      }

      if (code && existingCodes.has(code)) {
        rowErrors.push(`Kode "${code}" sudah terdaftar di database`);
      } else if (code && seenCodesInFile.has(code)) {
        rowErrors.push(`Kode "${code}" duplikat di dalam file Excel`);
      }

      let conditionStatus = 'baik';
      if (rawCondition) {
        const mappedCond = customConditionMap[rawCondition.toLowerCase()];
        if (!mappedCond || !validConditions.includes(mappedCond)) {
          rowErrors.push(`Kondisi "${rawCondition}" tidak valid`);
        } else {
          conditionStatus = mappedCond;
        }
      }

      let operationalStatus = 'aktif';
      if (rawOperational) {
        const mappedOp = OPERATIONAL_LABEL_MAP[rawOperational.toLowerCase()];
        if (!mappedOp || !VALID_OPERATIONALS.includes(mappedOp)) {
          rowErrors.push(`Status operasional "${rawOperational}" tidak valid`);
        } else {
          operationalStatus = mappedOp;
        }
      }

      let purchaseValue = 0;
      if (rawPrice) {
        const cleanedPrice = rawPrice.replace(/[^0-9.,-]/g, '').replace(/\./g, '').replace(',', '.');
        const parsedNum = Number(cleanedPrice);
        if (Number.isNaN(parsedNum) || parsedNum < 0) {
          rowErrors.push(`Nilai perolehan "${rawPrice}" bukan angka valid`);
        } else {
          purchaseValue = Math.round(parsedNum);
        }
      }

      let acquisitionDate = null;
      if (rawDate) {
        acquisitionDate = parseExcelDate(rawDate);
        if (!acquisitionDate) {
          rowErrors.push(`Format tanggal "${rawDate}" tidak valid (gunakan YYYY-MM-DD)`);
        }
      }

      if (rowErrors.length > 0) {
        errors.push({
          row: excelRowNum,
          code: code || '-',
          message: rowErrors.join('; '),
        });
        continue;
      }

      seenCodesInFile.add(code);
      validRows.push({
        code,
        name,
        category_id: categoryId,
        location_id: locationId,
        brand,
        model,
        specification: notes,
        acquisition_date: acquisitionDate,
        condition_status: conditionStatus,
        operational_status: operationalStatus,
        purchase_value: purchaseValue,
        notes,
      });
    }

    if (totalDataRows === 0) {
      return res.status(400).json({
        error: {
          code: 'EMPTY_IMPORT_FILE',
          message: 'Tidak ada baris data yang terisi pada berkas Excel.',
          details: [],
        },
      });
    }

    let importedCount = 0;
    if (validRows.length > 0) {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      for (const item of validRows) {
        await connection.query(
          `INSERT INTO peripheral_devices
            (code, name, category_id, brand, model, specification, location_id, acquisition_date, condition_status, operational_status, purchase_value, notes, created_by, updated_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.code,
            item.name,
            item.category_id,
            item.brand,
            item.model,
            item.specification,
            item.location_id,
            item.acquisition_date,
            item.condition_status,
            item.operational_status,
            item.purchase_value,
            item.notes,
            req.user.id,
            req.user.id,
          ]
        );
        importedCount += 1;
      }

      await connection.commit();
      connection.release();
      connection = null;

      await logActivity({
        actorId: req.user.id,
        actionKey: 'device.imported',
        entityType: 'peripheral_device',
        entityId: 'bulk_import',
        summary: `Mengimpor ${importedCount} perangkat periferal baru dari berkas ${req.file.originalname}`,
        metadata: {
          filename: req.file.originalname,
          imported_count: importedCount,
          skipped_count: errors.length,
        },
        ipAddress: req.ip,
      });
    }

    return res.status(importedCount > 0 ? 201 : 400).json({
      data: {
        imported_count: importedCount,
        skipped_count: errors.length,
        total_rows: totalDataRows,
        errors,
        message:
          importedCount > 0
            ? `${importedCount} perangkat berhasil diimpor${errors.length > 0 ? ` (${errors.length} baris dilewati karena tidak valid/duplikat)` : ''}.`
            : 'Tidak ada perangkat yang berhasil diimpor. Periksa daftar kesalahan pada baris berkas Anda.',
      },
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch {
        // ignore rollback error
      }
      connection.release();
    }
    next(error);
  }
};
