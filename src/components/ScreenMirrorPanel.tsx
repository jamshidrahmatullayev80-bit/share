import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import {
  Maximize2,
  Minimize2,
  Play,
  Square,
  ArrowLeft,
  Home,
  Layers,
  Send,
  MonitorSmartphone,
  Keyboard,
} from 'lucide-react';
import type { PairedDevice } from '../types/linkphone';

interface ScreenMirrorPanelProps {
  device: PairedDevice;
  wsConnected: boolean;
  sendWsMessage: (payload: Record<string, unknown>) => void;
  remoteStream: MediaStream | null;
  lastFrameUrl: string | null;
  streamActive: boolean;
  streamNotice: string | null;
  streamStats: { fps: number; resolution: string; mode: string };
}

export function ScreenMirrorPanel({
  device,
  wsConnected,
  sendWsMessage,
  remoteStream,
  lastFrameUrl,
  streamActive,
  streamNotice,
  streamStats,
}: ScreenMirrorPanelProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const [resolution, setResolution] = useState<'480p' | '720p' | '1080p'>('720p');
  const [fps, setFps] = useState<15 | 30 | 60>(30);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [textInput, setTextInput] = useState('');
  const [requestPending, setRequestPending] = useState(false);
  const [keyboardFocused, setKeyboardFocused] = useState(false);
  const [lastTapMarker, setLastTapMarker] = useState<{ x: number; y: number; ts: number } | null>(
    null
  );

  useEffect(() => {
    if (videoRef.current && remoteStream) {
      videoRef.current.srcObject = remoteStream;
      void videoRef.current.play().catch(() => {});
    }
  }, [remoteStream]);

  useEffect(() => {
    if (streamActive) {
      setRequestPending(false);
    }
  }, [streamActive]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen().catch(() => {});
    } else {
      await document.exitFullscreen().catch(() => {});
    }
  };

  const applyStreamConfig = (nextRes: '480p' | '720p' | '1080p', nextFps: 15 | 30 | 60) => {
    setResolution(nextRes);
    setFps(nextFps);
    sendWsMessage({
      type: 'screen:config',
      deviceId: device.id,
      resolution: nextRes,
      fps: nextFps,
    });
  };

  const handleStartMirror = () => {
    setRequestPending(true);
    sendWsMessage({
      type: 'screen:request_start',
      deviceId: device.id,
      resolution,
      fps,
    });
  };

  const handleStopMirror = () => {
    setRequestPending(false);
    sendWsMessage({
      type: 'screen:request_stop',
      deviceId: device.id,
    });
  };

  const getNormCoords = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.focus();
    if (!device.remote_control_authorized || device.status !== 'connected') return;
    dragStartRef.current = getNormCoords(e);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!device.remote_control_authorized || device.status !== 'connected' || !dragStartRef.current) {
      dragStartRef.current = null;
      return;
    }
    const start = dragStartRef.current;
    const end = getNormCoords(e);
    dragStartRef.current = null;

    const dist = Math.hypot(end.x - start.x, end.y - start.y);
    setLastTapMarker({ x: end.x * 100, y: end.y * 100, ts: Date.now() });

    if (dist > 0.04) {
      sendWsMessage({
        type: 'control:input',
        deviceId: device.id,
        action: 'swipe',
        x1: Number(start.x.toFixed(4)),
        y1: Number(start.y.toFixed(4)),
        x2: Number(end.x.toFixed(4)),
        y2: Number(end.y.toFixed(4)),
      });
    } else {
      sendWsMessage({
        type: 'control:input',
        deviceId: device.id,
        action: 'tap',
        x: Number(end.x.toFixed(4)),
        y: Number(end.y.toFixed(4)),
      });
    }
  };

  const handleViewportKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!device.remote_control_authorized || device.status !== 'connected') return;
    if (e.key === 'Escape') {
      e.preventDefault();
      handleNav('back');
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      sendWsMessage({ type: 'control:input', deviceId: device.id, action: 'key', key: 'enter' });
      return;
    }
    if (e.key === 'Backspace') {
      e.preventDefault();
      sendWsMessage({ type: 'control:input', deviceId: device.id, action: 'key', key: 'backspace' });
      return;
    }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      sendWsMessage({ type: 'control:input', deviceId: device.id, action: 'text', text: e.key });
    }
  };

  const handleSendText = () => {
    if (!textInput.trim() || !device.remote_control_authorized) return;
    sendWsMessage({
      type: 'control:input',
      deviceId: device.id,
      action: 'text',
      text: textInput,
    });
    setTextInput('');
  };

  const handleNav = (key: 'back' | 'home' | 'recents') => {
    if (!device.remote_control_authorized) return;
    sendWsMessage({
      type: 'control:input',
      deviceId: device.id,
      action: 'nav',
      key,
    });
  };

  const hasLiveVisual = Boolean(remoteStream || lastFrameUrl);

  return (
    <div
      ref={containerRef}
      className="rounded-2xl border border-slate-800 bg-[#0B1120]/95 p-5 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-display text-sm font-semibold text-white">Jonli ekran oynasi</span>
          <span className="text-slate-600" aria-hidden="true">·</span>
          <span className="font-mono text-slate-400 tabular-nums">
            {streamActive
              ? `${streamStats.mode} · ${streamStats.resolution} · ${streamStats.fps} fps`
              : requestPending
              ? 'Telefonda ruxsat kutilmoqda'
              : 'Oqim kutmoqda'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Ekran sifati"
            value={resolution}
            onChange={(e) => applyStreamConfig(e.target.value as '480p' | '720p' | '1080p', fps)}
            className="rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none"
          >
            <option value="480p">480p</option>
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
          </select>

          <select
            aria-label="Kadr tezligi"
            value={fps}
            onChange={(e) => applyStreamConfig(resolution, Number(e.target.value) as 15 | 30 | 60)}
            className="rounded-lg border border-slate-700 bg-[#060913] px-2.5 py-1.5 text-xs text-slate-200 focus:border-blue-500 focus:outline-none tabular-nums"
          >
            <option value={15}>15 fps</option>
            <option value={30}>30 fps</option>
            <option value={60}>60 fps</option>
          </select>

          {!streamActive ? (
            <button
              type="button"
              disabled={!wsConnected || device.status !== 'connected'}
              onClick={handleStartMirror}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5" />
              {requestPending ? 'Qayta so‘rash' : 'Oqimni so‘rash'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopMirror}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 transition-colors whitespace-nowrap shrink-0"
            >
              <Square className="h-3.5 w-3.5" />
              To‘xtatish
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="rounded-lg border border-slate-700 bg-[#060913] p-1.5 text-slate-300 hover:text-white transition-colors"
            aria-label={isFullscreen ? 'To‘liq ekrandan chiqish' : 'To‘liq ekran rejimi'}
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {streamNotice && (
        <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 px-4 py-2.5 text-xs text-blue-200">
          {streamNotice}
        </div>
      )}

      <div className="flex flex-col lg:flex-row gap-5 items-stretch">
        <div
          tabIndex={0}
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onKeyDown={handleViewportKeyDown}
          onFocus={() => setKeyboardFocused(true)}
          onBlur={() => setKeyboardFocused(false)}
          className={`relative mx-auto flex aspect-[9/16] w-full max-w-[310px] items-center justify-center overflow-hidden rounded-[26px] border-2 bg-[#050811] select-none outline-none transition-colors ${
            keyboardFocused ? 'border-blue-500' : 'border-slate-700'
          } ${device.remote_control_authorized ? 'cursor-crosshair' : 'cursor-not-allowed'}`}
          title={
            device.remote_control_authorized
              ? 'Bosish, surish (swipe) yoki klaviaturada yozish uchun ekran ustiga bosing'
              : 'Android qurilmada masofaviy boshqaruv o‘chirilgan'
          }
        >
          {remoteStream ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="h-full w-full object-contain pointer-events-none"
            />
          ) : lastFrameUrl ? (
            <img
              src={lastFrameUrl}
              alt={`${device.name} jonli ekrani`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain pointer-events-none"
            />
          ) : (
            <div className="flex flex-col items-center justify-center px-6 text-center space-y-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-800 bg-[#0B1120] text-blue-400">
                <MonitorSmartphone className="h-6 w-6" />
              </div>
              <p className="font-display text-sm font-semibold text-slate-200">
                {requestPending ? 'Telefondan ruxsat kutilmoqda' : 'Jonli video kadr kutilmoqda'}
              </p>
              <p className="text-xs leading-relaxed text-slate-400">
                {requestPending
                  ? 'Telefon ekranida paydo bo‘lgan «Ekran uzatishga ruxsat berish» tugmasini bosing.'
                  : device.screen_mirror_authorized
                  ? 'Yuqoridagi «Oqimni so‘rash» tugmasini bosing — telefoningizda darhol ruxsat so‘rovi chiqadi.'
                  : 'Ushbu qurilmada ekran aks ettirish ruxsati o‘chirilgan.'}
              </p>
            </div>
          )}

          {lastTapMarker && Date.now() - lastTapMarker.ts < 1200 && (
            <span
              style={{ left: `${lastTapMarker.x}%`, top: `${lastTapMarker.y}%` }}
              className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-blue-400 bg-blue-400/20"
            />
          )}
        </div>

        <div className="flex-1 flex flex-col justify-between gap-4 rounded-xl border border-slate-800/80 bg-[#070B14]/95 p-5">
          <div className="space-y-4">
            <div>
              <h3 className="font-display text-sm font-semibold text-white">
                Ruxsat etilgan masofaviy boshqaruv
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                {device.remote_control_authorized
                  ? 'Ekran ustiga bosib teging, sichqoncha bilan suring (swipe) yoki fokus qilib to‘g‘ridan-to‘g‘ri klaviaturadan yozing.'
                  : 'Masofaviy boshqaruv qurilma egasi tomonidan o‘chirilgan.'}
              </p>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#060913] px-3 py-2 text-xs text-slate-300">
              <Keyboard className="h-4 w-4 text-blue-400 shrink-0" />
              <span>
                {keyboardFocused
                  ? 'Klaviatura boshqaruvi faol — tugmalar to‘g‘ridan-to‘g‘ri telefonga ketmoqda'
                  : 'Jonli klaviatura rejimi uchun chapdagi telefon ekranini bir marta bosing'}
              </span>
            </div>

            <div className="space-y-2">
              <label htmlFor="remote-text-input" className="block text-xs font-medium text-slate-300">
                Telefonga matn yuborish
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="remote-text-input"
                  type="text"
                  disabled={!device.remote_control_authorized || device.status !== 'connected'}
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleSendText();
                    }
                  }}
                  placeholder="Telefon kiritish maydoniga matn yozing..."
                  className="flex-1 rounded-lg border border-slate-700 bg-[#060913] px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none disabled:opacity-50"
                />
                <button
                  type="button"
                  disabled={!device.remote_control_authorized || !textInput.trim()}
                  onClick={handleSendText}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  Yuborish
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-300">Android tizim tugmalari</p>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!device.remote_control_authorized || device.status !== 'connected'}
                  onClick={() => handleNav('back')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2.5 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-45 transition-colors"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Orqaga
                </button>
                <button
                  type="button"
                  disabled={!device.remote_control_authorized || device.status !== 'connected'}
                  onClick={() => handleNav('home')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2.5 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-45 transition-colors"
                >
                  <Home className="h-3.5 w-3.5" />
                  Bosh sahifa
                </button>
                <button
                  type="button"
                  disabled={!device.remote_control_authorized || device.status !== 'connected'}
                  onClick={() => handleNav('recents')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#0B1120] px-3 py-2.5 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-45 transition-colors"
                >
                  <Layers className="h-3.5 w-3.5" />
                  Oxirgilari
                </button>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800/80 pt-3 text-xs text-slate-400">
            <span>
              {hasLiveVisual
                ? 'Faol jonli oqim ulandi — ekran ustidan boshqarishingiz mumkin.'
                : 'Soxta video ishlatilmaydi — jonli kadrlarni ko‘rish uchun Android telefon yoki Ubuntu scrcpy agentini ulang.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
