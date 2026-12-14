import { pool } from '../config/db.js';

export const getCategories = async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      `SELECT c.id, c.name, c.description, c.created_at, COUNT(d.id) AS device_count
       FROM device_categories c
       LEFT JOIN peripheral_devices d ON c.id = d.category_id
       GROUP BY c.id
       ORDER BY c.name ASC`
    );
    res.status(200).json({ data: rows });
  } catch (error) {
    next(error);
  }
};

export const createCategory = async (req, res, next) => {
  try {
    const { name, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama kategori wajib diisi',
          details: [{ field: 'name', message: 'Nama kategori tidak boleh kosong' }],
        },
      });
    }

    const [existing] = await pool.query('SELECT id FROM device_categories WHERE name = ?', [name.trim()]);
    if (existing.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `Kategori '${name.trim()}' sudah ada`,
          details: [],
        },
      });
    }

    const [result] = await pool.query(
      'INSERT INTO device_categories (name, description) VALUES (?, ?)',
      [name.trim(), description ? description.trim() : null]
    );

    res.status(201).json({
      data: {
        id: result.insertId,
        name: name.trim(),
        description: description ? description.trim() : null,
        device_count: 0,
      },
      message: 'Kategori berhasil ditambahkan',
    });
  } catch (error) {
    next(error);
  }
};

export const updateCategory = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const { name, description } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Nama kategori wajib diisi',
          details: [{ field: 'name', message: 'Nama kategori tidak boleh kosong' }],
        },
      });
    }

    const [rows] = await pool.query('SELECT id, name FROM device_categories WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'CATEGORY_NOT_FOUND',
          message: 'Kategori tidak ditemukan',
          details: [],
        },
      });
    }

    const [existing] = await pool.query(
      'SELECT id FROM device_categories WHERE name = ? AND id != ?',
      [name.trim(), id]
    );
    if (existing.length > 0) {
      return res.status(409).json({
        error: {
          code: 'DUPLICATE_ENTRY',
          message: `Kategori '${name.trim()}' sudah ada`,
          details: [],
        },
      });
    }

    await pool.query(
      'UPDATE device_categories SET name = ?, description = ? WHERE id = ?',
      [name.trim(), description ? description.trim() : null, id]
    );

    res.status(200).json({
      data: {
        id,
        name: name.trim(),
        description: description ? description.trim() : null,
      },
      message: 'Kategori berhasil diperbarui',
    });
  } catch (error) {
    next(error);
  }
};

export const deleteCategory = async (req, res, next) => {
  try {
    const id = parseInt(req.params.id, 10);
    const [rows] = await pool.query('SELECT id, name FROM device_categories WHERE id = ?', [id]);
    if (rows.length === 0) {
      return res.status(404).json({
        error: {
          code: 'CATEGORY_NOT_FOUND',
          message: 'Kategori tidak ditemukan',
          details: [],
        },
      });
    }

    const [devices] = await pool.query(
      'SELECT COUNT(*) as count FROM peripheral_devices WHERE category_id = ?',
      [id]
    );
    const count = devices[0]?.count || 0;
    if (count > 0) {
      return res.status(400).json({
        error: {
          code: 'CATEGORY_IN_USE',
          message: `Kategori '${rows[0].name}' tidak dapat dihapus karena masih digunakan oleh ${count} perangkat. Pindahkan atau ubah kategori perangkat tersebut terlebih dahulu.`,
          details: [{ field: 'category_id', message: `Digunakan oleh ${count} perangkat` }],
        },
      });
    }

    await pool.query('DELETE FROM device_categories WHERE id = ?', [id]);

    res.status(200).json({
      data: { id, name: rows[0].name },
      message: 'Kategori berhasil dihapus',
    });
  } catch (error) {
    next(error);
  }
};

