import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'linkphone-node-test-'));
process.env.LINKPHONE_STORAGE_DIR = tmpDir;
process.env.LINKPHONE_DB_PATH = path.join(tmpDir, 'test.db');
process.env.NODE_ENV = 'production';

const { createLinkPhoneApp } = await import('../server.ts');
const { attachWebSocketServer } = await import('./wsHub.ts');

const app = await createLinkPhoneApp();
const server = http.createServer(app);
attachWebSocketServer(server);

await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
const addr = server.address() as { port: number };
const baseUrl = `http://127.0.0.1:${addr.port}`;
const wsUrl = `ws://127.0.0.1:${addr.port}/ws`;

try {
  // 1. Bootstrap + Register
  const statusRes = await fetch(`${baseUrl}/api/auth/bootstrap-status`);
  assert.equal(statusRes.status, 200);
  const statusData = (await statusRes.json()) as { hasUsers: boolean };
  assert.equal(statusData.hasUsers, false);

  const regRes = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: 'ubuntu@linkphone.local',
      name: 'Jamshid',
      password: 'StrongPassword#2026',
    }),
  });
  assert.equal(regRes.status, 201);
  const regData = (await regRes.json()) as { token: string; user: { id: string } };
  assert.ok(regData.token);

  // 2. Create Pairing Code & QR
  const pairRes = await fetch(`${baseUrl}/api/pairing/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${regData.token}` },
  });
  assert.equal(pairRes.status, 201);
  const pairData = (await pairRes.json()) as {
    code: string;
    qrDataUrl: string;
    ttlSeconds: number;
  };
  assert.match(pairData.code, /^\d{6}$/);
  assert.equal(pairData.ttlSeconds, 120);
  assert.ok(pairData.qrDataUrl.startsWith('data:image/png;base64,'));

  // 3. Connect desktop WebSocket and listen for device:paired
  const desktopWs = new WebSocket(`${wsUrl}?token=${encodeURIComponent(regData.token)}`);
  const desktopMessages: Array<Record<string, unknown>> = [];
  await new Promise<void>((resolve, reject) => {
    desktopWs.on('open', () => resolve());
    desktopWs.on('error', reject);
  });
  desktopWs.on('message', (raw) => {
    desktopMessages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
  });

  // 4. Reject unconfirmed pairing
  const rejectRes = await fetch(`${baseUrl}/api/pairing/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: pairData.code,
      confirmed: false,
      deviceName: 'Pixel 9',
    }),
  });
  assert.equal(rejectRes.status, 400);

  // 5. Confirm pairing from Android
  const confirmRes = await fetch(`${baseUrl}/api/pairing/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: pairData.code,
      confirmed: true,
      deviceName: 'Pixel 9 Pro',
      model: 'Google Pixel 9 Pro',
      androidVersion: 'Android 15',
      batteryLevel: 91,
      isCharging: true,
    }),
  });
  assert.equal(confirmRes.status, 201);
  const confirmData = (await confirmRes.json()) as {
    device: { id: string; name: string };
    deviceToken: string;
  };
  assert.equal(confirmData.device.name, 'Pixel 9 Pro');

  // Verify single-use code rejection
  const reuseRes = await fetch(`${baseUrl}/api/pairing/confirm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: pairData.code,
      confirmed: true,
      deviceName: 'Second Device',
    }),
  });
  assert.equal(reuseRes.status, 404);

  // 6. Connect Device WebSocket and push notification + control test
  const deviceWs = new WebSocket(`${wsUrl}?token=${encodeURIComponent(confirmData.deviceToken)}`);
  const deviceMessages: Array<Record<string, unknown>> = [];
  await new Promise<void>((resolve, reject) => {
    deviceWs.on('open', () => resolve());
    deviceWs.on('error', reject);
  });
  deviceWs.on('message', (raw) => {
    deviceMessages.push(JSON.parse(raw.toString()) as Record<string, unknown>);
  });

  deviceWs.send(
    JSON.stringify({
      type: 'notification:push',
      kind: 'call',
      appName: 'Phone',
      title: 'Incoming Call',
      body: 'Mom',
      callerNumber: '+1-555-0142',
      callState: 'ringing',
    })
  );

  desktopWs.send(
    JSON.stringify({
      type: 'control:input',
      deviceId: confirmData.device.id,
      action: 'tap',
      x: 0.5,
      y: 0.5,
    })
  );

  await new Promise((r) => setTimeout(r, 120));
  assert.ok(desktopMessages.some((m) => m.type === 'device:paired'));
  assert.ok(desktopMessages.some((m) => m.type === 'notification:new'));
  assert.ok(deviceMessages.some((m) => m.type === 'control:input'));

  // 7. File Upload & Download
  const uploadRes = await fetch(`${baseUrl}/api/files/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${regData.token}`,
      'X-Device-Id': confirmData.device.id,
      'X-File-Name': 'ubuntu-config.json',
      'X-Direction': 'pc_to_phone',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ bridge: 'ok' }),
  });
  assert.equal(uploadRes.status, 201);
  const uploadData = (await uploadRes.json()) as { transfer: { id: string } };

  const dlRes = await fetch(`${baseUrl}/api/files/${uploadData.transfer.id}/download`, {
    headers: { Authorization: `Bearer ${confirmData.deviceToken}` },
  });
  assert.equal(dlRes.status, 200);
  const dlBody = (await dlRes.json()) as { bridge: string };
  assert.equal(dlBody.bridge, 'ok');

  // 8. Disconnect device & verify unauthorized WS rejection
  const discRes = await fetch(`${baseUrl}/api/devices/${confirmData.device.id}/disconnect`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${regData.token}` },
  });
  assert.equal(discRes.status, 200);

  const rejectedWs = new WebSocket(`${wsUrl}?token=invalid.jwt.token`);
  const wsRejected = await new Promise<boolean>((resolve) => {
    rejectedWs.on('unexpected-response', () => resolve(true));
    rejectedWs.on('error', () => resolve(true));
    rejectedWs.on('open', () => resolve(false));
  });
  assert.equal(wsRejected, true);

  desktopWs.close();
  deviceWs.close();
  console.log('ALL NODE + WEBSOCKET + SQLITE INTEGRATION TESTS PASSED');
} finally {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
