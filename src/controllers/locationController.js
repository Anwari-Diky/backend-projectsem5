import { pool } from '../config/db.js';

export const getLocations = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT l.id, l.name, l.description, l.created_at, COUNT(d.id) AS device_count
       FROM locations l
       LEFT JOIN peripheral_devices d ON l.id = d.location_id
       GROUP BY l.id
       ORDER BY l.name ASC`
    );
    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

export const createLocation = async (req, res, next) => {
  try {
    const { name, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama lokasi wajib diisi',
          details: [{ field: 'name', message: 'Nama lokasi tidak boleh kosong' }],
        },
      });
    }

    const [existing] = await pool.query('SELECT id FROM locations WHERE name = ?', [name.trim()]);
    if (existing.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `Lokasi '${name.trim()}' sudah ada`,
          details: [],
        },
      });
    }

    const [result] = await pool.query(
      'INSERT INTO locations (name, description) VALUES (?, ?)',
      [name.trim(), description ? description.trim() : null]
    );

    res.status(201).json({
      data: {
        id: result.insertId,
        name: name.trim(),
        description: description ? description.trim() : null,
        device_count: 0,
      },
      message: 'Lokasi berhasil ditambahkan',
    });
  } catch (error) {
    next(error);
  }
};

export const updateLocation = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { name, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama lokasi wajib diisi',
          details: [{ field: 'name', message: 'Nama lokasi tidak boleh kosong' }],
        },
      });
    }

    const [rows] = await pool.query('SELECT id, name FROM locations WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'LOCATION_NOT_FOUND',
          message: 'Lokasi tidak ditemukan',
          details: [],
        },
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM locations WHERE name = ? AND id != ?',
      [name.trim(), id]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `Lokasi '${name.trim()}' sudah ada`,
          details: [],
        },
      });
    }

    await pool.query(
      'UPDATE locations SET name = ?, description = ? WHERE id = ?',
      [name.trim(), description ? description.trim() : null, id]
    );

    res.status(200).json({
      data: {
        id,
        name: name.trim(),
        description: description ? description.trim() : null,
      },
      message: 'Lokasi berhasil diperbarui',
    });
  } catch (error) {
    next(error);
  }
};

export const deleteLocation = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const [rows] = await pool.query('SELECT id, name FROM locations WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'LOCATION_NOT_FOUND',
          message: 'Lokasi tidak ditemukan',
          details: [],
        },
      });
    }

    const [devices] = await pool.query(
      'SELECT COUNT(*) as count FROM peripheral_devices WHERE location_id = ?',
      [id]
    );
    const count = devices[0]?.count || 0;
    if (count > 0) {
      return res.status(400).json({
        error: {
          code: 'LOCATION_IN_USE',
          message: `Lokasi '${rows[0].name}' tidak dapat dihapus karena masih digunakan oleh ${count} perangkat. Pindahkan atau ubah lokasi perangkat tersebut terlebih dahulu.`,
          details: [{ field: 'location_id', message: `Digunakan oleh ${count} perangkat` }],
        },
      });
    }

    await pool.query('DELETE FROM locations WHERE id = ?', [id]);

    res.status(200).json({
      data: { id, name: rows[0].name },
      message: 'Lokasi berhasil dihapus',
    });
  } catch (error) {
    next(error);
  }
};

