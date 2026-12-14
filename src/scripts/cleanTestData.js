import { pool } from '../config/db.js';

async function clean() {
  await pool.query("DELETE FROM device_categories WHERE name = 'Webcam Uji'");
  await pool.query("DELETE FROM locations WHERE name = 'Lab Bahasa Uji'");
  await pool.query("DELETE FROM device_conditions WHERE code = 'sedang_kalibrasi'");
  console.log('Cleaned test master data successfully.');
  process.exit(0);
}

clean();
