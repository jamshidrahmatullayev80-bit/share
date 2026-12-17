import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Smartphone,
  ShieldCheck,
  MonitorUp,
  Bell,
  FolderUp,
  Download,
  LogOut,
  BatteryCharging,
  PhoneCall,
  Check,
  X,
} from 'lucide-react';
import { api, buildWsUrl } from '../services/api';
import type { FileTransferRecord, PairedDevice } from '../types/linkphone';

interface MobileCompanionPageProps {
  initialCode?: string;
  onConnectionStateChange?: (connected: boolean, deviceName?: string) => void;
}

const COMPANION_STORAGE_KEY = 'linkphone_companion_session';

interface StoredCompanionSession {
  deviceToken: string;
  pairedDevice: PairedDevice;
}

function loadStoredCompanionSession(): StoredCompanionSession | null {
  try {
    const raw = window.localStorage.getItem(COMPANION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredCompanionSession;
    if (parsed && typeof parsed.deviceToken === 'string' && parsed.pairedDevice?.id) {
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function saveCompanionSession(session: StoredCompanionSession | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(COMPANION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(COMPANION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage write errors
  }
}

interface BatteryManagerLike {
  level: number;
  charging: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export function MobileCompanionPage({
  initialCode = '',
  onConnectionStateChange,
}: MobileCompanionPageProps) {
  const initialStored = useRef<StoredCompanionSession | null>(loadStoredCompanionSession());
  const [code, setCode] = useState(initialCode);
  const [deviceName, setDeviceName] = useState('Android Smartfon');
  const [model, setModel] = useState('Android');
  const [androidVersion, setAndroidVersion] = useState('Android 14');
  const [remoteAuthorized, setRemoteAuthorized] = useState(true);
  const [mirrorAuthorized, setMirrorAuthorized] = useState(true);
  const [notifyAuthorized, setNotifyAuthorized] = useState(true);
  const [confirmed, setConfirmed] = useState(true);

  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [isCharging, setIsCharging] = useState(false);

  const [pairedDevice, setPairedDevice] = useState<PairedDevice | null>(
    initialStored.current?.pairedDevice ?? null
  );
  const [deviceToken, setDeviceToken] = useState<string | null>(
    initialStored.current?.deviceToken ?? null
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pairingBusy, setPairingBusy] = useState(false);

  const [pendingMirrorRequest, setPendingMirrorRequest] = useState<{
    resolution: string;
    fps: number;
  } | null>(null);
  const [pendingDialNumber, setPendingDialNumber] = useState<string | null>(null);

  const [sharingStream, setSharingStream] = useState(false);
  const [receivedInputs, setReceivedInputs] = useState<string[]>([]);
  const [typedPreview, setTypedPreview] = useState('');
  const [tapDot, setTapDot] = useState<{ x: number; y: number } | null>(null);
  const [files, setFiles] = useState<FileTransferRecord[]>([]);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const [notifKind, setNotifKind] = useState<'call' | 'sms' | 'app'>('call');
  const [notifTitle, setNotifTitle] = useState('Kiruvchi qo‘ng‘iroq');
  const [notifBody, setNotifBody] = useState('Ish raqami');
  const [callerNumber, setCallerNumber] = useState('+998 90 123 45 67');

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const frameTimerRef = useRef<number | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const batteryRef = useRef<{ level: number | null; charging: boolean }>({
    level: batteryLevel,
    charging: isCharging,
  });

  useEffect(() => {
    batteryRef.current = { level: batteryLevel, charging: isCharging };
  }, [batteryLevel, isCharging]);

  const supportsDisplayCapture =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');

  useEffect(() => {
    if (initialCode) setCode(initialCode);
  }, [initialCode]);

  useEffect(() => {
    const ua = navigator.userAgent;
    const match = ua.match(/Android\s([\d.]+)/);
    if (match) {
      setAndroidVersion(`Android ${match[1]}`);
    }
    const navWithBattery = navigator as Navigator & {
      getBattery?: () => Promise<BatteryManagerLike>;
    };
    let batteryObj: BatteryManagerLike | null = null;
    const syncBattery = () => {
      if (!batteryObj) return;
      setBatteryLevel(Math.round(batteryObj.level * 100));
      setIsCharging(batteryObj.charging);
    };
    if (typeof navWithBattery.getBattery === 'function') {
      navWithBattery
        .getBattery()
        .then((b) => {
          batteryObj = b;
          syncBattery();
          b.addEventListener('levelchange', syncBattery);
          b.addEventListener('chargingchange', syncBattery);
        })
        .catch(() => {});
    }
    return () => {
      if (batteryObj) {
        batteryObj.removeEventListener('levelchange', syncBattery);
        batteryObj.removeEventListener('chargingchange', syncBattery);
      }
    };
  }, []);

  useEffect(() => {
    onConnectionStateChange?.(Boolean(pairedDevice && deviceToken), pairedDevice?.name);
  }, [pairedDevice, deviceToken, onConnectionStateChange]);

  useEffect(() => {
    if (!deviceToken || !pairedDevice) return;

    let cancelled = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connectWs = () => {
      if (cancelled) return;
      if (
        wsRef.current &&
        (wsRef.current.readyState === WebSocket.OPEN ||
          wsRef.current.readyState === WebSocket.CONNECTING)
      ) {
        return;
      }

      const ws = new WebSocket(buildWsUrl(deviceToken));
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelled) return;
        setWsConnected(true);
        ws.send(
          JSON.stringify({
            type: 'device:telemetry',
            deviceId: pairedDevice.id,
            batteryLevel: batteryRef.current.level,
            isCharging: batteryRef.current.charging,
            connectionType: 'Android Veb-hamroh',
            connectionQuality: 'Barqaror',
          })
        );
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 15000);
      };

      ws.onmessage = async (ev) => {
        const msg = JSON.parse(ev.data) as Record<string, unknown>;
        if (msg.type === 'screen:request_start') {
          setPendingMirrorRequest({
            resolution: typeof msg.resolution === 'string' ? msg.resolution : '720p',
            fps: typeof msg.fps === 'number' ? msg.fps : 30,
          });
          if ('vibrate' in navigator) {
            navigator.vibrate?.(120);
          }
        } else if (msg.type === 'screen:request_stop') {
          setPendingMirrorRequest(null);
          stopScreenShare(false);
        } else if (msg.type === 'control:input') {
          if (msg.action === 'tap') {
            const nx = Number(msg.x ?? 0.5);
            const ny = Number(msg.y ?? 0.5);
            setTapDot({ x: nx * 100, y: ny * 100 });
            setReceivedInputs((prev) => [`Bosish (${nx}, ${ny})`, ...prev].slice(0, 12));
          } else if (msg.action === 'swipe') {
            setTapDot({ x: Number(msg.x2 ?? 0.5) * 100, y: Number(msg.y2 ?? 0.5) * 100 });
            setReceivedInputs((prev) =>
              [`Surish (${msg.x1}, ${msg.y1}) → (${msg.x2}, ${msg.y2})`, ...prev].slice(0, 12)
            );
          } else if (msg.action === 'text') {
            const txt = String(msg.text || '');
            setTypedPreview((prev) => (prev + txt).slice(-160));
            setReceivedInputs((prev) => [`Matn: "${txt}"`, ...prev].slice(0, 12));
          } else if (msg.action === 'key') {
            const k = String(msg.key || '');
            if (k === 'backspace') {
              setTypedPreview((prev) => prev.slice(0, -1));
            } else if (k === 'enter') {
              setTypedPreview((prev) => prev + '\n');
            }
            setReceivedInputs((prev) => [`Tugma: ${k}`, ...prev].slice(0, 12));
          } else if (msg.action === 'dial' && typeof msg.phoneNumber === 'string') {
            setPendingDialNumber(msg.phoneNumber);
            setReceivedInputs((prev) =>
              [`Qo‘ng‘iroq so‘rovi: ${msg.phoneNumber}`, ...prev].slice(0, 12)
            );
            if ('vibrate' in navigator) {
              navigator.vibrate?.([100, 60, 100]);
            }
          } else {
            setReceivedInputs((prev) => [`Navigatsiya: ${String(msg.key || '')}`, ...prev].slice(0, 12));
          }
        } else if (msg.type === 'webrtc:answer' && pcRef.current && msg.sdp) {
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription(msg.sdp as RTCSessionDescriptionInit)
          );
        } else if (msg.type === 'webrtc:ice' && pcRef.current && msg.candidate) {
          await pcRef.current.addIceCandidate(
            new RTCIceCandidate(msg.candidate as RTCIceCandidateInit)
          );
        } else if (msg.type === 'file:available' && msg.transfer) {
          setFiles((prev) => [msg.transfer as FileTransferRecord, ...prev]);
        } else if (msg.type === 'session:revoked') {
          stopScreenShare(false);
          saveCompanionSession(null);
          setPairedDevice(null);
          setDeviceToken(null);
          setWsConnected(false);
          setError('Aloqa kompyuter boshqaruv panelidan uzildi.');
        }
      };

      ws.onclose = (ev) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsConnected(false);
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (ev.code === 4001) {
          saveCompanionSession(null);
          setPairedDevice(null);
          setDeviceToken(null);
          return;
        }
        if (!cancelled) {
          reconnectTimer = window.setTimeout(connectWs, 2000);
        }
      };
    };

    connectWs();

    const handleVisibilityOrOnline = () => {
      if (cancelled) return;
      if (document.visibilityState === 'visible' || navigator.onLine) {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          connectWs();
        } else {
          wsRef.current.send(
            JSON.stringify({
              type: 'device:telemetry',
              deviceId: pairedDevice.id,
              batteryLevel: batteryRef.current.level,
              isCharging: batteryRef.current.charging,
              connectionType: 'Android Veb-hamroh',
              connectionQuality: 'Barqaror',
            })
          );
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);
    window.addEventListener('pageshow', handleVisibilityOrOnline);

    void api
      .getFiles(deviceToken, pairedDevice.id)
      .then((res) => setFiles(res.files))
      .catch((err) => {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('401') ||
          msg.includes('403') ||
          msg.includes('404') ||
          msg.toLowerCase().includes('revoked') ||
          msg.toLowerCase().includes('not found')
        ) {
          saveCompanionSession(null);
          setPairedDevice(null);
          setDeviceToken(null);
        }
      });

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
      window.removeEventListener('pageshow', handleVisibilityOrOnline);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [deviceToken, pairedDevice?.id]);

  useEffect(() => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN && pairedDevice) {
      wsRef.current.send(
        JSON.stringify({
          type: 'device:telemetry',
          deviceId: pairedDevice.id,
          batteryLevel,
          isCharging,
          connectionType: 'Android Veb-hamroh',
          connectionQuality: 'Barqaror',
        })
      );
    }
  }, [batteryLevel, isCharging, pairedDevice]);

  const stopScreenShare = (notifyDesktop = true) => {
    if (frameTimerRef.current) {
      window.clearInterval(frameTimerRef.current);
      frameTimerRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (wakeLockRef.current) {
      void wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    setSharingStream(false);
    if (notifyDesktop && pairedDevice && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'screen:stopped', deviceId: pairedDevice.id }));
    }
  };

  const rejectMirrorRequest = () => {
    setPendingMirrorRequest(null);
    if (pairedDevice && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'screen:rejected',
          deviceId: pairedDevice.id,
          reason: 'Telefonda ekran uzatish so‘rovi rad etildi.',
        })
      );
    }
  };

  const startRealScreenShare = async (source: 'screen' | 'camera') => {
    if (!pairedDevice || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    setError(null);
    setPendingMirrorRequest(null);

    if (source === 'screen' && !supportsDisplayCapture) {
      setError(
        'Android Chrome brauzeri xavfsizlik sababli tizim ekranini yozib olishga (getDisplayMedia) ruxsat bermaydi. Quyidagi «Kamera orqali uzatish» tugmasidan foydalaning yoki to‘liq ekran + teginish boshqaruvi uchun LinkPhoneAndroid ilovasini / Ubuntu ADB ni ulang.'
      );
      return;
    }

    try {
      const stream =
        source === 'screen'
          ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
          : await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });

      localStreamRef.current = stream;
      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
        void previewVideoRef.current.play().catch(() => {});
      }
      setSharingStream(true);
      const navWake = navigator as Navigator & {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (navWake.wakeLock) {
        void navWake.wakeLock
          .request('screen')
          .then((wl) => {
            wakeLockRef.current = wl;
          })
          .catch(() => {});
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      pcRef.current = pc;

      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
        track.onended = () => stopScreenShare(true);
      });

      pc.onicecandidate = (ev) => {
        if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'webrtc:ice',
              deviceId: pairedDevice.id,
              candidate: ev.candidate,
            })
          );
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      wsRef.current.send(
        JSON.stringify({
          type: 'webrtc:offer',
          deviceId: pairedDevice.id,
          sdp: offer,
        })
      );

      const hiddenVideo = document.createElement('video');
      hiddenVideo.srcObject = stream;
      hiddenVideo.muted = true;
      await hiddenVideo.play();
      const canvas = document.createElement('canvas');
      canvas.width = 480;
      canvas.height = 854;
      const ctx = canvas.getContext('2d');
      frameTimerRef.current = window.setInterval(() => {
        if (!ctx || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        if (hiddenVideo.videoWidth === 0) return;
        const aspect = hiddenVideo.videoWidth / hiddenVideo.videoHeight;
        canvas.width = 480;
        canvas.height = Math.round(480 / Math.max(0.4, aspect));
        ctx.drawImage(hiddenVideo, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
        wsRef.current.send(
          JSON.stringify({
            type: 'screen:frame',
            deviceId: pairedDevice.id,
            frame: dataUrl,
            resolution: `${canvas.height}p`,
            fps: 10,
            mode: source === 'screen' ? 'Ekran + WebRTC' : 'Kamera + WebRTC',
          })
        );
      }, 150);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('getDisplayMedia') || rawMsg.includes('not a function')) {
        setError(
          'Android Chrome brauzeri telefon ekranini yozib olishni qo‘llab-quvvatlamaydi. Quyidagi «Kamerani ulashish» tugmasini bosing yoki to‘liq ekran uchun Ubuntu ADB / Android ilovasidan foydalaning.'
        );
      } else if (rawMsg.toLowerCase().includes('permission') || rawMsg.toLowerCase().includes('denied') || rawMsg.toLowerCase().includes('notallowed')) {
        setError(
          'Brauzerda kamera yoki ekran ruxsati rad etildi. Chrome sozlamalaridan ushbu saytga ruxsat bering.'
        );
      } else {
        setError(
          rawMsg ||
            'Oqimni boshlab bo‘lmadi. To‘liq MediaProjection uchun LinkPhoneAndroid ilovasidan foydalaning.'
        );
      }
    }
  };

  const handleConfirmPairing = async () => {
    setError(null);
    setPairingBusy(true);
    try {
      const res = await api.confirmPairing({
        code: code.trim(),
        confirmed,
        deviceName,
        model,
        androidVersion,
        connectionType: 'Android Veb-hamroh',
        batteryLevel,
        isCharging,
        remoteControlAuthorized: remoteAuthorized,
        screenMirrorAuthorized: mirrorAuthorized,
        notificationsAuthorized: notifyAuthorized,
      });
      setPairedDevice(res.device);
      setDeviceToken(res.deviceToken);
      saveCompanionSession({ pairedDevice: res.device, deviceToken: res.deviceToken });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ulanish tasdiqlanmadi');
    } finally {
      setPairingBusy(false);
    }
  };

  const handleSendNotification = async () => {
    if (!deviceToken) return;
    setError(null);
    try {
      await api.pushNotification(deviceToken, {
        kind: notifKind,
        appName: notifKind === 'call' ? 'Telefon' : notifKind === 'sms' ? 'SMS Xabarlar' : 'Android Tizimi',
        title: notifTitle,
        body: notifBody,
        callerNumber: notifKind === 'call' ? callerNumber : undefined,
        callState: notifKind === 'call' ? 'jiringlamoqda' : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Xabarnomani yuborib bo‘lmadi');
    }
  };

  const handleUploadFromPhone = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !deviceToken || !pairedDevice) return;
    setUploadStatus(`Yuborilmoqda: ${file.name}...`);
    const { promise } = api.uploadFileWithProgress({
      token: deviceToken,
      deviceId: pairedDevice.id,
      file,
      direction: 'phone_to_pc',
      onProgress: (u) => {
        if (typeof u.progress === 'number') {
          setUploadStatus(`Yuborilmoqda: ${file.name} (${u.progress}%)`);
        }
      },
    });
    try {
      await promise;
      setUploadStatus(`Kompyuterga yuborildi: ${file.name}`);
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'Yuklashda xatolik');
    }
    e.target.value = '';
  };

  const handleDisconnect = async () => {
    if (!deviceToken || !pairedDevice) return;
    stopScreenShare(false);
    await api.disconnectDevice(deviceToken, pairedDevice.id).catch(() => {});
    saveCompanionSession(null);
    setPairedDevice(null);
    setDeviceToken(null);
    setWsConnected(false);
  };

  if (!pairedDevice || !deviceToken) {
    return (
      <div className="mx-auto max-w-xl px-6 py-12">
        <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">Android ulanish hamrohi</h1>
              <p className="text-xs text-slate-400">
                6 xonali kod orqali qurilmangizni kompyuter ishchi maydoniga ulang
              </p>
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="pair-code" className="block text-xs font-medium text-slate-300 mb-1.5">
                6 xonali ulanish kodi
              </label>
              <input
                id="pair-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="123456"
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-4 py-3 font-mono text-2xl font-bold tracking-[0.25em] text-white text-center focus:border-blue-500 focus:outline-none tabular-nums"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="dev-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Qurilma nomi
                </label>
                <input
                  id="dev-name"
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="dev-model" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Modeli
                </label>
                <input
                  id="dev-model"
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2.5 rounded-xl border border-slate-800 bg-[#060913] p-4 text-xs">
              <p className="font-medium text-slate-200">Kompyuterga beriladigan ruxsatlar</p>
              <label className="flex items-center justify-between gap-3 text-slate-300">
                <span>Ekran aks ettirish (MediaProjection / Displey)</span>
                <input
                  type="checkbox"
                  checked={mirrorAuthorized}
                  onChange={(e) => setMirrorAuthorized(e.target.checked)}
                  className="accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-slate-300">
                <span>Masofaviy boshqaruv (Bosish, Matn, Navigatsiya)</span>
                <input
                  type="checkbox"
                  checked={remoteAuthorized}
                  onChange={(e) => setRemoteAuthorized(e.target.checked)}
                  className="accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between gap-3 text-slate-300">
                <span>Qo‘ng‘iroq, SMS va ilova bildirishnomalari</span>
                <input
                  type="checkbox"
                  checked={notifyAuthorized}
                  onChange={(e) => setNotifyAuthorized(e.target.checked)}
                  className="accent-blue-500"
                />
              </label>
              <label className="flex items-center justify-between gap-3 border-t border-slate-800 pt-2.5 text-white font-medium">
                <span>Ushbu qurilmani kompyuterimga ulashni tasdiqlayman</span>
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(e) => setConfirmed(e.target.checked)}
                  className="accent-blue-500"
                />
              </label>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={pairingBusy || code.length !== 6}
              onClick={handleConfirmPairing}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-45 transition-colors"
            >
              <ShieldCheck className="h-4 w-4" />
              {pairingBusy ? 'Ulanmoqda...' : 'Tasdiqlash va ulash'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-6 py-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5">
        <div>
          <h1 className="font-display text-lg font-bold text-white">{pairedDevice.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{pairedDevice.android_version}</span>
            <span aria-hidden="true">·</span>
            <span>{wsConnected ? 'WebSocket ulangan' : 'Ulanmoqda...'}</span>
            {batteryLevel !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <BatteryCharging className="h-3.5 w-3.5 text-emerald-400" />
                  {batteryLevel}%
                </span>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={handleDisconnect}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          Aloqani uzish
        </button>
      </div>

      {/* Kompyuterdan kelgan ekran uzatish so‘rovi */}
      {pendingMirrorRequest && (
        <div className="rounded-2xl border border-blue-500/60 bg-blue-950/60 p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-white">
                Kompyuter ekran uzatishni so‘ramoqda
              </h2>
              <p className="mt-1 text-xs text-blue-200">
                So‘ralgan sifat: {pendingMirrorRequest.resolution} · {pendingMirrorRequest.fps} fps.
                {supportsDisplayCapture
                  ? ' Ruxsat bersangiz ekraningiz jonli tarzda kompyuterga uzatiladi.'
                  : ' Mobil brauzer ekran yozib olishni cheklasa, kamera oqimini ulashishingiz yoki native Android ilovasidan foydalanishingiz mumkin.'}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {supportsDisplayCapture && (
              <button
                type="button"
                onClick={() => startRealScreenShare('screen')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500"
              >
                <Check className="h-4 w-4" />
                Ekran uzatishga ruxsat berish
              </button>
            )}
            <button
              type="button"
              onClick={() => startRealScreenShare('camera')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <Check className="h-4 w-4" />
              Kamera orqali uzatish
            </button>
            <button
              type="button"
              onClick={rejectMirrorRequest}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-4 py-2 text-xs font-semibold text-slate-200"
            >
              <X className="h-4 w-4" />
              Rad etish
            </button>
          </div>
        </div>
      )}

      {/* Kompyuterdan kelgan qo‘ng‘iroq qilish so‘rovi */}
      {pendingDialNumber && (
        <div className="rounded-2xl border border-emerald-500/60 bg-emerald-950/40 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <PhoneCall className="h-5 w-5 text-emerald-400 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">Kompyuterdan qo‘ng‘iroq so‘rovi</p>
              <p className="font-mono text-xs text-emerald-200">{pendingDialNumber}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <a
              href={`tel:${pendingDialNumber}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              Telefonda terish
            </a>
            <button
              type="button"
              onClick={() => setPendingDialNumber(null)}
              className="rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300"
            >
              Yopish
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">Jonli ekran va kamera ulashish</h2>
            <MonitorUp className="h-4 w-4 text-blue-400" />
          </div>
          <p className="text-xs text-slate-400">
            WebRTC va WebSocket orqali kompyuter paneliga haqiqiy ekran yoki kamera tasvirini yuboring.
          </p>
          {!supportsDisplayCapture && (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-100">
              Mobil brauzer (Android Chrome) telefonning umumiy ekranini yozib olishni (`getDisplayMedia`)
              cheklaydi. Jonli tasvir yuborish uchun <strong>Kamerani ulashish</strong>dan foydalaning; to‘liq
              Android ekranini ko‘rish va boshqarish uchun esa kompyuterga <strong>USB/Wi-Fi (ADB/scrcpy)</strong>{' '}
              yoki <strong>Android APK</strong> ni ulang.
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {!sharingStream ? (
              <>
                {supportsDisplayCapture && (
                  <button
                    type="button"
                    onClick={() => startRealScreenShare('screen')}
                    className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors"
                  >
                    Ekranni ulashish
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => startRealScreenShare('camera')}
                  className={
                    supportsDisplayCapture
                      ? 'rounded-lg border border-slate-700 bg-[#060913] px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 transition-colors'
                      : 'rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors'
                  }
                >
                  Kamerani ulashish
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => stopScreenShare(true)}
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200"
              >
                Ulashishni to‘xtatish
              </button>
            )}
          </div>
          <video
            ref={previewVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-40 rounded-xl border border-slate-800 bg-[#060913] object-contain"
          />
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">
            Kompyuterdan kelgan buyruqlar
          </h2>
          <p className="text-xs text-slate-400">
            Ish stolidan yuborilgan bosish, surish va klaviatura buyruqlari jonli tarzda ko‘rinadi.
          </p>

          <div className="relative h-24 rounded-xl border border-slate-800 bg-[#060913] p-3 overflow-hidden">
            <p className="text-[11px] text-slate-500">Kiritilgan matn oynasi:</p>
            <p className="mt-1 font-mono text-xs text-white whitespace-pre-wrap break-all">
              {typedPreview || 'Kompyuterdan yozilgan matn shu yerda chiqadi...'}
            </p>
            {tapDot && (
              <span
                style={{ left: `${tapDot.x}%`, top: `${tapDot.y}%` }}
                className="pointer-events-none absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-blue-400 bg-blue-400/30"
              />
            )}
          </div>

          <div className="h-28 overflow-y-auto rounded-xl border border-slate-800 bg-[#060913] p-3 space-y-1 font-mono text-xs">
            {receivedInputs.length === 0 ? (
              <p className="text-slate-500">Hali masofaviy buyruq olinmadi.</p>
            ) : (
              receivedInputs.map((item, i) => (
                <div key={`${item}-${i}`} className="text-blue-300">
                  {item}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">Bildirishnoma / Qo‘ng‘iroq yuborish</h2>
            <Bell className="h-4 w-4 text-indigo-400" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['call', 'Qo‘ng‘iroq'],
                ['sms', 'SMS'],
                ['app', 'Ilova'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setNotifKind(k)}
                className={`rounded-lg py-1.5 text-xs font-medium ${
                  notifKind === k
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-800 bg-[#060913] text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={notifTitle}
            onChange={(e) => setNotifTitle(e.target.value)}
            placeholder="Sarlavha"
            className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={notifBody}
            onChange={(e) => setNotifBody(e.target.value)}
            placeholder="Xabar matni yoki ism"
            className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white"
          />
          {notifKind === 'call' && (
            <input
              type="text"
              value={callerNumber}
              onChange={(e) => setCallerNumber(e.target.value)}
              placeholder="Qo‘ng‘iroq qiluvchi raqami"
              className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white font-mono"
            />
          )}
          <button
            type="button"
            onClick={handleSendNotification}
            className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors"
          >
            Kompyuterga xabar yuborish
          </button>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">Telefon ↔ Kompyuter fayllari</h2>
            <FolderUp className="h-4 w-4 text-blue-400" />
          </div>
          <label className="block cursor-pointer rounded-lg border border-dashed border-slate-700 bg-[#060913] px-4 py-3 text-center text-xs text-slate-300 hover:border-blue-500">
            Kompyuterga yuborish uchun fayl tanlang
            <input type="file" onChange={handleUploadFromPhone} className="hidden" />
          </label>
          {uploadStatus && <p className="text-xs text-blue-300">{uploadStatus}</p>}
          <div className="max-h-36 overflow-y-auto space-y-2">
            {files.map((f) => (
              <div
                key={f.id}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs"
              >
                <span className="truncate text-slate-200">{f.original_name}</span>
                <button
                  type="button"
                  onClick={() => api.downloadFileBlob(deviceToken, f)}
                  className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Saqlash
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
