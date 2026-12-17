import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import QRCode from 'qrcode';
import {
  db,
  recordAudit,
  storageUploadsDir,
  type AuditLogRow,
  type DeviceRow,
  type FileTransferRow,
  type NotificationRow,
  type UserRow,
} from './server/db.ts';
import {
  createRateLimiter,
  generatePairingCode,
  hashPairingCode,
  hashPassword,
  resolveSafeStoragePath,
  sanitizeFilename,
  signToken,
  verifyPassword,
  verifyToken,
  type JwtPayload,
} from './server/security.ts';
import { attachWebSocketServer, broadcastToUser, disconnectDeviceSockets } from './server/wsHub.ts';

interface AuthenticatedRequest extends Request {
  auth?: JwtPayload;
}

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

function getIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function requireAuth(allowedRoles?: Array<JwtPayload['role']>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const payload = token ? verifyToken(token) : null;
    if (!payload) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (allowedRoles && !allowedRoles.includes(payload.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this token role' });
      return;
    }
    if (payload.role === 'device' && payload.deviceId) {
      const device = db
        .prepare(`SELECT revoked_at FROM devices WHERE id = ? AND user_id = ?`)
        .get(payload.deviceId, payload.sub) as { revoked_at: number | null } | undefined;
      if (!device || device.revoked_at !== null) {
        res.status(403).json({ error: 'Device session has been revoked' });
        return;
      }
    }
    req.auth = payload;
    next();
  };
}

function getBaseAppUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured !== 'MY_APP_URL') {
    return configured.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export async function createLinkPhoneApp() {
  const app = express();
  app.set('trust proxy', 1);

  const authRateLimiter = createRateLimiter(20, 60 * 1000);
  const pairingConfirmLimiter = createRateLimiter(15, 60 * 1000);

  // Raw file upload endpoint (before express.json so binary stream isn't consumed)
  app.post(
    '/api/files/upload',
    requireAuth(['user', 'device', 'agent']),
    (req: AuthenticatedRequest, res: Response) => {
      const auth = req.auth!;
      const rawName = (req.headers['x-file-name'] as string) || 'transfer.bin';
      const safeOriginalName = sanitizeFilename(decodeURIComponent(rawName));
      const deviceId =
        auth.role === 'device' && auth.deviceId
          ? auth.deviceId
          : String(req.headers['x-device-id'] || '');
      const direction =
        req.headers['x-direction'] === 'phone_to_pc' ? 'phone_to_pc' : 'pc_to_phone';
      const mimeType = String(req.headers['content-type'] || 'application/octet-stream').slice(
        0,
        120
      );

      if (!deviceId) {
        res.status(400).json({ error: 'Target device ID is required' });
        return;
      }

      const device = db
        .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
        .get(deviceId, auth.sub) as DeviceRow | undefined;

      if (!device) {
        res.status(404).json({ error: 'Paired device not found or disconnected' });
        return;
      }

      const transferId = crypto.randomUUID();
      const storedName = `${transferId}_${safeOriginalName}`;
      let targetPath: string;
      try {
        targetPath = resolveSafeStoragePath(storageUploadsDir, storedName);
      } catch {
        res.status(400).json({ error: 'Invalid filename' });
        return;
      }

      const hash = crypto.createHash('sha256');
      const writeStream = fs.createWriteStream(targetPath);
      let byteCount = 0;
      let aborted = false;

      const cleanupFile = () => {
        writeStream.destroy();
        if (fs.existsSync(targetPath)) {
          fs.unlinkSync(targetPath);
        }
      };

      req.on('data', (chunk: Buffer) => {
        if (aborted) return;
        byteCount += chunk.length;
        if (byteCount > MAX_UPLOAD_BYTES) {
          aborted = true;
          cleanupFile();
          res.status(413).json({ error: 'File exceeds 50 MB transfer limit' });
          return;
        }
        hash.update(chunk);
        writeStream.write(chunk);
      });

      req.on('aborted', () => {
        aborted = true;
        cleanupFile();
        db.prepare(
          `INSERT INTO file_transfers
           (id, device_id, user_id, direction, original_name, stored_name, mime_type, size_bytes, sha256, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'cancelled', ?)`
        ).run(
          transferId,
          deviceId,
          auth.sub,
          direction,
          safeOriginalName,
          storedName,
          mimeType,
          byteCount,
          '',
          Date.now()
        );
      });

      req.on('end', () => {
        if (aborted) return;
        writeStream.end(() => {
          const sha256 = hash.digest('hex');
          const createdAt = Date.now();
          db.prepare(
            `INSERT INTO file_transfers
             (id, device_id, user_id, direction, original_name, stored_name, mime_type, size_bytes, sha256, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?)`
          ).run(
            transferId,
            deviceId,
            auth.sub,
            direction,
            safeOriginalName,
            storedName,
            mimeType,
            byteCount,
            sha256,
            createdAt
          );

          const row = db
            .prepare(`SELECT * FROM file_transfers WHERE id = ?`)
            .get(transferId) as unknown as FileTransferRow;

          recordAudit(
            auth.sub,
            'file.transferred',
            getIp(req),
            `${direction}: ${safeOriginalName} (${byteCount} bytes)`,
            deviceId
          );

          broadcastToUser(auth.sub, {
            type: 'file:available',
            transfer: row,
          });

          res.status(201).json({ transfer: row });
        });
      });

      writeStream.on('error', () => {
        if (!aborted) {
          aborted = true;
          cleanupFile();
          res.status(500).json({ error: 'Failed to store uploaded file' });
        }
      });
    }
  );

  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'linkphone-pro', timestamp: Date.now() });
  });

  app.get('/api/auth/bootstrap-status', (_req, res) => {
    const countRow = db.prepare(`SELECT COUNT(*) as total FROM users`).get() as { total: number };
    res.json({ hasUsers: countRow.total > 0 });
  });

  app.post('/api/auth/register', authRateLimiter, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'To‘g‘ri elektron pochta manzilini kiriting' });
      return;
    }
    if (name.length < 2 || name.length > 80) {
      res.status(400).json({ error: 'Ism 2 dan 80 tagacha belgidan iborat bo‘lishi kerak' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Parol kamida 8 ta belgidan iborat bo‘lishi kerak' });
      return;
    }

    const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(email);
    if (existing) {
      res.status(409).json({ error: 'Bu elektron pochta bilan hisob allaqachon mavjud' });
      return;
    }

    const id = crypto.randomUUID();
    const passwordHash = hashPassword(password);
    const createdAt = Date.now();
    db.prepare(
      `INSERT INTO users (id, email, name, password_hash, created_at) VALUES (?, ?, ?, ?, ?)`
    ).run(id, email, name, passwordHash, createdAt);

    recordAudit(id, 'auth.register', getIp(req), `Registered account ${email}`);
    const token = signToken({ sub: id, email, role: 'user' });
    res.status(201).json({
      token,
      user: { id, email, name, createdAt },
    });
  });

  app.post('/api/auth/login', authRateLimiter, (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Elektron pochta va parol kiritilishi shart' });
      return;
    }

    const user = db.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as UserRow | undefined;
    if (!user || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Elektron pochta yoki parol noto‘g‘ri' });
      return;
    }

    recordAudit(user.id, 'auth.login', getIp(req), `Signed in from ${getIp(req)}`);
    const token = signToken({ sub: user.id, email: user.email, role: 'user' });
    res.json({
      token,
      user: { id: user.id, email: user.email, name: user.name, createdAt: user.created_at },
    });
  });

  app.get('/api/auth/me', requireAuth(['user']), (req: AuthenticatedRequest, res: Response) => {
    const user = db
      .prepare(`SELECT id, email, name, created_at FROM users WHERE id = ?`)
      .get(req.auth!.sub) as Omit<UserRow, 'password_hash'> | undefined;
    if (!user) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    res.json({ user: { id: user.id, email: user.email, name: user.name, createdAt: user.created_at } });
  });

  // Pairing: Desktop generates cryptographic 6-digit code (2 min TTL) + QR code
  app.post('/api/pairing/create', requireAuth(['user']), async (req: AuthenticatedRequest, res) => {
    const userId = req.auth!.sub;
    const now = Date.now();
    const ttlMs = 120 * 1000; // 2 minutes
    const expiresAt = now + ttlMs;

    // Invalidate older unused codes for this user
    db.prepare(`UPDATE pairing_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL`).run(
      now,
      userId
    );

    const code = generatePairingCode();
    const codeHash = hashPairingCode(code);
    const id = crypto.randomUUID();

    db.prepare(
      `INSERT INTO pairing_codes (id, user_id, code, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(id, userId, code, codeHash, expiresAt, now);

    const baseUrl = getBaseAppUrl(req);
    const pairUrl = `${baseUrl}/?pair=${code}`;
    const qrDataUrl = await QRCode.toDataURL(pairUrl, {
      width: 280,
      margin: 2,
      color: { dark: '#0B1120', light: '#FFFFFF' },
    });

    recordAudit(userId, 'pairing.created', getIp(req), 'Generated 6-digit pairing code (2m TTL)');

    res.status(201).json({
      id,
      code,
      expiresAt,
      ttlSeconds: 120,
      pairUrl,
      qrDataUrl,
    });
  });

  app.get('/api/pairing/status/:code', requireAuth(['user']), (req: AuthenticatedRequest, res) => {
    const code = String(req.params.code || '').trim();
    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'Invalid pairing code format' });
      return;
    }
    const row = db
      .prepare(`SELECT * FROM pairing_codes WHERE user_id = ? AND code_hash = ? ORDER BY created_at DESC LIMIT 1`)
      .get(req.auth!.sub, hashPairingCode(code)) as
      | { id: string; expires_at: number; used_at: number | null; device_id: string | null }
      | undefined;

    if (!row) {
      res.status(404).json({ status: 'not_found' });
      return;
    }
    if (row.device_id) {
      res.json({ status: 'paired', deviceId: row.device_id });
      return;
    }
    if (Date.now() > row.expires_at) {
      res.json({ status: 'expired' });
      return;
    }
    if (row.used_at) {
      res.json({ status: 'superseded' });
      return;
    }
    res.json({ status: 'pending', expiresAt: row.expires_at });
  });

  // Pairing confirmation from Android / Mobile Web Companion
  app.post('/api/pairing/confirm', pairingConfirmLimiter, (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
    const deviceName =
      typeof req.body?.deviceName === 'string' ? req.body.deviceName.trim().slice(0, 80) : '';
    const model = typeof req.body?.model === 'string' ? req.body.model.trim().slice(0, 80) : 'Android Device';
    const androidVersion =
      typeof req.body?.androidVersion === 'string'
        ? req.body.androidVersion.trim().slice(0, 32)
        : 'Android 14';
    const connectionType =
      typeof req.body?.connectionType === 'string'
        ? req.body.connectionType.trim().slice(0, 40)
        : 'WebRTC + WebSocket';
    const batteryLevel =
      typeof req.body?.batteryLevel === 'number' &&
      req.body.batteryLevel >= 0 &&
      req.body.batteryLevel <= 100
        ? Math.round(req.body.batteryLevel)
        : null;
    const isCharging = req.body?.isCharging ? 1 : 0;
    const confirmedByUser = req.body?.confirmed === true;

    if (!/^\d{6}$/.test(code)) {
      res.status(400).json({ error: 'To‘g‘ri 6 xonali ulanish kodini kiriting' });
      return;
    }
    if (!confirmedByUser) {
      res.status(400).json({ error: 'Qurilmada foydalanuvchi tasdig‘i talab qilinadi' });
      return;
    }
    if (!deviceName) {
      res.status(400).json({ error: 'Qurilma nomi kiritilishi shart' });
      return;
    }

    const codeHash = hashPairingCode(code);
    const now = Date.now();
    const pairing = db
      .prepare(`SELECT * FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1`)
      .get(codeHash) as
      | { id: string; user_id: string; expires_at: number; used_at: number | null }
      | undefined;

    if (!pairing) {
      res.status(404).json({ error: 'Ulanish kodi noto‘g‘ri yoki allaqachon ishlatilgan' });
      return;
    }
    if (now > pairing.expires_at) {
      res.status(410).json({ error: 'Kod muddati tugagan. Kompyuterda yangi kod yarating.' });
      return;
    }

    const deviceId = crypto.randomUUID();
    const remoteAuthorized = req.body?.remoteControlAuthorized === false ? 0 : 1;
    const mirrorAuthorized = req.body?.screenMirrorAuthorized === false ? 0 : 1;
    const notifyAuthorized = req.body?.notificationsAuthorized === false ? 0 : 1;

    db.prepare(
      `INSERT INTO devices
       (id, user_id, name, model, android_version, battery_level, is_charging, connection_type, connection_quality, status, remote_control_authorized, screen_mirror_authorized, notifications_authorized, last_seen_at, paired_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Optimal', 'connected', ?, ?, ?, ?, ?, NULL)`
    ).run(
      deviceId,
      pairing.user_id,
      deviceName,
      model,
      androidVersion,
      batteryLevel,
      isCharging,
      connectionType,
      remoteAuthorized,
      mirrorAuthorized,
      notifyAuthorized,
      now,
      now
    );

    db.prepare(`UPDATE pairing_codes SET used_at = ?, device_id = ? WHERE id = ?`).run(
      now,
      deviceId,
      pairing.id
    );

    const user = db
      .prepare(`SELECT email FROM users WHERE id = ?`)
      .get(pairing.user_id) as { email: string } | undefined;

    const deviceToken = signToken(
      {
        sub: pairing.user_id,
        email: user?.email || 'device@linkphone.local',
        role: 'device',
        deviceId,
      },
      60 * 60 * 24 * 7
    );

    const device = db
      .prepare(`SELECT * FROM devices WHERE id = ?`)
      .get(deviceId) as unknown as DeviceRow;
    recordAudit(
      pairing.user_id,
      'device.paired',
      getIp(req),
      `Paired ${deviceName} (${model}, ${androidVersion})`,
      deviceId
    );

    broadcastToUser(
      pairing.user_id,
      { type: 'device:paired', device },
      (c) => c.role === 'user'
    );

    res.status(201).json({
      device,
      deviceToken,
    });
  });

  app.get('/api/devices', requireAuth(['user', 'agent']), (req: AuthenticatedRequest, res) => {
    const devices = db
      .prepare(
        `SELECT * FROM devices WHERE user_id = ? AND revoked_at IS NULL ORDER BY paired_at DESC`
      )
      .all(req.auth!.sub) as unknown as DeviceRow[];
    res.json({ devices });
  });

  app.post(
    '/api/devices/:id/disconnect',
    requireAuth(['user', 'device']),
    (req: AuthenticatedRequest, res) => {
      const deviceId = String(req.params.id);
      const userId = req.auth!.sub;
      const device = db
        .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ?`)
        .get(deviceId, userId) as DeviceRow | undefined;

      if (!device) {
        res.status(404).json({ error: 'Device not found' });
        return;
      }

      const now = Date.now();
      db.prepare(
        `UPDATE devices SET status = 'disconnected', revoked_at = ?, last_seen_at = ? WHERE id = ? AND user_id = ?`
      ).run(now, now, deviceId, userId);

      disconnectDeviceSockets(deviceId);
      recordAudit(userId, 'device.disconnected', getIp(req), `Disconnected ${device.name}`, deviceId);

      broadcastToUser(
        userId,
        { type: 'device:disconnected', deviceId },
        (c) => c.role === 'user'
      );

      res.json({ ok: true, deviceId });
    }
  );

  app.get(
    '/api/notifications',
    requireAuth(['user']),
    (req: AuthenticatedRequest, res) => {
      const deviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId : null;
      const rows = deviceId
        ? (db
            .prepare(
              `SELECT * FROM notifications WHERE user_id = ? AND device_id = ? AND dismissed = 0 ORDER BY received_at DESC LIMIT 50`
            )
            .all(req.auth!.sub, deviceId) as unknown as NotificationRow[])
        : (db
            .prepare(
              `SELECT * FROM notifications WHERE user_id = ? AND dismissed = 0 ORDER BY received_at DESC LIMIT 50`
            )
            .all(req.auth!.sub) as unknown as NotificationRow[]);
      res.json({ notifications: rows });
    }
  );

  app.post(
    '/api/notifications',
    requireAuth(['device', 'agent']),
    (req: AuthenticatedRequest, res) => {
      const auth = req.auth!;
      const deviceId = auth.deviceId || String(req.body?.deviceId || '');
      if (!deviceId) {
        res.status(400).json({ error: 'deviceId is required' });
        return;
      }
      const device = db
        .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
        .get(deviceId, auth.sub) as DeviceRow | undefined;

      if (!device || device.notifications_authorized !== 1) {
        res.status(403).json({ error: 'Notifications permission not granted' });
        return;
      }

      const kind =
        req.body?.kind === 'call' || req.body?.kind === 'sms' || req.body?.kind === 'app'
          ? req.body.kind
          : 'app';
      const appName = String(req.body?.appName || 'Android').slice(0, 64);
      const title = String(req.body?.title || 'Notification').slice(0, 140);
      const body = String(req.body?.body || '').slice(0, 500);
      const callerNumber = req.body?.callerNumber ? String(req.body.callerNumber).slice(0, 40) : null;
      const callState = req.body?.callState ? String(req.body.callState).slice(0, 24) : null;
      const id = crypto.randomUUID();
      const receivedAt = Date.now();

      db.prepare(
        `INSERT INTO notifications
         (id, device_id, user_id, kind, app_name, title, body, caller_number, call_state, received_at, dismissed)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(id, deviceId, auth.sub, kind, appName, title, body, callerNumber, callState, receivedAt);

      const notification = db
        .prepare(`SELECT * FROM notifications WHERE id = ?`)
        .get(id) as unknown as NotificationRow;

      broadcastToUser(
        auth.sub,
        { type: 'notification:new', notification },
        (c) => c.role === 'user'
      );

      res.status(201).json({ notification });
    }
  );

  app.patch(
    '/api/notifications/:id/dismiss',
    requireAuth(['user']),
    (req: AuthenticatedRequest, res) => {
      db.prepare(`UPDATE notifications SET dismissed = 1 WHERE id = ? AND user_id = ?`).run(
        String(req.params.id),
        req.auth!.sub
      );
      res.json({ ok: true });
    }
  );

  app.get('/api/files', requireAuth(['user', 'device']), (req: AuthenticatedRequest, res) => {
    const deviceId =
      req.auth!.role === 'device'
        ? req.auth!.deviceId
        : typeof req.query.deviceId === 'string'
        ? req.query.deviceId
        : null;
    const files = deviceId
      ? (db
          .prepare(
            `SELECT * FROM file_transfers WHERE user_id = ? AND device_id = ? ORDER BY created_at DESC LIMIT 100`
          )
          .all(req.auth!.sub, deviceId) as unknown as FileTransferRow[])
      : (db
          .prepare(`SELECT * FROM file_transfers WHERE user_id = ? ORDER BY created_at DESC LIMIT 100`)
          .all(req.auth!.sub) as unknown as FileTransferRow[]);
    res.json({ files });
  });

  app.get(
    '/api/files/:id/download',
    requireAuth(['user', 'device']),
    (req: AuthenticatedRequest, res) => {
      const file = db
        .prepare(`SELECT * FROM file_transfers WHERE id = ? AND user_id = ?`)
        .get(String(req.params.id), req.auth!.sub) as FileTransferRow | undefined;

      if (!file || file.status !== 'completed') {
        res.status(404).json({ error: 'File transfer not found' });
        return;
      }

      let targetPath: string;
      try {
        targetPath = resolveSafeStoragePath(storageUploadsDir, file.stored_name);
      } catch {
        res.status(400).json({ error: 'Invalid file path' });
        return;
      }

      if (!fs.existsSync(targetPath)) {
        res.status(404).json({ error: 'File contents no longer exist on disk' });
        return;
      }

      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${sanitizeFilename(file.original_name)}"`
      );
      res.setHeader('Content-Type', file.mime_type || 'application/octet-stream');
      fs.createReadStream(targetPath).pipe(res);
    }
  );

  app.delete('/api/files/:id', requireAuth(['user']), (req: AuthenticatedRequest, res) => {
    const file = db
      .prepare(`SELECT * FROM file_transfers WHERE id = ? AND user_id = ?`)
      .get(String(req.params.id), req.auth!.sub) as FileTransferRow | undefined;
    if (!file) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    try {
      const targetPath = resolveSafeStoragePath(storageUploadsDir, file.stored_name);
      if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
    } catch {
      // Ignore path cleanup error
    }
    db.prepare(`DELETE FROM file_transfers WHERE id = ? AND user_id = ?`).run(
      file.id,
      req.auth!.sub
    );
    res.json({ ok: true });
  });

  app.get('/api/audit', requireAuth(['user']), (req: AuthenticatedRequest, res) => {
    const logs = db
      .prepare(`SELECT * FROM audit_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 80`)
      .all(req.auth!.sub) as unknown as AuditLogRow[];
    res.json({ logs });
  });

  // Vite middleware in development, static dist in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectExecution) {
  const PORT = Number(process.env.PORT || 3000);
  const app = await createLinkPhoneApp();
  const server = http.createServer(app);
  attachWebSocketServer(server);
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`LinkPhone PRO server listening on http://0.0.0.0:${PORT}`);
  });
}
