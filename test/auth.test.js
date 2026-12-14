import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { verifyPassword, hashPassword } from '../src/utils/crypto.js';
import { pool } from '../src/config/db.js';

test.after(async () => {
  await pool.end();
});

test('Crypto utility: verifies PBKDF2 demo hash and rejects wrong passwords', async () => {
  const hash = 'pbkdf2_sha256$210000$d3a19f42c65e4b7780b2d9e1f0376a5c$a4fa61995236c34317166087215a454b037056de4f49e4fe957687e975c05c06';
  const correct = await verifyPassword('Demo@12345', hash);
  assert.equal(correct, true, 'Correct password must verify to true');

  const wrong = await verifyPassword('WrongPassword!', hash);
  assert.equal(wrong, false, 'Incorrect password must verify to false');

  const newHash = await hashPassword('Secret@9876');
  assert.ok(newHash.startsWith('pbkdf2_sha256$210000$'));
  const newMatches = await verifyPassword('Secret@9876', newHash);
  assert.equal(newMatches, true);
});

test('Auth flow: login validation, credential check, and RBAC matrix', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Empty body -> 400
    const resEmpty = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(resEmpty.status, 400);
    const dataEmpty = await resEmpty.json();
    assert.equal(dataEmpty.error.code, 'VALIDATION_ERROR');

    // 2. Non-existent user -> 401 (Generic error)
    const resUnknown = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'nonexistent.user', password: 'Password123' }),
    });
    assert.equal(resUnknown.status, 401);
    const dataUnknown = await resUnknown.json();
    assert.equal(dataUnknown.error.code, 'INVALID_CREDENTIALS');

    // 3. Invalid password -> 401 (Generic error, identical code)
    const resWrongPass = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin.demo', password: 'WrongPassword' }),
    });
    assert.equal(resWrongPass.status, 401);
    const dataWrongPass = await resWrongPass.json();
    assert.equal(dataWrongPass.error.code, 'INVALID_CREDENTIALS');

    // 4. Valid login: admin.demo -> 200
    const resAdmin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin.demo', password: 'Demo@12345' }),
    });
    assert.equal(resAdmin.status, 200);
    const dataAdmin = await resAdmin.json();
    assert.ok(dataAdmin.data.token);
    assert.equal(dataAdmin.data.user.role, 'admin');
    const adminToken = dataAdmin.data.token;

    // 5. Valid login: teknisi.demo -> 200
    const resTeknisi = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'teknisi.demo', password: 'Demo@12345' }),
    });
    assert.equal(resTeknisi.status, 200);
    const dataTeknisi = await resTeknisi.json();
    assert.equal(dataTeknisi.data.user.role, 'teknisi');
    const teknisiToken = dataTeknisi.data.token;

    // 6. Valid login: pimpinan.demo -> 200
    const resPimpinan = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'pimpinan.demo', password: 'Demo@12345' }),
    });
    assert.equal(resPimpinan.status, 200);
    const dataPimpinan = await resPimpinan.json();
    assert.equal(dataPimpinan.data.user.role, 'pimpinan');
    const pimpinanToken = dataPimpinan.data.token;

    // 7. GET /auth/me without token -> 401
    const resMeNoToken = await fetch(`${baseUrl}/auth/me`);
    assert.equal(resMeNoToken.status, 401);

    // 8. GET /auth/me with valid token -> 200
    const resMe = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resMe.status, 200);
    const dataMe = await resMe.json();
    assert.ok(['admin.demo', 'admin'].includes(dataMe.data.user.username.toLowerCase()));

    // 9. RBAC: Admin accessing Admin endpoint -> 200
    const resAdminAccess = await fetch(`${baseUrl}/auth/verify-role/admin`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resAdminAccess.status, 200);

    // 10. RBAC: Teknisi accessing Admin endpoint -> 403 Forbidden
    const resTeknisiAccessAdmin = await fetch(`${baseUrl}/auth/verify-role/admin`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resTeknisiAccessAdmin.status, 403);
    const dataTeknisiDenied = await resTeknisiAccessAdmin.json();
    assert.equal(dataTeknisiDenied.error.code, 'FORBIDDEN');

    // 11. RBAC: Pimpinan accessing Admin endpoint -> 403 Forbidden
    const resPimpinanAccessAdmin = await fetch(`${baseUrl}/auth/verify-role/admin`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resPimpinanAccessAdmin.status, 403);

    // 12. RBAC: Teknisi accessing Teknisi endpoint -> 200
    const resTeknisiAccessTeknisi = await fetch(`${baseUrl}/auth/verify-role/teknisi`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resTeknisiAccessTeknisi.status, 200);

    // 13. RBAC: Pimpinan accessing Pimpinan endpoint -> 200
    const resPimpinanAccessPimpinan = await fetch(`${baseUrl}/auth/verify-role/pimpinan`, {
      headers: { Authorization: `Bearer ${pimpinanToken}` },
    });
    assert.equal(resPimpinanAccessPimpinan.status, 200);

    // 14. POST /auth/logout with token -> 200
    const resLogout = await fetch(`${baseUrl}/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resLogout.status, 200);
  } finally {
    server.close();
  }
});
