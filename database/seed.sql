-- SPK Periferal Lab Komputer — schema + dummy seed (DEVELOPMENT ONLY)
-- Buat database kosong bernama spk_periferal_lab terlebih dahulu.
-- Demo password semua akun: Demo@12345
-- Hash format PBKDF2-HMAC-SHA256: pbkdf2_sha256$iterations$salt_hex$derived_key_hex
-- Pastikan implementasi login memverifikasi format ini dengan crypto.pbkdf2.
-- Jangan gunakan akun/hash seed ini di produksi.
SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS=0;
DROP TABLE IF EXISTS activity_logs;
DROP TABLE IF EXISTS notifications;
DROP TABLE IF EXISTS password_reset_tokens;
DROP TABLE IF EXISTS saw_run_results;
DROP TABLE IF EXISTS saw_runs;
DROP TABLE IF EXISTS damage_documentation;
DROP TABLE IF EXISTS repair_history;
DROP TABLE IF EXISTS assessment_scores;
DROP TABLE IF EXISTS assessments;
DROP TABLE IF EXISTS assessment_scale_guides;
DROP TABLE IF EXISTS assessment_periods;
DROP TABLE IF EXISTS peripheral_devices;
DROP TABLE IF EXISTS device_categories;
DROP TABLE IF EXISTS locations;
DROP TABLE IF EXISTS criteria;
DROP TABLE IF EXISTS system_settings;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS=1;

CREATE TABLE users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(60) NOT NULL UNIQUE,
  email VARCHAR(160) NOT NULL UNIQUE,
  full_name VARCHAR(140) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('pimpinan','admin','teknisi') NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE password_reset_tokens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash VARCHAR(128) NOT NULL,
  expires_at DATETIME NOT NULL,
  used_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_reset_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_reset_user_expires (user_id, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE device_categories (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE locations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  description VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE peripheral_devices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  code VARCHAR(40) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  category_id BIGINT UNSIGNED NOT NULL,
  brand VARCHAR(100) NULL,
  model VARCHAR(100) NULL,
  specification TEXT NULL,
  serial_number VARCHAR(120) NULL,
  location_id BIGINT UNSIGNED NOT NULL,
  acquisition_date DATE NULL,
  condition_status ENUM('baik','perlu_perhatian','rusak_ringan','rusak_berat','tidak_berfungsi') NOT NULL DEFAULT 'baik',
  operational_status ENUM('aktif','perlu_pemeriksaan','dalam_perbaikan','di-upgrade','nonaktif') NOT NULL DEFAULT 'aktif',
  purchase_value DECIMAL(15,2) NOT NULL DEFAULT 0,
  notes TEXT NULL,
  created_by BIGINT UNSIGNED NULL,
  updated_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_device_category FOREIGN KEY (category_id) REFERENCES device_categories(id),
  CONSTRAINT fk_device_location FOREIGN KEY (location_id) REFERENCES locations(id),
  CONSTRAINT fk_device_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_device_updated_by FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_device_status (condition_status, operational_status),
  INDEX idx_device_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE criteria (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  criterion_key VARCHAR(10) NOT NULL UNIQUE,
  name VARCHAR(160) NOT NULL,
  description TEXT NULL,
  attribute_type ENUM('benefit','cost') NOT NULL,
  input_type ENUM('scale_1_5','currency_idr') NOT NULL DEFAULT 'scale_1_5',
  weight DECIMAL(7,5) NOT NULL,
  sort_order INT NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  CHECK (weight >= 0),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE assessment_periods (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(160) NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 0,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_period_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  CHECK (end_date >= start_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE assessment_scale_guides (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  criterion_id BIGINT UNSIGNED NOT NULL,
  score TINYINT UNSIGNED NOT NULL,
  label VARCHAR(100) NOT NULL,
  description VARCHAR(255) NOT NULL,
  min_value DECIMAL(15,2) NULL,
  max_value DECIMAL(15,2) NULL,
  UNIQUE KEY uq_criterion_score (criterion_id, score),
  CONSTRAINT fk_scale_criterion FOREIGN KEY (criterion_id) REFERENCES criteria(id) ON DELETE CASCADE,
  CHECK (score BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE assessments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  period_id BIGINT UNSIGNED NOT NULL,
  device_id BIGINT UNSIGNED NOT NULL,
  technician_id BIGINT UNSIGNED NOT NULL,
  assessment_date DATETIME NOT NULL,
  damage_notes TEXT NULL,
  status ENUM('draft','submitted','assessed','superseded') NOT NULL DEFAULT 'draft',
  submitted_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_assessment_period FOREIGN KEY (period_id) REFERENCES assessment_periods(id),
  CONSTRAINT fk_assessment_device FOREIGN KEY (device_id) REFERENCES peripheral_devices(id),
  CONSTRAINT fk_assessment_technician FOREIGN KEY (technician_id) REFERENCES users(id),
  INDEX idx_assessment_period_status (period_id, status),
  INDEX idx_assessment_device_date (device_id, assessment_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE assessment_scores (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  assessment_id BIGINT UNSIGNED NOT NULL,
  criterion_id BIGINT UNSIGNED NOT NULL,
  numeric_value DECIMAL(15,2) NOT NULL,
  notes VARCHAR(255) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_assessment_criterion (assessment_id, criterion_id),
  CONSTRAINT fk_score_assessment FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE CASCADE,
  CONSTRAINT fk_score_criterion FOREIGN KEY (criterion_id) REFERENCES criteria(id),
  CHECK (numeric_value >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE damage_documentation (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id BIGINT UNSIGNED NOT NULL,
  assessment_id BIGINT UNSIGNED NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  original_filename VARCHAR(255) NOT NULL,
  storage_path VARCHAR(500) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  file_size_bytes BIGINT UNSIGNED NOT NULL,
  caption TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_doc_device FOREIGN KEY (device_id) REFERENCES peripheral_devices(id),
  CONSTRAINT fk_doc_assessment FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE SET NULL,
  CONSTRAINT fk_doc_user FOREIGN KEY (uploaded_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE repair_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id BIGINT UNSIGNED NOT NULL,
  assessment_id BIGINT UNSIGNED NULL,
  action_type ENUM('inspection','repair','upgrade','replacement','maintenance') NOT NULL,
  problem_description TEXT NOT NULL,
  action_taken TEXT NULL,
  estimated_cost DECIMAL(15,2) NOT NULL DEFAULT 0,
  actual_cost DECIMAL(15,2) NULL,
  status ENUM('planned','in_progress','completed','cancelled') NOT NULL DEFAULT 'planned',
  handler_id BIGINT UNSIGNED NULL,
  opened_at DATETIME NOT NULL,
  completed_at DATETIME NULL,
  created_by BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_history_device FOREIGN KEY (device_id) REFERENCES peripheral_devices(id),
  CONSTRAINT fk_history_assessment FOREIGN KEY (assessment_id) REFERENCES assessments(id) ON DELETE SET NULL,
  CONSTRAINT fk_history_handler FOREIGN KEY (handler_id) REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT fk_history_creator FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_history_status (status, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE saw_runs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  period_id BIGINT UNSIGNED NOT NULL,
  run_by BIGINT UNSIGNED NOT NULL,
  criteria_snapshot JSON NOT NULL,
  weights_snapshot JSON NOT NULL,
  status ENUM('completed','failed') NOT NULL DEFAULT 'completed',
  run_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_sawrun_period FOREIGN KEY (period_id) REFERENCES assessment_periods(id),
  CONSTRAINT fk_sawrun_user FOREIGN KEY (run_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE saw_run_results (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  saw_run_id BIGINT UNSIGNED NOT NULL,
  device_id BIGINT UNSIGNED NOT NULL,
  assessment_id BIGINT UNSIGNED NOT NULL,
  preference_value DECIMAL(12,8) NOT NULL,
  rank_position INT NOT NULL,
  priority_band ENUM('Rendah','Sedang','Tinggi') NOT NULL,
  normalized_values JSON NOT NULL,
  recommendation VARCHAR(100) NOT NULL,
  recommendation_reason TEXT NOT NULL,
  decision_status ENUM('pending','approved','rejected','deferred') NOT NULL DEFAULT 'pending',
  decision_by BIGINT UNSIGNED NULL,
  decision_at DATETIME NULL,
  decision_note TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_run_device (saw_run_id, device_id),
  CONSTRAINT fk_result_run FOREIGN KEY (saw_run_id) REFERENCES saw_runs(id) ON DELETE CASCADE,
  CONSTRAINT fk_result_device FOREIGN KEY (device_id) REFERENCES peripheral_devices(id),
  CONSTRAINT fk_result_assessment FOREIGN KEY (assessment_id) REFERENCES assessments(id),
  CONSTRAINT fk_result_decider FOREIGN KEY (decision_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_result_band (priority_band, rank_position)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE notifications (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  device_id BIGINT UNSIGNED NULL,
  notification_type VARCHAR(60) NOT NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  target_url VARCHAR(500) NULL,
  read_at DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_notification_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_notification_device FOREIGN KEY (device_id) REFERENCES peripheral_devices(id) ON DELETE SET NULL,
  INDEX idx_notification_user_read (user_id, read_at, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE activity_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  actor_id BIGINT UNSIGNED NULL,
  action_key VARCHAR(100) NOT NULL,
  entity_type VARCHAR(100) NOT NULL,
  entity_id VARCHAR(80) NULL,
  summary VARCHAR(500) NOT NULL,
  metadata JSON NULL,
  ip_address VARCHAR(45) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_log_actor FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_activity_entity (entity_type, entity_id),
  INDEX idx_activity_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE system_settings (
  setting_key VARCHAR(100) NOT NULL PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_setting_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT INTO users (id, username, email, full_name, password_hash, role, is_active) VALUES
(1,'admin.demo','admin.demo@example.test','Admin Demo','pbkdf2_sha256$210000$d3a19f42c65e4b7780b2d9e1f0376a5c$a4fa61995236c34317166087215a454b037056de4f49e4fe957687e975c05c06','admin',1),
(2,'teknisi.demo','teknisi.demo@example.test','Teknisi Demo','pbkdf2_sha256$210000$d3a19f42c65e4b7780b2d9e1f0376a5c$a4fa61995236c34317166087215a454b037056de4f49e4fe957687e975c05c06','teknisi',1),
(3,'pimpinan.demo','pimpinan.demo@example.test','Pimpinan Demo','pbkdf2_sha256$210000$d3a19f42c65e4b7780b2d9e1f0376a5c$a4fa61995236c34317166087215a454b037056de4f49e4fe957687e975c05c06','pimpinan',1);

INSERT INTO device_categories (id,name,description) VALUES
(1,'Keyboard','Perangkat input keyboard'),(2,'Monitor','Perangkat tampilan'),(3,'Mouse','Perangkat input mouse'),(4,'Printer','Perangkat cetak');
INSERT INTO locations (id,name,description) VALUES
(1,'Lab Utama','Ruang praktikum utama'),(2,'Ruang Administrasi','Area administrasi'),(3,'Lab Tambahan','Ruang praktikum tambahan');

INSERT INTO criteria (id,criterion_key,name,description,attribute_type,input_type,weight,sort_order,is_active) VALUES
(1,'C1','Tingkat Kerusakan','Skor 1 ringan hingga 5 kritis','benefit','scale_1_5',0.25000,1,1),
(2,'C2','Usia Perangkat','Skor berdasarkan rentang usia perangkat','benefit','scale_1_5',0.10000,2,1),
(3,'C3','Frekuensi Gangguan','Skor berdasarkan jumlah gangguan pada periode aktif','benefit','scale_1_5',0.20000,3,1),
(4,'C4','Estimasi Biaya Perbaikan','Biaya perkiraan dalam Rupiah; tipe cost','cost','currency_idr',0.15000,4,1),
(5,'C5','Dampak terhadap Kegiatan Laboratorium','Skor dampak kegiatan lab','benefit','scale_1_5',0.20000,5,1),
(6,'C6','Ketersediaan Suku Cadang','Skor ketersediaan suku cadang','benefit','scale_1_5',0.05000,6,1),
(7,'C7','Kelayakan Perbaikan','Skor kelayakan teknis/ekonomis perbaikan','benefit','scale_1_5',0.05000,7,1);

INSERT INTO assessment_scale_guides (criterion_id,score,label,description) VALUES
(1,1,'Ringan','Tidak mengganggu operasi'),(1,2,'Ringan','Gangguan kecil'),(1,3,'Sedang','Fungsi sebagian terganggu'),(1,4,'Berat','Fungsi utama terganggu'),(1,5,'Kritis','Tidak berfungsi atau menghambat kegiatan utama'),
(2,1,'< 1 tahun','Perangkat relatif baru'),(2,2,'1–2 tahun','Usia 1 sampai 2 tahun'),(2,3,'3–4 tahun','Usia 3 sampai 4 tahun'),(2,4,'5–6 tahun','Usia 5 sampai 6 tahun'),(2,5,'> 6 tahun','Usia di atas 6 tahun'),
(3,1,'0 kejadian','Tidak ada gangguan dalam periode'),(3,2,'1 kejadian','Satu gangguan'),(3,3,'2–3 kejadian','Dua atau tiga gangguan'),(3,4,'4–5 kejadian','Empat atau lima gangguan'),(3,5,'≥ 6 kejadian','Enam gangguan atau lebih'),
(5,1,'Hampir tidak berdampak','Kegiatan tetap berjalan'),(5,2,'Dampak terbatas','Gangguan kecil pada sebagian pengguna'),(5,3,'Dampak sedang','Sebagian kegiatan terhambat'),(5,4,'Dampak tinggi','Beberapa sesi terganggu'),(5,5,'Kritis','Kegiatan lab terhenti/terdampak besar'),
(6,1,'Tidak tersedia','Suku cadang tidak tersedia'),(6,2,'Sangat sulit','Sangat sulit diperoleh'),(6,3,'Bisa dipesan','Memerlukan pemesanan'),(6,4,'Tersedia dengan waktu tunggu','Ada pemasok tetapi perlu waktu'),(6,5,'Mudah tersedia','Tersedia dengan mudah'),
(7,1,'Tidak layak','Hampir tidak ekonomis/tidak bisa diperbaiki'),(7,2,'Kelayakan rendah','Risiko atau biaya perbaikan tinggi'),(7,3,'Layak dengan syarat','Perlu pemeriksaan/komponen tertentu'),(7,4,'Layak','Perbaikan cukup memungkinkan'),(7,5,'Sangat layak','Perbaikan sangat memungkinkan');

INSERT INTO assessment_periods (id,name,start_date,end_date,is_active,created_by) VALUES
(1,'Penilaian Demo Oktober 2026','2026-10-01','2026-10-31',1,1);

INSERT INTO peripheral_devices (id,code,name,category_id,brand,model,specification,location_id,acquisition_date,condition_status,operational_status,purchase_value,created_by,updated_by) VALUES
(1,'KB-001','Keyboard Lab A-01',1,'Logitech','K120','USB, full-size',1,'2021-02-15','rusak_berat','perlu_pemeriksaan',175000,1,1),
(2,'MN-004','Monitor Lab A-04',2,'AOC','E970SWN','18.5 inch, VGA',1,'2019-08-10','rusak_ringan','perlu_pemeriksaan',950000,1,1),
(3,'MS-008','Mouse Lab A-08',3,'Logitech','B100','USB optical',1,'2024-03-02','baik','aktif',85000,1,1),
(4,'PR-002','Printer Administrasi',4,'Epson','L3210','Ink tank, USB',2,'2022-06-20','perlu_perhatian','perlu_pemeriksaan',2450000,1,1),
(5,'MN-011','Monitor Lab B-03',2,'Samsung','S19A10','19 inch, VGA',3,'2018-01-12','rusak_berat','dalam_perbaikan',900000,1,1),
(6,'MS-012','Mouse Lab B-04',3,'Fantech','OP1','USB optical',3,'2024-11-18','baik','aktif',120000,1,1);

INSERT INTO assessments (id,period_id,device_id,technician_id,assessment_date,damage_notes,status,submitted_at) VALUES
(1,1,1,2,'2026-10-08 09:00:00','Beberapa tombol tidak merespons dan kabel perlu diperiksa.','submitted','2026-10-08 09:30:00'),
(2,1,2,2,'2026-10-08 09:45:00','Layar sesekali berkedip.','submitted','2026-10-08 10:00:00'),
(3,1,3,2,'2026-10-08 10:15:00','Masih berfungsi normal; penilaian berkala.','submitted','2026-10-08 10:20:00'),
(4,1,4,2,'2026-10-09 09:00:00','Hasil cetak tidak konsisten.','submitted','2026-10-09 09:30:00'),
(5,1,5,2,'2026-10-09 10:00:00','Layar redup dan komponen pengganti sulit didapat.','submitted','2026-10-09 10:30:00'),
(6,1,6,2,'2026-10-09 11:00:00','Berfungsi normal.','submitted','2026-10-09 11:15:00');

INSERT INTO assessment_scores (assessment_id,criterion_id,numeric_value) VALUES
(1,1,5),
(1,2,4),
(1,3,5),
(1,4,280000),
(1,5,5),
(1,6,5),
(1,7,5),
(2,1,4),
(2,2,5),
(2,3,4),
(2,4,450000),
(2,5,4),
(2,6,4),
(2,7,4),
(3,1,2),
(3,2,2),
(3,3,1),
(3,4,80000),
(3,5,2),
(3,6,5),
(3,7,5),
(4,1,3),
(4,2,3),
(4,3,3),
(4,4,180000),
(4,5,3),
(4,6,4),
(4,7,4),
(5,1,4),
(5,2,4),
(5,3,4),
(5,4,350000),
(5,5,4),
(5,6,2),
(5,7,2),
(6,1,1),
(6,2,2),
(6,3,1),
(6,4,60000),
(6,5,1),
(6,6,5),
(6,7,5);

INSERT INTO saw_runs (id,period_id,run_by,criteria_snapshot,weights_snapshot,status,run_at) VALUES (1,1,1,'[{"key":"C1","name":"Tingkat Kerusakan","type":"benefit","weight":0.25},{"key":"C2","name":"Usia Perangkat","type":"benefit","weight":0.1},{"key":"C3","name":"Frekuensi Gangguan","type":"benefit","weight":0.2},{"key":"C4","name":"Estimasi Biaya Perbaikan","type":"cost","weight":0.15},{"key":"C5","name":"Dampak terhadap Kegiatan Laboratorium","type":"benefit","weight":0.2},{"key":"C6","name":"Ketersediaan Suku Cadang","type":"benefit","weight":0.05},{"key":"C7","name":"Kelayakan Perbaikan","type":"benefit","weight":0.05}]','{"C1":0.25,"C2":0.1,"C3":0.2,"C4":0.15,"C5":0.2,"C6":0.05,"C7":0.05}','completed','2026-10-10 10:00:00');
INSERT INTO saw_run_results (saw_run_id,device_id,assessment_id,preference_value,rank_position,priority_band,normalized_values,recommendation,recommendation_reason,decision_status,decision_by,decision_at,decision_note) VALUES
(1,1,1,0.86214286,1,'Tinggi','{"C1":1.0,"C2":0.8,"C3":1.0,"C4":0.21428571428571427,"C5":1.0,"C6":1.0,"C7":1.0}','Perlu Diperbaiki — Prioritas Tinggi','Skor prioritas tinggi dan tidak memenuhi aturan kandidat upgrade.','pending',NULL,NULL,NULL),
(1,2,2,0.72000000,2,'Tinggi','{"C1":0.8,"C2":1.0,"C3":0.8,"C4":0.13333333333333333,"C5":0.8,"C6":0.8,"C7":0.8}','Perlu Diperbaiki — Prioritas Tinggi','Skor prioritas tinggi dan tidak memenuhi aturan kandidat upgrade.','pending',NULL,NULL,NULL),
(1,5,5,0.66571429,3,'Sedang','{"C1":0.8,"C2":0.8,"C3":0.8,"C4":0.17142857142857143,"C5":0.8,"C6":0.4,"C7":0.4}','Kandidat Upgrade/Penggantian','Kelayakan perbaikan rendah atau kerusakan tinggi dengan suku cadang sulit tersedia.','pending',NULL,NULL,NULL),
(1,4,4,0.58000000,4,'Sedang','{"C1":0.6,"C2":0.6,"C3":0.6,"C4":0.3333333333333333,"C5":0.6,"C6":0.8,"C7":0.8}','Perlu Diperbaiki — Terjadwal','Skor sedang, kerusakan sedang/berat, dan masih layak diperbaiki.','pending',NULL,NULL,NULL),
(1,3,3,0.47250000,5,'Sedang','{"C1":0.4,"C2":0.4,"C3":0.2,"C4":0.75,"C5":0.4,"C6":1.0,"C7":1.0}','Perlu Pemeriksaan Lanjutan','Kombinasi nilai belum memenuhi aturan rekomendasi lain.','pending',NULL,NULL,NULL),
(1,6,6,0.42000000,6,'Sedang','{"C1":0.2,"C2":0.4,"C3":0.2,"C4":1.0,"C5":0.2,"C6":1.0,"C7":1.0}','Perlu Pemeriksaan Lanjutan','Kombinasi nilai belum memenuhi aturan rekomendasi lain.','pending',NULL,NULL,NULL);

INSERT INTO notifications (user_id,device_id,notification_type,title,message,target_url) VALUES
(1,1,'recommendation_pending','Rekomendasi menunggu keputusan','Ada hasil penilaian perangkat yang menunggu tinjauan Pimpinan.','/recommendations/1'),
(2,2,'inspection_due','Pemeriksaan perangkat','Periksa ulang kondisi monitor Lab A-04.','/devices/2');

INSERT INTO activity_logs (actor_id,action_key,entity_type,entity_id,summary,metadata) VALUES
(1,'saw.run.completed','saw_run','1','Menjalankan perhitungan SAW untuk periode demo',JSON_OBJECT('period_id',1,'demo',true));

INSERT INTO system_settings (setting_key,setting_value,updated_by) VALUES
('lab_identity',JSON_OBJECT('name','Lab Komputer Ponpes Al Ihsan Baron','location','Bogor'),1),
('priority_thresholds',JSON_OBJECT('low_max',0.39,'medium_max',0.69,'high_min',0.70),1),
('saw_rules',JSON_OBJECT('c7_upgrade_max',2,'c1_high_min',4,'c6_low_max',2),1);

-- Untuk development saja. Password demo: Demo@12345. Ganti sebelum deploy.
