import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const dbPath = path.resolve(process.env.LINKPHONE_DB_PATH || './storage/linkphone.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

export const storageUploadsDir = path.resolve(
  process.env.LINKPHONE_STORAGE_DIR || './storage',
  'uploads'
);
fs.mkdirSync(storageUploadsDir, { recursive: true });

export const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pairing_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    code TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at INTEGER,
    device_id TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    model TEXT NOT NULL,
    android_version TEXT NOT NULL,
    battery_level INTEGER,
    is_charging INTEGER NOT NULL DEFAULT 0,
    connection_type TEXT NOT NULL DEFAULT 'WebSocket',
    connection_quality TEXT NOT NULL DEFAULT 'Good',
    status TEXT NOT NULL DEFAULT 'connected',
    remote_control_authorized INTEGER NOT NULL DEFAULT 1,
    screen_mirror_authorized INTEGER NOT NULL DEFAULT 1,
    notifications_authorized INTEGER NOT NULL DEFAULT 1,
    last_seen_at INTEGER NOT NULL,
    paired_at INTEGER NOT NULL,
    revoked_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    app_name TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    caller_number TEXT,
    call_state TEXT,
    received_at INTEGER NOT NULL,
    dismissed INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS file_transfers (
    id TEXT PRIMARY KEY,
    device_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    direction TEXT NOT NULL,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    device_id TEXT,
    action TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    detail TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
`);

export interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  created_at: number;
}

export interface DeviceRow {
  id: string;
  user_id: string;
  name: string;
  model: string;
  android_version: string;
  battery_level: number | null;
  is_charging: number;
  connection_type: string;
  connection_quality: string;
  status: string;
  remote_control_authorized: number;
  screen_mirror_authorized: number;
  notifications_authorized: number;
  last_seen_at: number;
  paired_at: number;
  revoked_at: number | null;
}

export interface NotificationRow {
  id: string;
  device_id: string;
  user_id: string;
  kind: string;
  app_name: string;
  title: string;
  body: string;
  caller_number: string | null;
  call_state: string | null;
  received_at: number;
  dismissed: number;
}

export interface FileTransferRow {
  id: string;
  device_id: string;
  user_id: string;
  direction: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  status: string;
  created_at: number;
}

export interface AuditLogRow {
  id: string;
  user_id: string;
  device_id: string | null;
  action: string;
  ip_address: string;
  detail: string;
  created_at: number;
}

export function recordAudit(
  userId: string,
  action: string,
  ipAddress: string,
  detail: string,
  deviceId?: string | null
): void {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO audit_logs (id, user_id, device_id, action, ip_address, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, deviceId ?? null, action, ipAddress, detail, Date.now());
}
