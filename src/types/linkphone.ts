export interface UserProfile {
  id: string;
  email: string;
  name: string;
  createdAt: number;
}

export interface PairingSession {
  id: string;
  code: string;
  expiresAt: number;
  ttlSeconds: number;
  pairUrl: string;
  qrDataUrl: string;
}

export interface PairedDevice {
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

export interface DeviceNotification {
  id: string;
  device_id: string;
  user_id: string;
  kind: 'call' | 'sms' | 'app';
  app_name: string;
  title: string;
  body: string;
  caller_number: string | null;
  call_state: string | null;
  received_at: number;
  dismissed: number;
}

export interface FileTransferRecord {
  id: string;
  device_id: string;
  user_id: string;
  direction: 'pc_to_phone' | 'phone_to_pc';
  original_name: string;
  stored_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  status: 'completed' | 'cancelled' | 'error';
  created_at: number;
}

export interface AuditLogEntry {
  id: string;
  user_id: string;
  device_id: string | null;
  action: string;
  ip_address: string;
  detail: string;
  created_at: number;
}

export interface LocalTransferProgress {
  id: string;
  fileName: string;
  sizeBytes: number;
  direction: 'pc_to_phone' | 'phone_to_pc';
  progress: number;
  status: 'uploading' | 'completed' | 'cancelled' | 'error';
  error?: string;
  abort?: () => void;
}
