import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Smartphone,
  Plus,
  LogOut,
  Battery,
  BatteryCharging,
  Wifi,
  PhoneIncoming,
  PhoneCall,
  MessageSquare,
  Bell,
  Upload,
  Download,
  X,
  Trash2,
  Shield,
  Unplug,
} from 'lucide-react';
import { api, buildWsUrl } from '../services/api';
import type {
  AuditLogEntry,
  DeviceNotification,
  FileTransferRecord,
  LocalTransferProgress,
  PairedDevice,
  UserProfile,
} from '../types/linkphone';
import { PairingModal } from '../components/PairingModal';
import { ScreenMirrorPanel } from '../components/ScreenMirrorPanel';

interface DashboardPageProps {
  token: string;
  user: UserProfile;
  onSignOut: () => void;
  onOpenCompanionWithCode: (code: string) => void;
  openPairingOnMount?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function translateStatus(status: string): string {
  if (status === 'connected') return 'Ulangan';
  if (status === 'offline') return 'Oflayn';
  if (status === 'disconnected') return 'Uzilgan';
  if (status === 'completed') return 'Yakunlandi';
  if (status === 'cancelled') return 'Bekor qilindi';
  if (status === 'error') return 'Xatolik';
  if (status === 'uploading') return 'Yuklanmoqda';
  return status;
}

export function DashboardPage({
  token,
  user,
  onSignOut,
  onOpenCompanionWithCode,
  openPairingOnMount = false,
}: DashboardPageProps) {
  const [devices, setDevices] = useState<PairedDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<DeviceNotification[]>([]);
  const [files, setFiles] = useState<FileTransferRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [activeUploads, setActiveUploads] = useState<LocalTransferProgress[]>([]);

  const [tab, setTab] = useState<'mirror' | 'notifications' | 'files' | 'security'>('mirror');
  const [pairingOpen, setPairingOpen] = useState(openPairingOnMount);
  const [wsConnected, setWsConnected] = useState(false);
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [lastFrameUrl, setLastFrameUrl] = useState<string | null>(null);
  const [streamActive, setStreamActive] = useState(false);
  const [streamNotice, setStreamNotice] = useState<string | null>(null);
  const [streamStats, setStreamStats] = useState({ fps: 30, resolution: '720p', mode: 'WebRTC' });

  const [dialNumber, setDialNumber] = useState('');
  const [dialFeedback, setDialFeedback] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);

  const selectedDevice = devices.find((d) => d.id === selectedDeviceId) || devices[0] || null;

  const refreshAll = async () => {
    try {
      const [devRes, notifRes, fileRes, auditRes] = await Promise.all([
        api.getDevices(token),
        api.getNotifications(token),
        api.getFiles(token),
        api.getAuditLogs(token),
      ]);
      setDevices(devRes.devices);
      setNotifications(notifRes.notifications);
      setFiles(fileRes.files);
      setAuditLogs(auditRes.logs);
      if (devRes.devices.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(devRes.devices[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ishchi maydon ma’lumotlarini yuklab bo‘lmadi');
    }
  };

  useEffect(() => {
    void refreshAll();
  }, [token]);

  useEffect(() => {
    let closedByUnmount = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      const ws = new WebSocket(buildWsUrl(token));
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 5000);
        ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
      };

      ws.onmessage = async (ev) => {
        const msg = JSON.parse(ev.data) as Record<string, unknown>;
        if (msg.type === 'pong' && typeof msg.ts === 'number') {
          setRttMs(Math.max(1, Date.now() - msg.ts));
        } else if (msg.type === 'device:paired' && msg.device) {
          const d = msg.device as PairedDevice;
          setDevices((prev) => [d, ...prev.filter((x) => x.id !== d.id)]);
          setSelectedDeviceId(d.id);
          setPairingOpen(false);
          void api.getAuditLogs(token).then((r) => setAuditLogs(r.logs)).catch(() => {});
        } else if (msg.type === 'device:updated' && msg.device) {
          const d = msg.device as PairedDevice;
          setDevices((prev) => prev.map((x) => (x.id === d.id ? d : x)));
        } else if (msg.type === 'device:disconnected' && typeof msg.deviceId === 'string') {
          setDevices((prev) => prev.filter((x) => x.id !== msg.deviceId));
          setRemoteStream(null);
          setLastFrameUrl(null);
          setStreamActive(false);
        } else if (msg.type === 'notification:new' && msg.notification) {
          const n = msg.notification as DeviceNotification;
          setNotifications((prev) => [n, ...prev]);
        } else if (msg.type === 'file:available' && msg.transfer) {
          const f = msg.transfer as FileTransferRecord;
          setFiles((prev) => [f, ...prev.filter((x) => x.id !== f.id)]);
        } else if (msg.type === 'screen:rejected') {
          setStreamActive(false);
          setStreamNotice(
            typeof msg.reason === 'string'
              ? msg.reason
              : 'Foydalanuvchi telefonda ekran uzatish so‘rovini rad etdi.'
          );
        } else if (msg.type === 'screen:stopped') {
          setStreamActive(false);
          setRemoteStream(null);
          setLastFrameUrl(null);
          setStreamNotice('Ekran uzatish telefonda to‘xtatildi.');
        } else if (msg.type === 'screen:frame' && typeof msg.frame === 'string') {
          setLastFrameUrl(msg.frame);
          setStreamActive(true);
          setStreamNotice(null);
          setStreamStats({
            fps: typeof msg.fps === 'number' ? msg.fps : 30,
            resolution: typeof msg.resolution === 'string' ? msg.resolution : '720p',
            mode: typeof msg.mode === 'string' ? msg.mode : 'WS Kadr',
          });
        } else if (msg.type === 'webrtc:offer' && msg.sdp && typeof msg.deviceId === 'string') {
          if (pcRef.current) pcRef.current.close();
          const pc = new RTCPeerConnection({
            iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
          });
          pcRef.current = pc;
          pc.ontrack = (trackEv) => {
            if (trackEv.streams[0]) {
              setRemoteStream(trackEv.streams[0]);
              setStreamActive(true);
              setStreamNotice(null);
            }
          };
          pc.onicecandidate = (iceEv) => {
            if (iceEv.candidate && ws.readyState === WebSocket.OPEN) {
              ws.send(
                JSON.stringify({
                  type: 'webrtc:ice',
                  deviceId: msg.deviceId,
                  candidate: iceEv.candidate,
                })
              );
            }
          };
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          ws.send(JSON.stringify({ type: 'webrtc:answer', deviceId: msg.deviceId, sdp: answer }));
        } else if (msg.type === 'webrtc:ice' && pcRef.current && msg.candidate) {
          await pcRef.current.addIceCandidate(
            new RTCIceCandidate(msg.candidate as RTCIceCandidateInit)
          );
        } else if (msg.type === 'error' && typeof msg.message === 'string') {
          setError(msg.message);
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (pingTimer) window.clearInterval(pingTimer);
        if (!closedByUnmount) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      if (pcRef.current) pcRef.current.close();
      wsRef.current?.close();
    };
  }, [token]);

  const sendWsMessage = (payload: Record<string, unknown>) => {
    if (payload.type === 'screen:request_start') {
      setStreamNotice('Telefonga ekran uzatish so‘rovi yuborildi. Telefonda ruxsat bering.');
    }
    if (payload.type === 'screen:request_stop') {
      setStreamActive(false);
      setRemoteStream(null);
      setLastFrameUrl(null);
      setStreamNotice(null);
    }
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const handleDialOnPhone = () => {
    if (!selectedDevice || !dialNumber.trim()) return;
    const cleaned = dialNumber.trim().replace(/[^\d+*#]/g, '');
    if (!cleaned) return;
    sendWsMessage({
      type: 'control:input',
      deviceId: selectedDevice.id,
      action: 'dial',
      phoneNumber: cleaned,
    });
    setDialFeedback(`${cleaned} raqami telefonda terish uchun yuborildi.`);
    window.setTimeout(() => setDialFeedback(null), 4000);
  };

  const handleDisconnectDevice = async (deviceId: string) => {
    try {
      await api.disconnectDevice(token, deviceId);
      setDevices((prev) => prev.filter((d) => d.id !== deviceId));
      setRemoteStream(null);
      setLastFrameUrl(null);
      setStreamActive(false);
      void api.getAuditLogs(token).then((r) => setAuditLogs(r.logs)).catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Qurilmani uzib bo‘lmadi');
    }
  };

  const handleUploadToPhone = (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || !selectedDevice) return;
    Array.from(fileList).forEach((file) => {
      const localId = crypto.randomUUID();
      const upload = api.uploadFileWithProgress({
        token,
        deviceId: selectedDevice.id,
        file,
        direction: 'pc_to_phone',
        onProgress: (update) => {
          setActiveUploads((prev) =>
            prev.map((item) => (item.id === localId ? { ...item, ...update } : item))
          );
        },
      });
      setActiveUploads((prev) => [
        {
          id: localId,
          fileName: file.name,
          sizeBytes: file.size,
          direction: 'pc_to_phone',
          progress: 0,
          status: 'uploading',
          abort: upload.abort,
        },
        ...prev,
      ]);
      void upload.promise.catch(() => {});
    });
    e.target.value = '';
  };

  const handleDismissNotification = async (id: string) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    await api.dismissNotification(token, id).catch(() => {});
  };

  const handleDeleteFile = async (id: string) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    await api.deleteFile(token, id).catch(() => {});
  };

  const deviceNotifications = selectedDevice
    ? notifications.filter((n) => n.device_id === selectedDevice.id)
    : notifications;
  const callNotifications = deviceNotifications.filter((n) => n.kind === 'call');
  const deviceFiles = selectedDevice
    ? files.filter((f) => f.device_id === selectedDevice.id)
    : files;

  return (
    <div className="mx-auto max-w-7xl px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Ishchi maydon</span>
            <span aria-hidden="true">/</span>
            <span className="text-slate-200">{user.name}</span>
            <span aria-hidden="true">·</span>
            <span className={wsConnected ? 'text-emerald-400' : 'text-amber-400'}>
              {wsConnected ? `Jonli aloqa faol${rttMs ? ` (${rttMs} ms)` : ''}` : 'Qayta ulanmoqda'}
            </span>
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">Qurilma boshqaruv markazi</h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setPairingOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            Qurilma ulash
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            <LogOut className="h-3.5 w-3.5" />
            Chiqish
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Xatoni yopish">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!selectedDevice ? (
        <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-12 text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-800 bg-[#060913] text-blue-400">
            <Smartphone className="h-7 w-7" />
          </div>
          <h2 className="font-display text-xl font-semibold text-white">Ulangan Android qurilma yo‘q</h2>
          <p className="mx-auto max-w-md text-sm text-slate-400">
            Xavfsiz 6 xonali ulanish kodi va QR kodni olish uchun «Qurilma ulash» tugmasini bosing.
            Mahalliy Android ilovasi, Ubuntu ADB/scrcpy agenti yoki Veb-hamroh orqali ulanishingiz
            mumkin.
          </p>
          <button
            type="button"
            onClick={() => setPairingOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors"
          >
            <Plus className="h-4 w-4" />
            Ulanish kodini yaratish
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-4 rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-4 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-400">Faol qurilma</span>
                {devices.length > 1 && (
                  <select
                    aria-label="Ulangan qurilmani tanlash"
                    value={selectedDevice.id}
                    onChange={(e) => setSelectedDeviceId(e.target.value)}
                    className="rounded border border-slate-700 bg-[#060913] px-2 py-1 text-xs text-white"
                  >
                    {devices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-3">
                <div>
                  <p className="font-display text-lg font-semibold text-white">{selectedDevice.name}</p>
                  <p className="text-xs text-slate-400">
                    {selectedDevice.model} · {selectedDevice.android_version}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDisconnectDevice(selectedDevice.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-500/20 transition-colors shrink-0"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  Uzish
                </button>
              </div>
            </div>

            <div className="lg:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-4">
                <p className="text-xs text-slate-400">Batareya</p>
                <div className="mt-2 flex items-center gap-2">
                  {selectedDevice.is_charging ? (
                    <BatteryCharging className="h-4 w-4 text-emerald-400" />
                  ) : (
                    <Battery className="h-4 w-4 text-blue-400" />
                  )}
                  <span className="font-mono text-lg font-semibold text-white tabular-nums">
                    {selectedDevice.battery_level !== null ? `${selectedDevice.battery_level}%` : 'Mavjud emas'}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-4">
                <p className="text-xs text-slate-400">Ulanish turi</p>
                <div className="mt-2 flex items-center gap-2">
                  <Wifi className="h-4 w-4 text-blue-400" />
                  <span className="text-sm font-semibold text-white truncate">
                    {selectedDevice.connection_type}
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-4">
                <p className="text-xs text-slate-400">Aloqa sifati</p>
                <p className="mt-2 font-mono text-sm font-semibold text-white tabular-nums">
                  {selectedDevice.connection_quality}
                  {rttMs ? ` · ${rttMs} ms` : ''}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-4">
                <p className="text-xs text-slate-400">Qurilma holati</p>
                <p
                  className={`mt-2 text-sm font-semibold ${
                    selectedDevice.status === 'connected' ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {translateStatus(selectedDevice.status)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-800 bg-[#0B1120]/95 p-1 w-fit">
            {(
              [
                ['mirror', 'Ekran va boshqaruv'],
                ['notifications', `Qo‘ng‘iroq va xabarlar (${deviceNotifications.length})`],
                ['files', `Fayl almashish (${deviceFiles.length})`],
                ['security', 'Xavfsizlik va audit'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === key
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === 'mirror' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8">
                <ScreenMirrorPanel
                  device={selectedDevice}
                  wsConnected={wsConnected}
                  sendWsMessage={sendWsMessage}
                  remoteStream={remoteStream}
                  lastFrameUrl={lastFrameUrl}
                  streamActive={streamActive}
                  streamNotice={streamNotice}
                  streamStats={streamStats}
                />
              </div>

              <div className="lg:col-span-4 space-y-5">
                {/* Telefon qilish (Dialer) */}
                <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-white">Telefonda qo‘ng‘iroq qilish</h3>
                    <PhoneCall className="h-4 w-4 text-emerald-400" />
                  </div>
                  <p className="text-xs text-slate-400">
                    Raqamni kiriting va telefoningizdagi terish oynasida qo‘ng‘iroqni boshlang.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="tel"
                      value={dialNumber}
                      onChange={(e) => setDialNumber(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleDialOnPhone();
                        }
                      }}
                      placeholder="+998 90 123 45 67"
                      className="flex-1 rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 font-mono text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={!selectedDevice.remote_control_authorized || !dialNumber.trim() || selectedDevice.status !== 'connected'}
                      onClick={handleDialOnPhone}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                    >
                      <PhoneCall className="h-3.5 w-3.5" />
                      Terish
                    </button>
                  </div>
                  {dialFeedback && (
                    <p className="text-xs text-emerald-300">{dialFeedback}</p>
                  )}
                </div>

                <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-white">Oxirgi qo‘ng‘iroqlar</h3>
                    <PhoneIncoming className="h-4 w-4 text-blue-400" />
                  </div>
                  {callNotifications.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Ushbu qurilmadan hali kiruvchi qo‘ng‘iroq xabarlari kelmadi.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {callNotifications.slice(0, 4).map((c) => (
                        <div
                          key={c.id}
                          className="rounded-xl border border-slate-800 bg-[#060913] p-3 text-xs space-y-1"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-white">{c.body || c.title}</span>
                            <span className="font-mono text-amber-400">{c.call_state || 'jiringlamoqda'}</span>
                          </div>
                          {c.caller_number && (
                            <p className="font-mono text-slate-400">{c.caller_number}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                  <p className="border-t border-slate-800 pt-2.5 text-[11px] text-slate-500">
                    Qo‘ng‘iroq xabarnomalari faqat qo‘ng‘iroq qiluvchi ma’lumotini ko‘rsatadi; ovozli aloqa telefonda qoladi.
                  </p>
                </div>

                <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-white">So‘nggi fayllar</h3>
                    <button
                      type="button"
                      onClick={() => setTab('files')}
                      className="text-xs text-blue-400 hover:text-blue-300"
                    >
                      Fayllarga o‘tish
                    </button>
                  </div>
                  {deviceFiles.length === 0 ? (
                    <p className="text-xs text-slate-400">Hali fayl o‘tkazilmagan.</p>
                  ) : (
                    <div className="space-y-2">
                      {deviceFiles.slice(0, 4).map((f) => (
                        <div
                          key={f.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-slate-200">{f.original_name}</p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatBytes(f.size_bytes)} · {f.direction === 'pc_to_phone' ? 'PC → Telefon' : 'Telefon → PC'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => api.downloadFileBlob(token, f)}
                            className="text-blue-400 hover:text-blue-300 shrink-0"
                            aria-label={`${f.original_name} faylini yuklab olish`}
                          >
                            <Download className="h-4 w-4" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'notifications' && (
            <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Android bildirishnoma va qo‘ng‘iroq ko‘prigi
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    NotificationListenerService va telefon holati orqali uzatilgan jonli xabarnomalar.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="tel"
                    value={dialNumber}
                    onChange={(e) => setDialNumber(e.target.value)}
                    placeholder="+998 90 123 45 67"
                    className="rounded-lg border border-slate-700 bg-[#060913] px-3 py-1.5 font-mono text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!selectedDevice.remote_control_authorized || !dialNumber.trim()}
                    onClick={handleDialOnPhone}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                  >
                    <PhoneCall className="h-3.5 w-3.5" />
                    Telefonda terish
                  </button>
                </div>
              </div>

              {deviceNotifications.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-400">
                  {selectedDevice.name} qurilmasidan hali bildirishnomalar kelmadi.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {deviceNotifications.map((n) => (
                    <div key={n.id} className="flex items-start justify-between gap-4 py-4">
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-800 bg-[#060913] text-blue-400">
                          {n.kind === 'call' ? (
                            <PhoneIncoming className="h-4 w-4 text-amber-400" />
                          ) : n.kind === 'sms' ? (
                            <MessageSquare className="h-4 w-4 text-blue-400" />
                          ) : (
                            <Bell className="h-4 w-4 text-indigo-400" />
                          )}
                        </div>
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                            <span className="font-medium text-slate-200">{n.app_name}</span>
                            <span aria-hidden="true">·</span>
                            <span className="uppercase">{n.kind}</span>
                            {n.call_state && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-400">{n.call_state}</span>
                              </>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">{formatTime(n.received_at)}</span>
                          </div>
                          <p className="text-sm font-semibold text-white">{n.title}</p>
                          <p className="text-xs text-slate-300">
                            {n.body} {n.caller_number ? `(${n.caller_number})` : ''}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDismissNotification(n.id)}
                        className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-white transition-colors"
                        aria-label="Bildirishnomani yopish"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'files' && (
            <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-6 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Ikki tomonlama fayl almashinuvi
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {selectedDevice.name} qurilmasiga 50 MB gacha fayl yuboring yoki telefondan kelgan fayllarni yuklab oling.
                  </p>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors">
                  <Upload className="h-4 w-4" />
                  Telefonga fayl yuborish
                  <input type="file" multiple onChange={handleUploadToPhone} className="hidden" />
                </label>
              </div>

              {activeUploads.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-medium text-slate-300">Faol o‘tkazmalar</p>
                  {activeUploads.map((item) => (
                    <div
                      key={item.id}
                      className="rounded-xl border border-slate-800 bg-[#060913] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="truncate font-medium text-white">{item.fileName}</span>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-slate-400 tabular-nums">
                            {formatBytes(item.sizeBytes)} · {item.progress}% · {translateStatus(item.status)}
                          </span>
                          {item.status === 'uploading' && item.abort && (
                            <button
                              type="button"
                              onClick={item.abort}
                              className="rounded border border-rose-500/40 px-2 py-0.5 text-rose-300 hover:bg-rose-500/10"
                            >
                              Bekor qilish
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full transition-all ${
                            item.status === 'error'
                              ? 'bg-rose-500'
                              : item.status === 'cancelled'
                              ? 'bg-amber-500'
                              : 'bg-blue-500'
                          }`}
                          style={{ width: `${item.progress}%` }}
                        />
                      </div>
                      {item.error && <p className="text-xs text-rose-300">{item.error}</p>}
                    </div>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Fayl nomi</th>
                      <th className="py-2.5 px-4 font-medium">Yo‘nalish</th>
                      <th className="py-2.5 px-4 font-medium text-right">Hajmi</th>
                      <th className="py-2.5 px-4 font-medium">Holati</th>
                      <th className="py-2.5 px-4 font-medium">Vaqti</th>
                      <th className="py-2.5 pl-4 font-medium text-right">Amallar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {deviceFiles.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-10 text-center text-slate-500">
                          Hali fayl o‘tkazmalari qayd etilmagan.
                        </td>
                      </tr>
                    ) : (
                      deviceFiles.map((f) => (
                        <tr key={f.id} className="hover:bg-slate-900/40">
                          <td className="py-3 pr-4 font-medium text-white">{f.original_name}</td>
                          <td className="py-3 px-4 text-slate-300">
                            {f.direction === 'pc_to_phone' ? 'PC → Telefon' : 'Telefon → PC'}
                          </td>
                          <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                            {formatBytes(f.size_bytes)}
                          </td>
                          <td className="py-3 px-4 text-emerald-400">{translateStatus(f.status)}</td>
                          <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">
                            {formatTime(f.created_at)}
                          </td>
                          <td className="py-3 pl-4 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => api.downloadFileBlob(token, f)}
                                className="rounded border border-slate-700 px-2.5 py-1 text-blue-300 hover:border-blue-500"
                              >
                                Yuklab olish
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteFile(f.id)}
                                className="rounded border border-slate-800 p-1 text-slate-400 hover:text-rose-300"
                                aria-label={`${f.original_name} faylini o‘chirish`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'security' && (
            <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-6 space-y-6">
              <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
                <Shield className="h-5 w-5 text-blue-400" />
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Ruxsatlar va xavfsizlik auditi
                  </h2>
                  <p className="text-xs text-slate-400">
                    {selectedDevice.name} qurilmasi uchun berilgan ruxsatlar va so‘nggi sessiya hodisalari.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="rounded-xl border border-slate-800 bg-[#060913] p-4">
                  <p className="text-slate-400">Ekran aks ettirish</p>
                  <p className="mt-1 font-semibold text-white">
                    {selectedDevice.screen_mirror_authorized ? 'Foydalanuvchi ruxsat bergan' : 'Rad etilgan'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#060913] p-4">
                  <p className="text-slate-400">Masofaviy sichqoncha/klaviatura</p>
                  <p className="mt-1 font-semibold text-white">
                    {selectedDevice.remote_control_authorized ? 'Foydalanuvchi ruxsat bergan' : 'Rad etilgan'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-[#060913] p-4">
                  <p className="text-slate-400">Bildirishnomalar ko‘prigi</p>
                  <p className="mt-1 font-semibold text-white">
                    {selectedDevice.notifications_authorized ? 'Foydalanuvchi ruxsat bergan' : 'Rad etilgan'}
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-slate-400">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Hodisa</th>
                      <th className="py-2 px-4 font-medium">Tafsilot</th>
                      <th className="py-2 px-4 font-medium">IP manzil</th>
                      <th className="py-2 pl-4 font-medium text-right">Vaqt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {auditLogs.map((log) => (
                      <tr key={log.id}>
                        <td className="py-2.5 pr-4 font-mono text-blue-300">{log.action}</td>
                        <td className="py-2.5 px-4 text-slate-200">{log.detail}</td>
                        <td className="py-2.5 px-4 font-mono text-slate-400">{log.ip_address}</td>
                        <td className="py-2.5 pl-4 text-right font-mono text-slate-400 tabular-nums">
                          {formatTime(log.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      <PairingModal
        open={pairingOpen}
        token={token}
        onClose={() => setPairingOpen(false)}
        onOpenLocalCompanion={(code) => {
          setPairingOpen(false);
          onOpenCompanionWithCode(code);
        }}
      />
    </div>
  );
}
