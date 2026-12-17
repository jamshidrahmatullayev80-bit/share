import type {
  AuditLogEntry,
  DeviceNotification,
  FileTransferRecord,
  LocalTransferProgress,
  PairedDevice,
  PairingSession,
  UserProfile,
} from '../types/linkphone';

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(url, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
  if (!res.ok) {
    throw new Error(data.error || data.detail || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getBootstrapStatus: () => requestJson<{ hasUsers: boolean }>('/api/auth/bootstrap-status'),

  register: (payload: { email: string; name: string; password: string }) =>
    requestJson<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    requestJson<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMe: (token: string) => requestJson<{ user: UserProfile }>('/api/auth/me', {}, token),

  createPairing: (token: string) =>
    requestJson<PairingSession>('/api/pairing/create', { method: 'POST' }, token),

  getPairingStatus: (token: string, code: string) =>
    requestJson<{ status: string; deviceId?: string }>(`/api/pairing/status/${code}`, {}, token),

  confirmPairing: (payload: {
    code: string;
    confirmed: boolean;
    deviceName: string;
    model: string;
    androidVersion: string;
    connectionType: string;
    batteryLevel: number | null;
    isCharging: boolean;
    remoteControlAuthorized: boolean;
    screenMirrorAuthorized: boolean;
    notificationsAuthorized: boolean;
  }) =>
    requestJson<{ device: PairedDevice; deviceToken: string }>('/api/pairing/confirm', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getDevices: (token: string) => requestJson<{ devices: PairedDevice[] }>('/api/devices', {}, token),

  disconnectDevice: (token: string, deviceId: string) =>
    requestJson<{ ok: boolean; deviceId: string }>(
      `/api/devices/${deviceId}/disconnect`,
      { method: 'POST' },
      token
    ),

  getNotifications: (token: string, deviceId?: string) =>
    requestJson<{ notifications: DeviceNotification[] }>(
      deviceId ? `/api/notifications?deviceId=${encodeURIComponent(deviceId)}` : '/api/notifications',
      {},
      token
    ),

  pushNotification: (
    deviceToken: string,
    payload: {
      kind: 'call' | 'sms' | 'app';
      appName: string;
      title: string;
      body: string;
      callerNumber?: string;
      callState?: string;
    }
  ) =>
    requestJson<{ notification: DeviceNotification }>(
      '/api/notifications',
      { method: 'POST', body: JSON.stringify(payload) },
      deviceToken
    ),

  dismissNotification: (token: string, notificationId: string) =>
    requestJson<{ ok: boolean }>(
      `/api/notifications/${notificationId}/dismiss`,
      { method: 'PATCH' },
      token
    ),

  getFiles: (token: string, deviceId?: string) =>
    requestJson<{ files: FileTransferRecord[] }>(
      deviceId ? `/api/files?deviceId=${encodeURIComponent(deviceId)}` : '/api/files',
      {},
      token
    ),

  deleteFile: (token: string, fileId: string) =>
    requestJson<{ ok: boolean }>(`/api/files/${fileId}`, { method: 'DELETE' }, token),

  getAuditLogs: (token: string) =>
    requestJson<{ logs: AuditLogEntry[] }>('/api/audit', {}, token),

  uploadFileWithProgress: (params: {
    token: string;
    deviceId: string;
    file: File;
    direction: 'pc_to_phone' | 'phone_to_pc';
    onProgress: (update: Partial<LocalTransferProgress>) => void;
  }): { promise: Promise<FileTransferRecord>; abort: () => void } => {
    const xhr = new XMLHttpRequest();
    const promise = new Promise<FileTransferRecord>((resolve, reject) => {
      xhr.open('POST', '/api/files/upload', true);
      xhr.setRequestHeader('Authorization', `Bearer ${params.token}`);
      xhr.setRequestHeader('X-Device-Id', params.deviceId);
      xhr.setRequestHeader('X-File-Name', encodeURIComponent(params.file.name));
      xhr.setRequestHeader('X-Direction', params.direction);
      xhr.setRequestHeader('Content-Type', params.file.type || 'application/octet-stream');

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          params.onProgress({ progress: Math.round((ev.loaded / ev.total) * 100) });
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          const parsed = JSON.parse(xhr.responseText) as { transfer: FileTransferRecord };
          params.onProgress({ progress: 100, status: 'completed' });
          resolve(parsed.transfer);
        } else {
          let errMsg = `Upload failed (${xhr.status})`;
          try {
            const parsed = JSON.parse(xhr.responseText) as { error?: string };
            if (parsed.error) errMsg = parsed.error;
          } catch {
            // ignore
          }
          params.onProgress({ status: 'error', error: errMsg });
          reject(new Error(errMsg));
        }
      };

      xhr.onerror = () => {
        params.onProgress({ status: 'error', error: 'Network error during file transfer' });
        reject(new Error('Network error during file transfer'));
      };

      xhr.onabort = () => {
        params.onProgress({ status: 'cancelled' });
        reject(new Error('Transfer cancelled'));
      };

      xhr.send(params.file);
    });

    return { promise, abort: () => xhr.abort() };
  },

  downloadFileBlob: async (token: string, file: FileTransferRecord): Promise<void> => {
    const res = await fetch(`/api/files/${file.id}/download`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Download failed (${res.status})`);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = file.original_name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },
};

export function buildWsUrl(token: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
}
