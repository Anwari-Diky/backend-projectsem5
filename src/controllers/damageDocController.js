import fs from 'node:fs';
import path from 'node:path';
import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

export const getAllDamageDocs = async (req, res, next) => {
  try {
    const { device_id, category_id, condition_status, q } = req.query;
    let sql = `
      SELECT dd.id, dd.device_id, dd.original_filename, dd.storage_path, dd.mime_type, dd.file_size_bytes,
             dd.caption, dd.created_at, u.full_name as uploader_name,
             d.code as device_code, d.name as device_name, d.brand, d.model,
             d.condition_status, d.operational_status,
             dc.name as category_name,
             loc.name as location_name
      FROM damage_documentation dd
      JOIN peripheral_devices d ON dd.device_id = d.id
      LEFT JOIN device_categories dc ON d.category_id = dc.id
      LEFT JOIN locations loc ON d.location_id = loc.id
      LEFT JOIN users u ON dd.uploaded_by = u.id
      WHERE 1=1
    `;
    const params = [];

    if (device_id) {
      sql += ' AND dd.device_id = ?';
      params.push(parseInt(device_id, 10));
    }

    if (category_id) {
      sql += ' AND d.category_id = ?';
      params.push(parseInt(category_id, 10));
    }

    if (condition_status) {
      sql += ' AND d.condition_status = ?';
      params.push(condition_status);
    }

    if (q) {
      const searchTerm = `%${q.trim()}%`;
      sql += ' AND (d.code LIKE ? OR d.name LIKE ? OR dd.caption LIKE ? OR d.brand LIKE ? OR d.model LIKE ?)';
      params.push(searchTerm, searchTerm, searchTerm, searchTerm, searchTerm);
    }

    sql += ' ORDER BY dd.created_at DESC';

    const [rows] = await pool.query(sql, params);

    const totalPhotos = rows.length;
    const uniqueDevices = new Set(rows.map((r) => r.device_id)).size;

    res.status(200).json({
      data: rows,
      meta: {
        total_photos: totalPhotos,
        documented_devices: uniqueDevices,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const uploadDoc = async (req, res, next) => {
  try {
    const deviceId = parseInt(req.params.id || req.body?.device_id, 10);

    if (isNaN(deviceId) || !deviceId) {
      if (req.file && fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(400).json({
        error: {
          code: 'DEVICE_ID_REQUIRED',
          message: 'Perangkat wajib dipilih untuk dokumentasi kerusakan',
          details: [],
        },
      });
    }

    if (!req.file) {
      return res.status(400).json({
        error: {
          code: 'FILE_MISSING',
          message: 'Berkas gambar wajib diunggah',
          details: [],
        },
      });
    }

    // Verify device exists
    const [devRows] = await pool.query('SELECT id, code FROM peripheral_devices WHERE id = ?', [deviceId]);
    if (devRows.length === 0) {
      // Remove uploaded file if device does not exist
      if (fs.existsSync(req.file.path)) {
        fs.unlinkSync(req.file.path);
      }
      return res.status(404).json({
        error: { code: 'DEVICE_NOT_FOUND', message: 'Perangkat tidak ditemukan', details: [] },
      });
    }

    const { caption } = req.body;
    const storagePath = `/uploads/damage_docs/${req.file.filename}`;

    const [result] = await pool.query(
      `INSERT INTO damage_documentation (
        device_id, uploaded_by, original_filename, storage_path, mime_type, file_size_bytes, caption
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        deviceId,
        req.user.id,
        req.file.originalname,
        storagePath,
        req.file.mimetype,
        req.file.size,
        caption ? caption.trim() : null,
      ]
    );

    const docId = result.insertId;

    await logActivity({
      actorId: req.user.id,
      actionKey: 'damage_doc.uploaded',
      entityType: 'damage_documentation',
      entityId: docId,
      summary: `Mengunggah foto kerusakan untuk perangkat ${devRows[0].code}`,
      metadata: { originalFilename: req.file.originalname, fileSize: req.file.size },
      ipAddress: req.ip,
    });

    res.status(201).json({
      data: {
        id: docId,
        device_id: deviceId,
        original_filename: req.file.originalname,
        storage_path: storagePath,
        caption: caption ? caption.trim() : null,
        message: 'Foto dokumentasi kerusakan berhasil diunggah',
      },
    });
  } catch (error) {
    next(error);
  }
};

export const getDocsByDevice = async (req, res, next) => {
  try {
    const deviceId = parseInt(req.params.id, 10);
    const [rows] = await pool.query(
      `SELECT dd.id, dd.original_filename, dd.storage_path, dd.mime_type, dd.file_size_bytes,
              dd.caption, dd.created_at, u.full_name as uploader_name
       FROM damage_documentation dd
       LEFT JOIN users u ON dd.uploaded_by = u.id
       WHERE dd.device_id = ?
       ORDER BY dd.created_at DESC`,
      [deviceId]
    );

    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

export const deleteDoc = async (req, res, next) => {
  try {
    const docId = parseInt(req.params.id, 10);
    const [rows] = await pool.query(
      'SELECT id, device_id, storage_path, original_filename FROM damage_documentation WHERE id = ?',
      [docId]
    );

    if (rows.length === 0) {
      return res.status(404).json({
        error: { code: 'DOC_NOT_FOUND', message: 'Dokumentasi tidak ditemukan', details: [] },
      });
    }

    const doc = rows[0];

    // Remove file on disk if exists
    const filename = path.basename(doc.storage_path);
    const filePath = path.join(process.cwd(), 'backend', 'uploads', 'damage_docs', filename);
    if (fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
      } catch (err) {
        console.error('Failed to remove file from disk:', err.message);
      }
    }

    await pool.query('DELETE FROM damage_documentation WHERE id = ?', [docId]);

    await logActivity({
      actorId: req.user.id,
      actionKey: 'damage_doc.deleted',
      entityType: 'damage_documentation',
      entityId: docId,
      summary: `Menghapus foto dokumentasi kerusakan: ${doc.original_filename}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: { id: docId, message: 'Foto dokumentasi berhasil dihapus' },
    });
  } catch (error) {
    next(error);
  }
};
