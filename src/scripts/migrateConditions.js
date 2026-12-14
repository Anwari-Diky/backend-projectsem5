import { pool } from '../config/db.js';

async function migrate() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS device_conditions (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(50) NOT NULL UNIQUE,
        name VARCHAR(100) NOT NULL,
        description VARCHAR(255) NULL,
        badge_color VARCHAR(30) NOT NULL DEFAULT 'info',
        is_default TINYINT(1) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
    `);

    await pool.query(`
      INSERT IGNORE INTO device_conditions (code, name, description, badge_color, is_default) VALUES
      ('baik', 'Baik', 'Kondisi fisik prima, berfungsi normal, dan siap pakai operasional.', 'success', 1),
      ('perlu_perhatian', 'Perlu Perhatian', 'Fisik normal namun ada penurunan performa atau kendala minor yang perlu dimonitor.', 'warning', 1),
      ('rusak_ringan', 'Rusak Ringan', 'Komponen minor mengalami kerusakan fisik namun masih dapat digunakan dengan catatan.', 'warning', 1),
      ('rusak_berat', 'Rusak Berat', 'Komponen utama rusak parah dan perangkat tidak dapat dioperasikan secara normal.', 'danger', 1),
      ('tidak_berfungsi', 'Tidak Berfungsi', 'Mati total atau tidak dapat digunakan sama sekali (perlu perbaikan menyeluruh/ganti).', 'danger', 1);
    `);

    await pool.query(`
      ALTER TABLE peripheral_devices MODIFY COLUMN condition_status VARCHAR(60) NOT NULL DEFAULT 'baik';
    `);

    const [rows] = await pool.query('SELECT * FROM device_conditions');
    console.log('Successfully setup device_conditions:', rows);
    process.exit(0);
  } catch (err) {
    console.error('Migration error:', err);
    process.exit(1);
  }
}

migrate();
