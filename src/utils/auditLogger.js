import { pool } from '../config/db.js';

/**
 * Records an auditable activity entry into the activity_logs table.
 */
export const logActivity = async ({
  actorId = null,
  actionKey,
  entityType,
  entityId = null,
  summary,
  metadata = null,
  ipAddress = null,
}) => {
  try {
    const metaJson = metadata ? JSON.stringify(metadata) : null;
    await pool.query(
      `INSERT INTO activity_logs (actor_id, action_key, entity_type, entity_id, summary, metadata, ip_address)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [actorId, actionKey, entityType, entityId ? String(entityId) : null, summary, metaJson, ipAddress]
    );
  } catch (err) {
    // Non-blocking for primary transaction, but logged safely
    console.error('[AuditLog] Failed to record activity log:', err.message);
  }
};
