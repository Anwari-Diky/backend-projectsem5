import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';

test.after(async () => {
  await pool.end();
});

test('SAW Configuration: criteria, weights validation sum = 1.00, rubrics, and periods', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Log in Admin and Teknisi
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

    // 2. GET /criteria
    const resCriteria = await fetch(`${baseUrl}/criteria`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resCriteria.status, 200);
    const criteriaData = (await resCriteria.json()).data;
    assert.equal(criteriaData.items.length, 7);
    assert.equal(criteriaData.isValidTotal, true);
    assert.equal(criteriaData.totalWeight, 1.0);
    // Verify C1 to C7 keys
    assert.equal(criteriaData.items[0].criterion_key, 'C1');
    assert.equal(criteriaData.items[6].criterion_key, 'C7');

    // 3. RBAC: Teknisi cannot update weights
    const resTeknisiWeights = await fetch(`${baseUrl}/criteria/weights`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        weights: criteriaData.items.map((c) => ({ id: c.id, weight: c.weight })),
      }),
    });
    assert.equal(resTeknisiWeights.status, 403, 'Teknisi must be rejected with 403');

    // 4. Validation: Reject weights that do NOT sum to 1.00
    const invalidWeights = criteriaData.items.map((c) => ({
      id: c.id,
      weight: 0.1, // 7 * 0.1 = 0.70 != 1.00
    }));

    const resInvalidSum = await fetch(`${baseUrl}/criteria/weights`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ weights: invalidWeights }),
    });
    assert.equal(resInvalidSum.status, 400);
    const dataInvalidSum = await resInvalidSum.json();
    assert.equal(dataInvalidSum.error.code, 'INVALID_TOTAL_WEIGHT');
    assert.ok(dataInvalidSum.error.message.includes('1,00'));

    // 5. Validation: Valid weights summing to exactly 1.00 (Standard SOT weights)
    const validWeights = [
      { id: criteriaData.items[0].id, weight: 0.25 }, // C1
      { id: criteriaData.items[1].id, weight: 0.10 }, // C2
      { id: criteriaData.items[2].id, weight: 0.20 }, // C3
      { id: criteriaData.items[3].id, weight: 0.15 }, // C4
      { id: criteriaData.items[4].id, weight: 0.20 }, // C5
      { id: criteriaData.items[5].id, weight: 0.05 }, // C6
      { id: criteriaData.items[6].id, weight: 0.05 }, // C7
    ];

    const resValidUpdate = await fetch(`${baseUrl}/criteria/weights`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ weights: validWeights }),
    });
    assert.equal(resValidUpdate.status, 200);
    const dataValidUpdate = await resValidUpdate.json();
    assert.equal(dataValidUpdate.data.totalWeight, 1.0);

    // 6. GET /assessment-scales (accessible by Teknisi as guideline)
    const resScales = await fetch(`${baseUrl}/assessment-scales`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resScales.status, 200);
    const scalesData = (await resScales.json()).data;
    assert.ok(scalesData.length > 0);
    assert.ok(scalesData.some((s) => s.criterion_key === 'C1' && s.score === 5));

    // 7. Assessment Periods
    const resPeriods = await fetch(`${baseUrl}/assessment-periods`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resPeriods.status, 200);
    const periodsData = (await resPeriods.json()).data;
    assert.ok(periodsData.length >= 1);

    // Active period check
    const resActivePeriod = await fetch(`${baseUrl}/assessment-periods/active`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resActivePeriod.status, 200);
    const activePeriod = (await resActivePeriod.json()).data;
    assert.ok(activePeriod);
    assert.equal(activePeriod.is_active, 1);

    // 8. GET /settings
    const resSettings = await fetch(`${baseUrl}/settings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resSettings.status, 200);
    const settingsData = (await resSettings.json()).data;
    assert.ok(settingsData.priority_thresholds);
    assert.equal(settingsData.priority_thresholds.high_min, 0.70);

    // 9. GET /settings/public-branding (Unauthenticated)
    const resPublicBranding = await fetch(`${baseUrl}/settings/public-branding`);
    assert.equal(resPublicBranding.status, 200);
    const publicBranding = (await resPublicBranding.json()).data;
    assert.ok(publicBranding.app_title);
    assert.ok(publicBranding.institution_name);
  } finally {
    server.close();
  }
});
