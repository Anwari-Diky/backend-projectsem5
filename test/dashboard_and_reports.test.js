import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';

test.after(async () => {
  await pool.end();
});

test('Phase 7: Dashboard Aggregations, Reports & CSV Export, and Activity Logs RBAC', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Log in users
    const resLoginAdmin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin.demo', password: 'Demo@12345' }),
    });
    const adminToken = (await resLoginAdmin.json()).data.token;

    const resLoginPimpinan = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'pimpinan.demo', password: 'Demo@12345' }),
    });
    const pimpinanToken = (await resLoginPimpinan.json()).data.token;

    const resLoginTeknisi = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'teknisi.demo', password: 'Demo@12345' }),
    });
    const teknisiToken = (await resLoginTeknisi.json()).data.token;

    // 2. GET /dashboard/stats: All roles can access
    const resDashboard = await fetch(`${baseUrl}/dashboard/stats`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resDashboard.status, 200);
    const dashData = (await resDashboard.json()).data;
    assert.ok(dashData.devices.total >= 6);
    assert.ok(dashData.devices.conditions.baik !== undefined);
    assert.ok(dashData.devices.conditions.rusak_ringan !== undefined);
    assert.ok(dashData.repairs.counts.planned !== undefined);
    assert.ok(Array.isArray(dashData.recent_activities));

    // 3. GET /reports/data: Admin & Pimpinan can access
    // Type: inventory
    const resRepInventory = await fetch(`${baseUrl}/reports/data?type=inventory`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resRepInventory.status, 200);
    const repInv = (await resRepInventory.json()).data;
    assert.equal(repInv.type, 'inventory');
    assert.ok(repInv.items.length >= 6);

    // Type: saw_ranking
    const resRepSaw = await fetch(`${baseUrl}/reports/data?type=saw_ranking&period_id=1`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resRepSaw.status, 200);
    const repSaw = (await resRepSaw.json()).data;
    assert.equal(repSaw.type, 'saw_ranking');
    assert.ok(repSaw.items.length >= 6);
    assert.equal(repSaw.items[0].device_code, 'KB-001');

    // Type: repairs
    const resRepRepairs = await fetch(`${baseUrl}/reports/data?type=repairs`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resRepRepairs.status, 200);
    const repRepairs = (await resRepRepairs.json()).data;
    assert.equal(repRepairs.type, 'repairs');
    assert.ok(Array.isArray(repRepairs.items));

    // RBAC: Teknisi cannot view reports
    const resRepTeknisi = await fetch(`${baseUrl}/reports/data?type=inventory`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resRepTeknisi.status, 403, 'Teknisi must be rejected from reports with 403');

    // 4. GET /reports/export/csv: Download CSV with UTF-8 BOM
    const resCsv = await fetch(`${baseUrl}/reports/export/csv?type=saw_ranking&period_id=1`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resCsv.status, 200);
    assert.ok(resCsv.headers.get('content-type').includes('text/csv'));
    assert.ok(resCsv.headers.get('content-disposition').includes('attachment; filename="laporan_saw_ranking_'));
    const arrayBuffer = await resCsv.arrayBuffer();
    const buf = Buffer.from(arrayBuffer);
    // Verify UTF-8 BOM on wire (0xEF, 0xBB, 0xBF)
    assert.equal(buf[0], 0xef);
    assert.equal(buf[1], 0xbb);
    assert.equal(buf[2], 0xbf);
    const csvText = buf.toString('utf-8');
    assert.ok(csvText.includes('KB-001'));

    // 5. GET /activity-logs: Audit trail explorer
    const resLogsAdmin = await fetch(`${baseUrl}/activity-logs?page=1&limit=10`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resLogsAdmin.status, 200);
    const logsData = (await resLogsAdmin.json()).data;
    assert.ok(Array.isArray(logsData.items));
    assert.ok(logsData.pagination.total >= 1);

    // Pimpinan can view audit trail
    const resLogsPimpinan = await fetch(`${baseUrl}/activity-logs`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resLogsPimpinan.status, 200);

    // RBAC: Teknisi cannot view audit trail
    const resLogsTeknisi = await fetch(`${baseUrl}/activity-logs`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resLogsTeknisi.status, 403, 'Teknisi must be rejected from activity logs with 403');
  } finally {
    server.close();
  }
});
