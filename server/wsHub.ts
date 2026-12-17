import crypto from 'node:crypto';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { db, recordAudit, type DeviceRow } from './db.ts';
import { verifyToken, type JwtPayload } from './security.ts';

interface ConnectedClient {
  ws: WebSocket;
  userId: string;
  role: 'user' | 'device' | 'agent';
  deviceId?: string;
  ip: string;
  connectedAt: number;
}

const userRooms = new Map<string, Set<ConnectedClient>>();
const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });

function sendJson(ws: WebSocket, data: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  }
}

export function broadcastToUser(
  userId: string,
  payload: unknown,
  filter?: (client: ConnectedClient) => boolean
): void {
  const clients = userRooms.get(userId);
  if (!clients) return;
  for (const client of clients) {
    if (filter && !filter(client)) continue;
    sendJson(client.ws, payload);
  }
}

export function disconnectDeviceSockets(deviceId: string): void {
  for (const clients of userRooms.values()) {
    for (const client of clients) {
      if (client.deviceId === deviceId) {
        sendJson(client.ws, {
          type: 'session:revoked',
          deviceId,
          reason: 'Disconnected by user',
        });
        client.ws.close(4001, 'Device disconnected');
      }
    }
  }
}

function getClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.length > 0) {
    return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function handleMessage(client: ConnectedClient, raw: string): void {
  let msg: Record<string, unknown>;
  try {
    msg = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    sendJson(client.ws, { type: 'error', message: 'Invalid JSON frame' });
    return;
  }

  const type = typeof msg.type === 'string' ? msg.type : '';
  if (!type) return;

  if (type === 'ping') {
    sendJson(client.ws, { type: 'pong', ts: msg.ts ?? Date.now() });
    return;
  }

  if (type === 'device:telemetry' && (client.role === 'device' || client.role === 'agent')) {
    const targetDeviceId = client.deviceId || (typeof msg.deviceId === 'string' ? msg.deviceId : '');
    if (!targetDeviceId) return;
    const battery =
      typeof msg.batteryLevel === 'number' && msg.batteryLevel >= 0 && msg.batteryLevel <= 100
        ? Math.round(msg.batteryLevel)
        : null;
    const isCharging = msg.isCharging ? 1 : 0;
    const connectionType =
      typeof msg.connectionType === 'string' && msg.connectionType.slice(0, 40)
        ? msg.connectionType.slice(0, 40)
        : 'WebSocket';
    const quality =
      typeof msg.connectionQuality === 'string' && msg.connectionQuality.slice(0, 24)
        ? msg.connectionQuality.slice(0, 24)
        : 'Good';
    const now = Date.now();

    db.prepare(
      `UPDATE devices
       SET battery_level = COALESCE(?, battery_level),
           is_charging = ?,
           connection_type = ?,
           connection_quality = ?,
           status = 'connected',
           last_seen_at = ?
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
    ).run(battery, isCharging, connectionType, quality, now, targetDeviceId, client.userId);

    const updated = db
      .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ?`)
      .get(targetDeviceId, client.userId) as DeviceRow | undefined;

    if (updated) {
      broadcastToUser(
        client.userId,
        { type: 'device:updated', device: updated },
        (c) => c.role === 'user'
      );
    }
    return;
  }

  if (type === 'device:permissions' && (client.role === 'device' || client.role === 'agent')) {
    const targetDeviceId = client.deviceId || (typeof msg.deviceId === 'string' ? msg.deviceId : '');
    if (!targetDeviceId) return;
    const remote = msg.remoteControlAuthorized ? 1 : 0;
    const mirror = msg.screenMirrorAuthorized ? 1 : 0;
    const notify = msg.notificationsAuthorized ? 1 : 0;

    db.prepare(
      `UPDATE devices
       SET remote_control_authorized = ?,
           screen_mirror_authorized = ?,
           notifications_authorized = ?,
           last_seen_at = ?
       WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
    ).run(remote, mirror, notify, Date.now(), targetDeviceId, client.userId);

    const updated = db
      .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ?`)
      .get(targetDeviceId, client.userId) as DeviceRow | undefined;

    if (updated) {
      broadcastToUser(client.userId, { type: 'device:updated', device: updated });
    }
    return;
  }

  if (
    type === 'webrtc:offer' ||
    type === 'webrtc:answer' ||
    type === 'webrtc:ice' ||
    type === 'screen:request_start' ||
    type === 'screen:request_stop' ||
    type === 'screen:rejected' ||
    type === 'screen:stopped' ||
    type === 'screen:config' ||
    type === 'screen:frame'
  ) {
    const targetDeviceId =
      client.deviceId || (typeof msg.deviceId === 'string' ? msg.deviceId : '');
    if (!targetDeviceId) return;

    const device = db
      .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
      .get(targetDeviceId, client.userId) as DeviceRow | undefined;

    if (!device) {
      sendJson(client.ws, { type: 'error', message: 'Device not authorized' });
      return;
    }

    if (
      (type === 'screen:frame' || type === 'webrtc:offer') &&
      device.screen_mirror_authorized !== 1
    ) {
      sendJson(client.ws, {
        type: 'error',
        message: 'Screen mirroring permission not granted on device',
      });
      return;
    }

    // Relay between desktop and target device/agent
    broadcastToUser(
      client.userId,
      { ...msg, deviceId: targetDeviceId, fromRole: client.role },
      (c) => {
        if (c.ws === client.ws) return false;
        if (client.role === 'user') {
          return c.deviceId === targetDeviceId || c.role === 'agent';
        }
        return c.role === 'user';
      }
    );
    return;
  }

  if (type === 'control:input' && client.role === 'user') {
    const targetDeviceId = typeof msg.deviceId === 'string' ? msg.deviceId : '';
    if (!targetDeviceId) return;

    const device = db
      .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
      .get(targetDeviceId, client.userId) as DeviceRow | undefined;

    if (!device || device.remote_control_authorized !== 1) {
      sendJson(client.ws, {
        type: 'error',
        message: 'Remote control is disabled or not authorized on this Android device',
      });
      return;
    }

    broadcastToUser(
      client.userId,
      {
        type: 'control:input',
        deviceId: targetDeviceId,
        action: msg.action,
        x: msg.x,
        y: msg.y,
        x1: msg.x1,
        y1: msg.y1,
        x2: msg.x2,
        y2: msg.y2,
        text: msg.text,
        key: msg.key,
        phoneNumber: msg.phoneNumber,
        ts: Date.now(),
      },
      (c) => c.deviceId === targetDeviceId || c.role === 'agent'
    );
    return;
  }

  if (type === 'notification:push' && (client.role === 'device' || client.role === 'agent')) {
    const targetDeviceId = client.deviceId || (typeof msg.deviceId === 'string' ? msg.deviceId : '');
    if (!targetDeviceId) return;

    const device = db
      .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ? AND revoked_at IS NULL`)
      .get(targetDeviceId, client.userId) as DeviceRow | undefined;

    if (!device || device.notifications_authorized !== 1) {
      return;
    }

    const id = crypto.randomUUID();
    const kind =
      msg.kind === 'call' || msg.kind === 'sms' || msg.kind === 'app' ? msg.kind : 'app';
    const appName = typeof msg.appName === 'string' ? msg.appName.slice(0, 64) : 'Android';
    const title = typeof msg.title === 'string' ? msg.title.slice(0, 140) : 'Notification';
    const body = typeof msg.body === 'string' ? msg.body.slice(0, 500) : '';
    const callerNumber =
      typeof msg.callerNumber === 'string' ? msg.callerNumber.slice(0, 40) : null;
    const callState = typeof msg.callState === 'string' ? msg.callState.slice(0, 24) : null;
    const receivedAt = Date.now();

    db.prepare(
      `INSERT INTO notifications
       (id, device_id, user_id, kind, app_name, title, body, caller_number, call_state, received_at, dismissed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    ).run(id, targetDeviceId, client.userId, kind, appName, title, body, callerNumber, callState, receivedAt);

    broadcastToUser(
      client.userId,
      {
        type: 'notification:new',
        notification: {
          id,
          device_id: targetDeviceId,
          user_id: client.userId,
          kind,
          app_name: appName,
          title,
          body,
          caller_number: callerNumber,
          call_state: callState,
          received_at: receivedAt,
          dismissed: 0,
        },
      },
      (c) => c.role === 'user'
    );
  }
}

export function attachWebSocketServer(server: HttpServer): void {
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      return;
    }

    const token = url.searchParams.get('token') || '';
    const payload: JwtPayload | null = verifyToken(token);
    if (!payload) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    if (payload.role === 'device' && payload.deviceId) {
      const device = db
        .prepare(`SELECT id, revoked_at FROM devices WHERE id = ? AND user_id = ?`)
        .get(payload.deviceId, payload.sub) as { id: string; revoked_at: number | null } | undefined;
      if (!device || device.revoked_at !== null) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, payload);
    });
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage, payload: JwtPayload) => {
    const client: ConnectedClient = {
      ws,
      userId: payload.sub,
      role: payload.role,
      deviceId: payload.deviceId,
      ip: getClientIp(req),
      connectedAt: Date.now(),
    };

    let room = userRooms.get(client.userId);
    if (!room) {
      room = new Set<ConnectedClient>();
      userRooms.set(client.userId, room);
    }
    room.add(client);

    if ((client.role === 'device' || client.role === 'agent') && client.deviceId) {
      const now = Date.now();
      db.prepare(
        `UPDATE devices SET status = 'connected', last_seen_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
      ).run(now, client.deviceId, client.userId);
      const device = db
        .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ?`)
        .get(client.deviceId, client.userId) as DeviceRow | undefined;
      if (device) {
        broadcastToUser(
          client.userId,
          { type: 'device:updated', device },
          (c) => c.role === 'user'
        );
      }
      recordAudit(client.userId, 'ws.device_connected', client.ip, `Device connected via WebSocket`, client.deviceId);
    }

    sendJson(ws, {
      type: 'ws:ready',
      role: client.role,
      deviceId: client.deviceId ?? null,
      connectedAt: client.connectedAt,
    });

    ws.on('message', (data) => {
      handleMessage(client, data.toString());
    });

    ws.on('close', () => {
      const userRoom = userRooms.get(client.userId);
      if (userRoom) {
        userRoom.delete(client);
        if (userRoom.size === 0) {
          userRooms.delete(client.userId);
        }
      }

      if (client.role === 'device' && client.deviceId) {
        // Only mark offline if no other device socket remains active
        const remaining = Array.from(userRooms.get(client.userId) || []).some(
          (c) => c.deviceId === client.deviceId
        );
        if (!remaining) {
          db.prepare(
            `UPDATE devices SET status = 'offline', last_seen_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL`
          ).run(Date.now(), client.deviceId, client.userId);
          const device = db
            .prepare(`SELECT * FROM devices WHERE id = ? AND user_id = ?`)
            .get(client.deviceId, client.userId) as DeviceRow | undefined;
          if (device) {
            broadcastToUser(
              client.userId,
              { type: 'device:updated', device },
              (c) => c.role === 'user'
            );
          }
        }
      }
    });
  });
}
