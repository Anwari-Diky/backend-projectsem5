import { pool } from '../config/db.js';
import { logActivity } from '../utils/auditLogger.js';

/**
 * GET /api/v1/settings/public-branding
 * Public unauthenticated endpoint to retrieve branding for login page and initial load.
 */
export const getPublicBranding = async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT setting_value FROM system_settings WHERE setting_key = "app_branding"');
    let branding = {
      app_title: 'SPK Periferal',
      institution_name: 'Ponpes Al Ihsan Baron',
      logo_url: null,
      login_bg_url: null,
    };

    if (rows.length > 0) {
      try {
        const parsed = typeof rows[0].setting_value === 'string' ? JSON.parse(rows[0].setting_value) : rows[0].setting_value;
        branding = { ...branding, ...parsed };
      } catch (e) {
        // default fallback
      }
    }

    res.status(200).json({ data: branding });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/v1/settings
 */
export const getSettings = async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT setting_key, setting_value, updated_at FROM system_settings');
    const settingsMap = {};
    for (const row of rows) {
      settingsMap[row.setting_key] = typeof row.setting_value === 'string'
        ? JSON.parse(row.setting_value)
        : row.setting_value;
    }

    res.status(200).json({ data: settingsMap });
  } catch (error) {
    next(error);
  }
};

/**
 * PUT /api/v1/settings/:key (Admin only)
 */
export const updateSetting = async (req, res, next) => {
  try {
    const { key } = req.params;
    const { value } = req.body;

    if (value === undefined) {
      return res.status(400).json({
        error: { code: 'VALIDATION_ERROR', message: 'Nilai pengaturan (value) wajib disertakan', details: [] },
      });
    }

    const jsonString = JSON.stringify(value);

    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [key, jsonString, req.user.id]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'setting.updated',
      entityType: 'system_setting',
      entityId: key,
      summary: `Memperbarui pengaturan sistem: ${key}`,
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        key,
        value,
        message: `Pengaturan '${key}' berhasil diperbarui`,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/settings/logo (Admin only)
 */
export const uploadAppLogo = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: {
          code: 'FILE_MISSING',
          message: 'Berkas gambar logo wajib diunggah',
          details: [],
        },
      });
    }

    const logoPath = `/uploads/branding/${req.file.filename}`;

    const [rows] = await pool.query('SELECT setting_value FROM system_settings WHERE setting_key = "app_branding"');
    let branding = {
      app_title: 'SPK Periferal',
      institution_name: 'Ponpes Al Ihsan Baron',
      logo_url: logoPath,
    };

    if (rows.length > 0) {
      try {
        const parsed = typeof rows[0].setting_value === 'string' ? JSON.parse(rows[0].setting_value) : rows[0].setting_value;
        branding = { ...branding, ...parsed, logo_url: logoPath };
      } catch (e) {
        // use default
      }
    } else {
      branding.logo_url = logoPath;
    }

    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by)
       VALUES ('app_branding', ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [JSON.stringify(branding), req.user.id]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'setting.logo_uploaded',
      entityType: 'system_setting',
      entityId: 'app_branding',
      summary: 'Mengunggah logo aplikasi baru',
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        logo_url: logoPath,
        branding,
        message: 'Logo aplikasi berhasil diunggah dan diperbarui',
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/v1/settings/login-bg (Admin only)
 */
export const uploadLoginBackground = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        error: {
          code: 'FILE_MISSING',
          message: 'Berkas gambar latar belakang login wajib diunggah',
          details: [],
        },
      });
    }

    const bgPath = `/uploads/branding/${req.file.filename}`;

    const [rows] = await pool.query('SELECT setting_value FROM system_settings WHERE setting_key = "app_branding"');
    let branding = {
      app_title: 'SPK Periferal',
      institution_name: 'Ponpes Al Ihsan Baron',
      logo_url: null,
      login_bg_url: bgPath,
    };

    if (rows.length > 0) {
      try {
        const parsed = typeof rows[0].setting_value === 'string' ? JSON.parse(rows[0].setting_value) : rows[0].setting_value;
        branding = { ...branding, ...parsed, login_bg_url: bgPath };
      } catch (e) {
        // use default
      }
    }

    await pool.query(
      `INSERT INTO system_settings (setting_key, setting_value, updated_by)
       VALUES ('app_branding', ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by)`,
      [JSON.stringify(branding), req.user.id]
    );

    await logActivity({
      actorId: req.user.id,
      actionKey: 'setting.login_bg_uploaded',
      entityType: 'system_setting',
      entityId: 'app_branding',
      summary: 'Mengunggah gambar latar belakang halaman login',
      ipAddress: req.ip,
    });

    res.status(200).json({
      data: {
        login_bg_url: bgPath,
        branding,
        message: 'Gambar latar belakang halaman login berhasil diunggah',
      },
    });
  } catch (error) {
    next(error);
  }
};
