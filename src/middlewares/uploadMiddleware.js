import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { config } from '../config/env.js';

const uploadDamageDir = path.join(config.upload.dir, 'damage_docs');
if (!fs.existsSync(uploadDamageDir)) {
  fs.mkdirSync(uploadDamageDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDamageDir);
  },
  filename: (req, file, cb) => {
    // Generate safe, non-guessable filename
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    const randomHex = crypto.randomBytes(8).toString('hex');
    const fileName = `damage_${Date.now()}_${randomHex}${safeExt}`;
    cb(null, fileName);
  },
});

const fileFilter = (req, file, cb) => {
  if (config.upload.allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error('Tipe berkas tidak diizinkan. Hanya gambar JPG, PNG, atau WEBP yang diperbolehkan.');
    error.code = 'INVALID_FILE_TYPE';
    error.status = 400;
    cb(error, false);
  }
};

export const uploadDamageDoc = multer({
  storage,
  limits: {
    fileSize: config.upload.maxSizeBytes,
    files: 1,
  },
  fileFilter,
});

// Branding Logo Storage
const uploadBrandingDir = path.join(config.upload.dir, 'branding');
if (!fs.existsSync(uploadBrandingDir)) {
  fs.mkdirSync(uploadBrandingDir, { recursive: true });
}

const logoStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadBrandingDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.png';
    const randomHex = crypto.randomBytes(6).toString('hex');
    const fileName = `logo_${Date.now()}_${randomHex}${safeExt}`;
    cb(null, fileName);
  },
});

export const uploadLogo = multer({
  storage: logoStorage,
  limits: {
    fileSize: config.upload.maxSizeBytes,
    files: 1,
  },
  fileFilter,
});

// Login Background Image Storage
const loginBgStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadBrandingDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    const randomHex = crypto.randomBytes(6).toString('hex');
    const fileName = `login_bg_${Date.now()}_${randomHex}${safeExt}`;
    cb(null, fileName);
  },
});

export const uploadLoginBg = multer({
  storage: loginBgStorage,
  limits: {
    fileSize: config.upload.maxSizeBytes,
    files: 1,
  },
  fileFilter,
});

// Device Excel / CSV Import (in-memory only, never written/executed on disk)
const importFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedExts = ['.xlsx', '.csv'];
  const allowedMimes = [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
    'text/csv',
    'text/plain',
    'application/octet-stream',
  ];

  if (allowedExts.includes(ext) && (allowedMimes.includes(file.mimetype) || !file.mimetype)) {
    cb(null, true);
  } else {
    const error = new Error('Format berkas tidak didukung. Unggah berkas Excel (.xlsx) atau CSV (.csv) sesuai template.');
    error.code = 'INVALID_FILE_TYPE';
    error.status = 400;
    cb(error, false);
  }
};

export const uploadDeviceImport = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 5 * 1024 * 1024, // 5 MB
    files: 1,
  },
  fileFilter: importFileFilter,
});
