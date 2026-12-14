import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';
import { createRateLimiter, resetRateLimiterStore } from '../src/middlewares/rateLimiter.js';
import express from 'express';

test.after(async () => {
  await pool.end();
});

test('Phase 8: Security Hardening, Rate Limiting, Cross-Role RBAC QA, and Input Sanitization', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    resetRateLimiterStore();

    // 1. Authenticate the 3 roles using seeded demo credentials
    const [resAdmin, resPimpinan, resTeknisi] = await Promise.all([
      fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'admin.demo', password: 'Demo@12345' }),
      }),
      fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'pimpinan.demo', password: 'Demo@12345' }),
      }),
      fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'teknisi.demo', password: 'Demo@12345' }),
      }),
    ]);

    const adminData = await resAdmin.json();
    const pimpinanData = await resPimpinan.json();
    const teknisiData = await resTeknisi.json();

    assert.equal(resAdmin.status, 200);
    assert.equal(resPimpinan.status, 200);
    assert.equal(resTeknisi.status, 200);

    const adminToken = adminData.data.token;
    const pimpinanToken = pimpinanData.data.token;
    const teknisiToken = teknisiData.data.token;

    // 2. Rate Limiting Test on custom isolated express app
    const testApp = express();
    testApp.use(express.json());
    const strictLimiter = createRateLimiter({
      windowMs: 5000,
      max: 3,
      message: 'Percobaan login melebihi batas.',
    });
    testApp.post('/test-limit', strictLimiter, (req, res) => res.status(200).json({ ok: true }));

    const testServer = http.createServer(testApp);
    await new Promise((resolve) => testServer.listen(0, resolve));
    const testPort = testServer.address().port;

    try {
      for (let i = 0; i < 3; i++) {
        const res = await fetch(`http://127.0.0.1:${testPort}/test-limit`, { method: 'POST' });
        assert.equal(res.status, 200);
      }
      const blockedRes = await fetch(`http://127.0.0.1:${testPort}/test-limit`, { method: 'POST' });
      assert.equal(blockedRes.status, 429);
      assert.ok(blockedRes.headers.get('retry-after'));
      const blockedJson = await blockedRes.json();
      assert.equal(blockedJson.error.code, 'RATE_LIMIT_EXCEEDED');
    } finally {
      await new Promise((resolve) => testServer.close(resolve));
    }

    // 3. SQL Injection Defense Verification
    const maliciousPayload = "' OR '1'='1' --";
    const searchRes = await fetch(
      `${baseUrl}/devices?q=${encodeURIComponent(maliciousPayload)}`,
      {
        headers: { Authorization: `Bearer ${adminToken}` },
      }
    );
    assert.equal(searchRes.status, 200);
    const searchJson = await searchRes.json();
    assert.equal(searchJson.data.items.length, 0, 'Injected query must not dump records');

    // 4. Cross-Role Matrix QA: Admin full authority
    const logsAdmin = await fetch(`${baseUrl}/activity-logs`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(logsAdmin.status, 200);

    const reportAdmin = await fetch(`${baseUrl}/reports/data?type=inventory`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(reportAdmin.status, 200);

    // 5. Cross-Role Matrix QA: Pimpinan Lab authority boundaries
    const logsPimpinan = await fetch(`${baseUrl}/activity-logs`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(logsPimpinan.status, 200);

    const reportPimpinan = await fetch(`${baseUrl}/reports/data?type=saw_ranking`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(reportPimpinan.status, 200);

    // Pimpinan forbidden from executing SAW runs
    const runRes = await fetch(`${baseUrl}/saw-runs`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${pimpinanToken}`,
      },
      body: JSON.stringify({ period_id: 1 }),
    });
    assert.equal(runRes.status, 403);

    // 6. Cross-Role Matrix QA: Teknisi Lapangan authority boundaries
    const devTeknisi = await fetch(`${baseUrl}/devices`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(devTeknisi.status, 200);

    // Teknisi forbidden from activity logs & reports
    const logsTeknisi = await fetch(`${baseUrl}/activity-logs`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(logsTeknisi.status, 403);

    const reportTeknisi = await fetch(`${baseUrl}/reports/data?type=inventory`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(reportTeknisi.status, 403);

    // 7. User Management RBAC: Only Admin can view all users and edit other users
    const usersTeknisi = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(usersTeknisi.status, 403, 'Teknisi must be forbidden from listing all users');

    const usersPimpinan = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(usersPimpinan.status, 403, 'Pimpinan must be forbidden from listing all users');

    const usersAdmin = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(usersAdmin.status, 200, 'Admin can list all users');
    const usersAdminJson = await usersAdmin.json();
    assert.ok(Array.isArray(usersAdminJson.data.items));

    // 8. Self Profile Update: Any authenticated user can update their own profile (name, email, password)
    const profileTeknisiRes = await fetch(`${baseUrl}/auth/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        full_name: 'Diki Anwari Updated S.Kom',
        username: 'teknisi',
        email: 'teknisi@alihsanbaron.ponpes.id',
        new_password: 'TeknisiNewPass123',
      }),
    });
    assert.equal(profileTeknisiRes.status, 200);
    const profileJson = await profileTeknisiRes.json();
    assert.equal(profileJson.data.user.full_name, 'Diki Anwari Updated S.Kom');

    // Reset password back for demo consistency
    await fetch(`${baseUrl}/auth/profile`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${profileJson.data.token}`,
      },
      body: JSON.stringify({
        full_name: 'Diki Anwari S.Kom',
        username: 'teknisi',
        email: 'teknisi@alihsanbaron.ponpes.id',
        new_password: 'Demo@12345',
      }),
    });

    // 7. Health check endpoint security check
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.services.database.status, 'connected');
    const jsonStr = JSON.stringify(healthJson);
    assert.equal(jsonStr.includes('password'), false);
    assert.equal(jsonStr.includes('root'), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
