import test from 'node:test';
import assert from 'node:assert/strict';
import app from '../src/app.js';
import http from 'node:http';
import { pool } from '../src/config/db.js';

test.after(async () => {
  await pool.end();
});

test('Device management, search, filtering, RBAC, and damage documentation', async () => {
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}/api/v1`;

  try {
    // 1. Get tokens for Admin and Teknisi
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

    // 2. Fetch categories and locations
    const resCats = await fetch(`${baseUrl}/device-categories`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resCats.status, 200);
    const categories = (await resCats.json()).data;
    assert.ok(categories.length >= 4);

    const resLocs = await fetch(`${baseUrl}/locations`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resLocs.status, 200);
    const locations = (await resLocs.json()).data;
    assert.ok(locations.length >= 3);

    // 3. Paginated listing & filtering
    const resDevices = await fetch(`${baseUrl}/devices?page=1&limit=5`, {
      headers: { Authorization: `Bearer ${teknisiToken}` },
    });
    assert.equal(resDevices.status, 200);
    const devData = (await resDevices.json()).data;
    assert.ok(devData.items.length <= 5);
    assert.ok(devData.total >= 6);
    assert.ok(devData.items[0].category_name);
    assert.ok(devData.items[0].location_name);

    // 4. Search query
    const resSearch = await fetch(`${baseUrl}/devices?q=Keyboard`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resSearch.status, 200);
    const searchData = (await resSearch.json()).data;
    assert.ok(searchData.items.every((d) => d.name.includes('Keyboard') || d.code.includes('Keyboard')));

    // 5. RBAC: Teknisi cannot create device
    const resTeknisiCreate = await fetch(`${baseUrl}/devices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        code: 'TEST-DEV-01',
        name: 'Test Device by Teknisi',
        category_id: categories[0].id,
        location_id: locations[0].id,
      }),
    });
    assert.equal(resTeknisiCreate.status, 403, 'Teknisi must receive 403 when creating device');

    // 6. Admin creates device
    const testCode = `TST-${Date.now().toString().slice(-4)}`;
    const resAdminCreate = await fetch(`${baseUrl}/devices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        code: testCode,
        name: 'Scanner Ruang Server',
        category_id: categories[0].id,
        location_id: locations[0].id,
        brand: 'Epson',
        model: 'V39 II',
        condition_status: 'baik',
        operational_status: 'aktif',
        purchase_value: 1250000,
        notes: 'Perangkat uji coba otomatis',
      }),
    });
    assert.equal(resAdminCreate.status, 201);
    const createdDevice = (await resAdminCreate.json()).data;
    const testDeviceId = createdDevice.id;

    // 7. Duplicate code test -> 409
    const resDuplicate = await fetch(`${baseUrl}/devices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        code: testCode,
        name: 'Duplicate Scanner',
        category_id: categories[0].id,
        location_id: locations[0].id,
      }),
    });
    assert.equal(resDuplicate.status, 409);

    // 8. Condition update: Teknisi is authorized to update condition
    const resCond = await fetch(`${baseUrl}/devices/${testDeviceId}/condition`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${teknisiToken}`,
      },
      body: JSON.stringify({
        condition_status: 'rusak_ringan',
        operational_status: 'perlu_pemeriksaan',
        notes: 'Ditemukan kabel power longgar saat inspeksi',
      }),
    });
    assert.equal(resCond.status, 200);

    // 9. Upload damage documentation (multipart)
    const boundary = '----WebKitFormBoundary7MA4YWxkTrZu0gW';
    const fakeImage = Buffer.from('fake-jpeg-image-bytes-for-unit-test');
    const bodyParts = [
      `--${boundary}\r\n`,
      'Content-Disposition: form-data; name="caption"\r\n\r\n',
      'Foto kerusakan kabel scanner\r\n',
      `--${boundary}\r\n`,
      'Content-Disposition: form-data; name="photo"; filename="damage_sample.jpg"\r\n',
      'Content-Type: image/jpeg\r\n\r\n',
      fakeImage,
      `\r\n--${boundary}--\r\n`,
    ];
    const multipartBody = Buffer.concat(bodyParts.map((p) => (typeof p === 'string' ? Buffer.from(p) : p)));

    const resUpload = await fetch(`${baseUrl}/devices/${testDeviceId}/damage-documentation`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${teknisiToken}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: multipartBody,
    });
    assert.equal(resUpload.status, 201);
    const uploadData = (await resUpload.json()).data;
    assert.ok(uploadData.storage_path.includes('/uploads/damage_docs/'));

    // 10. Fetch device detail with documentation
    const resDetail = await fetch(`${baseUrl}/devices/${testDeviceId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDetail.status, 200);
    const detailData = (await resDetail.json()).data;
    assert.equal(detailData.condition_status, 'rusak_ringan');
    assert.equal(detailData.damage_documentation.length, 1);

    // 11. Delete test device by Admin -> 200
    const resDelete = await fetch(`${baseUrl}/devices/${testDeviceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDelete.status, 200);

    // 12. Master Data: Category CRUD & in-use restriction
    const resCreateCat = await fetch(`${baseUrl}/device-categories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Webcam Uji', description: 'Kategori uji coba' }),
    });
    assert.equal(resCreateCat.status, 201);
    const catId = (await resCreateCat.json()).data.id;

    const resUpdateCat = await fetch(`${baseUrl}/device-categories/${catId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Webcam Uji Diperbarui', description: 'Deskripsi baru' }),
    });
    assert.equal(resUpdateCat.status, 200);

    const resDeleteCat = await fetch(`${baseUrl}/device-categories/${catId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDeleteCat.status, 200);

    // Cannot delete in-use category
    const resDeleteInUseCat = await fetch(`${baseUrl}/device-categories/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDeleteInUseCat.status, 400);

    // 13. Master Data: Location CRUD & in-use restriction
    const resCreateLoc = await fetch(`${baseUrl}/locations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Gudang Uji', description: 'Ruang simpan uji' }),
    });
    assert.equal(resCreateLoc.status, 201);
    const locId = (await resCreateLoc.json()).data.id;

    const resUpdateLoc = await fetch(`${baseUrl}/locations/${locId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Gudang Uji Diperbarui', description: 'Deskripsi baru' }),
    });
    assert.equal(resUpdateLoc.status, 200);

    const resDeleteLoc = await fetch(`${baseUrl}/locations/${locId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDeleteLoc.status, 200);

    // Cannot delete in-use location
    const resDeleteInUseLoc = await fetch(`${baseUrl}/locations/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDeleteInUseLoc.status, 400);

    // 14. Master Data: Condition CRUD & default immutable protection
    const resGetConds = await fetch(`${baseUrl}/device-conditions`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resGetConds.status, 200);
    const condList = (await resGetConds.json()).data;
    assert.ok(condList.length >= 5);

    const resCreateCond = await fetch(`${baseUrl}/device-conditions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Siap Lelang', description: 'Perangkat afkir siap lelang', badge_color: 'danger' }),
    });
    assert.equal(resCreateCond.status, 201);
    const condId = (await resCreateCond.json()).data.id;

    const resUpdateCond = await fetch(`${baseUrl}/device-conditions/${condId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ name: 'Siap Lelang Update', description: 'Deskripsi revisi', badge_color: 'warning' }),
    });
    assert.equal(resUpdateCond.status, 200);

    const resDeleteCond = await fetch(`${baseUrl}/device-conditions/${condId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDeleteCond.status, 200);

    // Cannot delete default condition
    const resDeleteDefaultCond = await fetch(`${baseUrl}/device-conditions/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(resDeleteDefaultCond.status, 400);
  } finally {
    server.close();
  }
});
