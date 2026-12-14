import { pool } from '../config/db.js';

export const getConditions = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.code, c.name, c.description, c.badge_color, c.is_default, c.created_at,
              COUNT(d.id) AS device_count
       FROM device_conditions c
       LEFT JOIN peripheral_devices d ON c.code = d.condition_status
       GROUP BY c.id
       ORDER BY c.id ASC`
    );
    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

export const createCondition = async (req, res, next) => {
  try {
    const { code, name, description, badge_color } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama kondisi wajib diisi',
          details: [{ field: 'name', message: 'Nama kondisi tidak boleh kosong' }],
        },
      });
    }

    // Generate code if not provided
    const cleanCode = (code || name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, '_')
      .replace(/_+/g, '_');

    if (!cleanCode) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Kode status kondisi tidak valid',
          details: [{ field: 'code', message: 'Kode kondisi tidak boleh kosong' }],
        },
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM device_conditions WHERE code = ? OR name = ?',
      [cleanCode, name.trim()]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `Kondisi '${name.trim()}' atau kode '${cleanCode}' sudah ada`,
          details: [],
        },
      });
    }

    const [result] = await pool.query(
      'INSERT INTO device_conditions (code, name, description, badge_color, is_default) VALUES (?, ?, ?, ?, 0)',
      [cleanCode, name.trim(), description ? description.trim() : null, badge_color || 'info']
    );

    res.status(201).json({
      data: {
        id: result.insertId,
        code: cleanCode,
        name: name.trim(),
        description: description ? description.trim() : null,
        badge_color: badge_color || 'info',
        is_default: 0,
        device_count: 0,
      },
      message: 'Status kondisi berhasil ditambahkan',
    });
  } catch (error) {
    next(error);
  }
};

export const updateCondition = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { name, description, badge_color } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama kondisi wajib diisi',
          details: [{ field: 'name', message: 'Nama kondisi tidak boleh kosong' }],
        },
      });
    }

    const [rows] = await pool.query('SELECT * FROM device_conditions WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'CONDITION_NOT_FOUND',
          message: 'Status kondisi tidak ditemukan',
          details: [],
        },
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM device_conditions WHERE name = ? AND id != ?',
      [name.trim(), id]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `Kondisi dengan nama '${name.trim()}' sudah ada`,
          details: [],
        },
      });
    }

    await pool.query(
      'UPDATE device_conditions SET name = ?, description = ?, badge_color = ? WHERE id = ?',
      [
        name.trim(),
        description ? description.trim() : null,
        badge_color || rows[0].badge_color || 'info',
        id,
      ]
    );

    res.status(200).json({
      data: {
        id,
        code: rows[0].code,
        name: name.trim(),
        description: description ? description.trim() : null,
        badge_color: badge_color || rows[0].badge_color || 'info',
        is_default: rows[0].is_default,
      },
      message: 'Status kondisi berhasil diperbarui',
    });
  } catch (error) {
    next(error);
  }
};

export const deleteCondition = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const [rows] = await pool.query('SELECT * FROM device_conditions WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'CONDITION_NOT_FOUND',
          message: 'Status kondisi tidak ditemukan',
          details: [],
        },
      });
    }

    if (rows[0].is_default === 1) {
      return res.status(400).json({
        error: {
          code: 'DEFAULT_CONDITION_IMMUTABLE',
          message: `Status kondisi '${rows[0].name}' adalah status bawaan sistem dan tidak dapat dihapus.`,
          details: [],
        },
      });
    }

    const [devices] = await pool.query(
      'SELECT COUNT(*) as count FROM peripheral_devices WHERE condition_status = ?',
      [rows[0].code]
    );
    const count = devices[0]?.count || 0;
    if (count > 0) {
      return res.status(400).json({
        error: {
          code: 'CONDITION_IN_USE',
          message: `Status kondisi '${rows[0].name}' tidak dapat dihapus karena masih digunakan oleh ${count} perangkat. Pindahkan atau ubah kondisi perangkat tersebut terlebih dahulu.`,
          details: [{ field: 'condition_status', message: `Digunakan oleh ${count} perangkat` }],
        },
      });
    }

    await pool.query('DELETE FROM device_conditions WHERE id = ?', [id]);

    res.status(200).json({
      data: { id, code: rows[0].code, name: rows[0].name },
      message: 'Status kondisi berhasil dihapus',
    });
  } catch (error) {
    next(error);
  }
};
