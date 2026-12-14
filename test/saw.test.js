import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';
import { computeSAW, getPriorityBand, getRecommendation } from '../src/utils/sawEngine.js';

test.after(async () => {
  await pool.end();
});

test('SAW Engine Unit Math: Benefit, Cost, Zero Cost, and Deterministic Benchmark', () => {
  // Test Priority Bands
  assert.equal(getPriorityBand(0.86), 'Tinggi');
  assert.equal(getPriorityBand(0.70), 'Tinggi');
  assert.equal(getPriorityBand(0.69), 'Sedang');
  assert.equal(getPriorityBand(0.40), 'Sedang');
  assert.equal(getPriorityBand(0.39), 'Rendah');
  assert.equal(getPriorityBand(0.15), 'Rendah');

  // Test Rules
  // Rule 1: C7 <= 2 OR (C1 >= 4 AND C6 <= 2)
  const recUpgrade1 = getRecommendation({
    priorityBand: 'Sedang',
    rawScores: { C1: 4, C2: 4, C3: 4, C4: 350000, C5: 4, C6: 2, C7: 2 },
  });
  assert.equal(recUpgrade1.recommendation, 'Kandidat Upgrade/Penggantian');

  // Rule 2: Tinggi & Rule 1 false
  const recTinggi = getRecommendation({
    priorityBand: 'Tinggi',
    rawScores: { C1: 5, C2: 4, C3: 5, C4: 280000, C5: 5, C6: 5, C7: 5 },
  });
  assert.equal(recTinggi.recommendation, 'Perlu Diperbaiki — Prioritas Tinggi');

  // Rule 3: Sedang, C1 >= 3, C7 >= 3
  const recTerjadwal = getRecommendation({
    priorityBand: 'Sedang',
    rawScores: { C1: 3, C2: 3, C3: 3, C4: 180000, C5: 3, C6: 4, C7: 4 },
  });
  assert.equal(recTerjadwal.recommendation, 'Perlu Diperbaiki — Terjadwal');

  // Rule 4: Rendah, C1 <= 2, C5 <= 2
  const recRutin = getRecommendation({
    priorityBand: 'Rendah',
    rawScores: { C1: 1, C2: 2, C3: 1, C4: 10000, C5: 1, C6: 5, C7: 5 },
  });
  assert.equal(recRutin.recommendation, 'Layak Digunakan / Pantau Rutin');

  // Rule 5: Fallback
  const recLanjutan = getRecommendation({
    priorityBand: 'Sedang',
    rawScores: { C1: 2, C2: 2, C3: 1, C4: 80000, C5: 2, C6: 5, C7: 5 },
  });
  assert.equal(recLanjutan.recommendation, 'Perlu Pemeriksaan Lanjutan');

  // Cost zero handling test
  const testZeroCostCriteria = [
    { key: 'C1', name: 'Benefit', type: 'benefit', weight: 0.5 },
    { key: 'C4', name: 'Cost', type: 'cost', weight: 0.5 },
  ];
  const testZeroCostAlts = [
    { device_id: 1, device_code: 'D-01', scores: { C1: 10, C4: 0 } },
    { device_id: 2, device_code: 'D-02', scores: { C1: 10, C4: 50000 } },
  ];
  const zeroCostRun = computeSAW({
    criteria: testZeroCostCriteria,
    alternatives: testZeroCostAlts,
  });
  // D-01 with C4=0 gets normalized cost 1.0; D-02 with C4=50000 gets 0.0
  assert.equal(zeroCostRun.results[0].normalized_values.C4, 1.0);
  assert.equal(zeroCostRun.results[1].normalized_values.C4, 0.0);

  // Exact benchmark from data/dummy-data.json
  const benchmarkCriteria = [
    { key: 'C1', name: 'Tingkat Kerusakan', type: 'benefit', weight: 0.25 },
    { key: 'C2', name: 'Usia Perangkat', type: 'benefit', weight: 0.1 },
    { key: 'C3', name: 'Frekuensi Gangguan', type: 'benefit', weight: 0.2 },
    { key: 'C4', name: 'Estimasi Biaya Perbaikan', type: 'cost', weight: 0.15 },
    { key: 'C5', name: 'Dampak terhadap Kegiatan', type: 'benefit', weight: 0.2 },
    { key: 'C6', name: 'Ketersediaan Suku Cadang', type: 'benefit', weight: 0.05 },
    { key: 'C7', name: 'Kelayakan Perbaikan', type: 'benefit', weight: 0.05 },
  ];

  const benchmarkAlternatives = [
    {
      device_id: 1,
      device_code: 'KB-001',
      device_name: 'Keyboard Lab A-01',
      assessment_id: 1,
      scores: { C1: 5, C2: 4, C3: 5, C4: 280000, C5: 5, C6: 5, C7: 5 },
    },
    {
      device_id: 2,
      device_code: 'MN-004',
      device_name: 'Monitor Lab A-04',
      assessment_id: 2,
      scores: { C1: 4, C2: 5, C3: 4, C4: 450000, C5: 4, C6: 4, C7: 4 },
    },
    {
      device_id: 3,
      device_code: 'MS-008',
      device_name: 'Mouse Lab A-08',
      assessment_id: 3,
      scores: { C1: 2, C2: 2, C3: 1, C4: 80000, C5: 2, C6: 5, C7: 5 },
    },
    {
      device_id: 4,
      device_code: 'PR-002',
      device_name: 'Printer Epson L3110',
      assessment_id: 4,
      scores: { C1: 3, C2: 3, C3: 3, C4: 180000, C5: 3, C6: 4, C7: 4 },
    },
    {
      device_id: 5,
      device_code: 'MN-011',
      device_name: 'Monitor Lab B-03',
      assessment_id: 5,
      scores: { C1: 4, C2: 4, C3: 4, C4: 350000, C5: 4, C6: 2, C7: 2 },
    },
    {
      device_id: 6,
      device_code: 'MS-012',
      device_name: 'Mouse Lab B-04',
      assessment_id: 6,
      scores: { C1: 1, C2: 2, C3: 1, C4: 60000, C5: 1, C6: 5, C7: 5 },
    },
  ];

  const benchmarkResult = computeSAW({
    criteria: benchmarkCriteria,
    alternatives: benchmarkAlternatives,
  });

  assert.equal(benchmarkResult.results.length, 6);

  // Rank 1: KB-001 (0.862143)
  const r1 = benchmarkResult.results[0];
  assert.equal(r1.device_code, 'KB-001');
  assert.equal(r1.rank_position, 1);
  assert.ok(Math.abs(r1.preference_value - 0.862143) < 0.0001);
  assert.equal(r1.priority_band, 'Tinggi');
  assert.equal(r1.recommendation, 'Perlu Diperbaiki — Prioritas Tinggi');

  // Rank 2: MN-004 (0.720000)
  const r2 = benchmarkResult.results[1];
  assert.equal(r2.device_code, 'MN-004');
  assert.equal(r2.rank_position, 2);
  assert.ok(Math.abs(r2.preference_value - 0.720000) < 0.0001);
  assert.equal(r2.priority_band, 'Tinggi');
  assert.equal(r2.recommendation, 'Perlu Diperbaiki — Prioritas Tinggi');

  // Rank 3: MN-011 (0.665714)
  const r3 = benchmarkResult.results[2];
  assert.equal(r3.device_code, 'MN-011');
  assert.equal(r3.rank_position, 3);
  assert.ok(Math.abs(r3.preference_value - 0.665714) < 0.0001);
  assert.equal(r3.priority_band, 'Sedang');
  assert.equal(r3.recommendation, 'Kandidat Upgrade/Penggantian');

  // Rank 4: PR-002 (0.580000)
  const r4 = benchmarkResult.results[3];
  assert.equal(r4.device_code, 'PR-002');
  assert.equal(r4.rank_position, 4);
  assert.ok(Math.abs(r4.preference_value - 0.580000) < 0.0001);
  assert.equal(r4.priority_band, 'Sedang');
  assert.equal(r4.recommendation, 'Perlu Diperbaiki — Terjadwal');

  // Rank 5: MS-008 (0.472500)
  const r5 = benchmarkResult.results[4];
  assert.equal(r5.device_code, 'MS-008');
  assert.equal(r5.rank_position, 5);
  assert.ok(Math.abs(r5.preference_value - 0.472500) < 0.0001);
  assert.equal(r5.priority_band, 'Sedang');
  assert.equal(r5.recommendation, 'Perlu Pemeriksaan Lanjutan');

  // Rank 6: MS-012 (0.420000)
  const r6 = benchmarkResult.results[5];
  assert.equal(r6.device_code, 'MS-012');
  assert.equal(r6.rank_position, 6);
  assert.ok(Math.abs(r6.preference_value - 0.420000) < 0.0001);
  assert.equal(r6.priority_band, 'Sedang');
  assert.equal(r6.recommendation, 'Perlu Pemeriksaan Lanjutan');
});

test('SAW & Assessment API Integration: RBAC, Input Validation, Runs & History', async () => {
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

    const resLoginTeknisi = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'teknisi.demo', password: 'Demo@12345' }),
    });
    const teknisiToken = (await resLoginTeknisi.json()).data.token;

    const resLoginPimpinan = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'pimpinan.demo', password: 'Demo@12345' }),
    });
    const pimpinanToken = (await resLoginPimpinan.json()).data.token;

    // 2. GET /assessments
    const resGetAssessments = await fetch(`${baseUrl}/assessments?period_id=1`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resGetAssessments.status, 200);
    const assessments = (await resGetAssessments.json()).data;
    assert.ok(Array.isArray(assessments));
    assert.ok(assessments.length >= 6);

    // 3. POST /assessments: Validation tests
    // Invalid scale score > 5
    const resInvalidScore = await fetch(`${baseUrl}/assessments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        device_id: 1,
        period_id: 1,
        scores: [{ criterion_id: 1, numeric_value: 6 }], // C1 max is 5
      }),
    });
    assert.equal(resInvalidScore.status, 400);

    // 4. GET /saw-runs: All roles can list runs
    const resRunsTeknisi = await fetch(`${baseUrl}/saw-runs`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resRunsTeknisi.status, 200);
    const runs = (await resRunsTeknisi.json()).data;
    assert.ok(runs.length >= 1);
    assert.ok(runs.some((r) => r.id === 1), 'Seed demo run #1 must be present in runs list');

    // 5. GET /saw-runs/1: View run detail with results
    const resRunDetail = await fetch(`${baseUrl}/saw-runs/1`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resRunDetail.status, 200);
    const runDetail = (await resRunDetail.json()).data;
    assert.equal(runDetail.id, 1);
    assert.equal(runDetail.results.length, 6);
    assert.equal(runDetail.results[0].device_code, 'KB-001');
    assert.ok(runDetail.results[0].raw_scores.C1 !== undefined);
    assert.ok(runDetail.results[0].normalized_values.C1 !== undefined);

    // 6. RBAC: Teknisi cannot execute SAW run
    const resRunTeknisi = await fetch(`${baseUrl}/saw-runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({ period_id: 1 }),
    });
    assert.equal(resRunTeknisi.status, 403, 'Teknisi must be forbidden from running SAW');

    // 7. Admin executes SAW run
    const resRunAdmin = await fetch(`${baseUrl}/saw-runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ period_id: 1 }),
    });
    assert.equal(resRunAdmin.status, 201);
    const newRun = (await resRunAdmin.json()).data;
    assert.ok(newRun.id > 1);
    assert.equal(newRun.device_count, 6);
    assert.equal(newRun.results[0].device_code, 'KB-001');
    assert.equal(newRun.results[0].rank_position, 1);
  } finally {
    // Clean up test run created during testing so demo database stays clean
    try {
      await pool.query('DELETE FROM saw_runs WHERE id > 1');
    } catch (e) {
      // ignore
    }
    server.close();
  }
});
