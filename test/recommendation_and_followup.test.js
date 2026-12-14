import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';

test.after(async () => {
  await pool.end();
});

test('Phase 6: Recommendations, Leadership Decisions, Repair History & Follow-up Lifecycle', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  let createdFollowUpId = null;

  try {
    // 1. Log in Admin, Pimpinan, Teknisi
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

    // 2. GET /recommendations: All roles can list recommendations
    const resRecs = await fetch(`${baseUrl}/recommendations?saw_run_id=1`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resRecs.status, 200);
    const recs = (await resRecs.json()).data;
    assert.equal(recs.length, 6);
    assert.equal(recs[0].device_code, 'KB-001');
    assert.equal(recs[0].priority_band, 'Tinggi');

    // 3. RBAC: Teknisi cannot make leadership decisions
    const resTeknisiDecision = await fetch(`${baseUrl}/recommendations/${recs[0].id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        decision_status: 'approved',
        decision_note: 'Unauthorized attempt',
      }),
    });
    assert.equal(resTeknisiDecision.status, 403, 'Teknisi must be rejected with 403');

    // 4. Validation: Reject invalid decision status
    const resInvalidStatus = await fetch(`${baseUrl}/recommendations/${recs[0].id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanToken}`,
      },
      body: JSON.stringify({
        decision_status: 'invalid_status_xyz',
      }),
    });
    assert.equal(resInvalidStatus.status, 400);

    // 5. Pimpinan approves recommendation 1 and creates automated follow-up
    const resApprove = await fetch(`${baseUrl}/recommendations/${recs[0].id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanToken}`,
      },
      body: JSON.stringify({
        decision_status: 'approved',
        decision_note: 'Disetujui untuk perbaikan segera oleh teknisi lab.',
        create_follow_up: true,
      }),
    });
    assert.equal(resApprove.status, 200);
    const approveData = (await resApprove.json()).data;
    assert.equal(approveData.decision_status, 'approved');
    assert.ok(approveData.follow_up_id);
    createdFollowUpId = approveData.follow_up_id;

    // Verify in database: recommendation is approved
    const [recRows] = await pool.query('SELECT decision_status, decision_by, decision_note FROM saw_run_results WHERE id = ?', [recs[0].id]);
    assert.equal(recRows[0].decision_status, 'approved');
    assert.ok(recRows[0].decision_note.includes('Disetujui'));

    // Verify device operational status became 'dalam_perbaikan'
    const [devRows] = await pool.query('SELECT operational_status FROM peripheral_devices WHERE id = ?', [recs[0].device_id]);
    assert.equal(devRows[0].operational_status, 'dalam_perbaikan');

    // 6. Follow-up Lifecycle: Teknisi updates progress
    // Step A: In Progress
    const resProgress = await fetch(`${baseUrl}/repair-history/${createdFollowUpId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        status: 'in_progress',
        action_taken: 'Membongkar keyboard, mengecek jalur PCB dan konektor.',
      }),
    });
    assert.equal(resProgress.status, 200);

    // Step B: Completed
    const resComplete = await fetch(`${baseUrl}/repair-history/${createdFollowUpId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        status: 'completed',
        action_taken: 'Penggantian tombol switch, pembersihan membran, dan perbaikan jalur fleksibel. Telah diuji normal.',
        actual_cost: 275000,
        update_device_condition: true,
        new_condition_status: 'baik',
      }),
    });
    assert.equal(resComplete.status, 200);

    // Verify device restored to 'baik' and 'aktif'
    const [devRestored] = await pool.query('SELECT condition_status, operational_status FROM peripheral_devices WHERE id = ?', [recs[0].device_id]);
    assert.equal(devRestored[0].condition_status, 'baik');
    assert.equal(devRestored[0].operational_status, 'aktif');

    // 7. Pimpinan defers recommendation 2
    const resDefer = await fetch(`${baseUrl}/recommendations/${recs[1].id}/decision`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanToken}`,
      },
      body: JSON.stringify({
        decision_status: 'deferred',
        decision_note: 'Ditunda menunggu realisasi anggaran lab bulan depan.',
        create_follow_up: false,
      }),
    });
    assert.equal(resDefer.status, 200);
    const deferData = (await resDefer.json()).data;
    assert.equal(deferData.decision_status, 'deferred');

    // 8. Notifications: check and mark as read
    const resNotif = await fetch(`${baseUrl}/notifications`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resNotif.status, 200);
    const notifData = (await resNotif.json()).data;
    assert.ok(Array.isArray(notifData.items));

    if (notifData.items.length > 0) {
      const firstId = notifData.items[0].id;
      const resRead = await fetch(`${baseUrl}/notifications/${firstId}/read`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${teknisiToken}` },
      });
      assert.equal(resRead.status, 200);
    }
  } finally {
    // Reset test data so demo database stays clean
    try {
      if (createdFollowUpId) {
        await pool.query('DELETE FROM repair_history WHERE id = ?', [createdFollowUpId]);
      }
      // Reset recs 1 and 2 to pending
      await pool.query("UPDATE saw_run_results SET decision_status = 'pending', decision_by = NULL, decision_at = NULL, decision_note = NULL WHERE id IN (1, 2)");
      // Reset device 1 condition
      await pool.query("UPDATE peripheral_devices SET condition_status = 'rusak_ringan', operational_status = 'aktif' WHERE id = 1");
    } catch (e) {
      // ignore
    }
    server.close();
  }
});
