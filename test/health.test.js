import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';

test.after(async () => {
  await pool.end();
});

test('GET /api/v1/health returns safe health payload structure', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/health`);
    const data = await res.json();

    // Verify status code is either 200 (if DB connected) or 503 (if DB disconnected)
    assert.ok(res.status === 200 || res.status === 503, `Expected status 200 or 503, got ${res.status}`);

    // Verify top-level structure
    assert.ok(data.status === 'ok' || data.status === 'degraded');
    assert.ok(typeof data.timestamp === 'string');
    assert.ok(typeof data.environment === 'string');
    assert.ok(data.services);
    assert.equal(data.services.api.status, 'healthy');
    assert.ok(typeof data.services.api.uptimeSeconds === 'number');

    // Verify database status
    assert.ok(data.services.database);
    assert.ok(data.services.database.status === 'connected' || data.services.database.status === 'disconnected');
    assert.ok(typeof data.services.database.message === 'string');

    // Verify NO sensitive credentials leaked
    const jsonString = JSON.stringify(data);
    assert.strictEqual(jsonString.includes('password'), false, 'Response must not leak password');
    assert.strictEqual(jsonString.includes('DB_PASSWORD'), false, 'Response must not leak DB_PASSWORD');
    assert.strictEqual(jsonString.includes('root'), false, 'Response must not leak database user');
  } finally {
    server.close();
  }
});

test('GET non-existent route returns 404 in PRD error format', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/unknown-endpoint`);
    assert.equal(res.status, 404);
    const data = await res.json();

    assert.ok(data.error);
    assert.equal(data.error.code, 'ROUTE_NOT_FOUND');
    assert.ok(Array.isArray(data.error.details));
  } finally {
    server.close();
  }
});
