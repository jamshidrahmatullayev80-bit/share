import { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { X, ArrowRight, ShieldCheck, Smartphone, Laptop, FolderSync, Bell } from 'lucide-react';
import { LottieConnection } from './LottieConnection';

interface DemoWalkthroughModalProps {
  open: boolean;
  onClose: () => void;
  onGetStarted: () => void;
}

const DEMO_STAGES = [
  {
    step: '01',
    shortLabel: 'Ulanish',
    title: 'Kriptografik 6 xonali kod va QR orqali ulash',
    description:
      'Kompyuteringiz 120 soniya amal qiladigan bir martalik 6 xonali kod va QR tasvirini yaratadi. Android qurilmada foydalanuvchi ruxsati tasdiqlanmaguncha sessiya ochilmaydi.',
    protocol: 'POST /api/pairing/create · 120s TTL · HMAC-SHA256 Token',
    icon: ShieldCheck,
  },
  {
    step: '02',
    shortLabel: 'Ekran',
    title: 'Real vaqtda ekran aks ettirish oqimi',
    description:
      'Android MediaProjection yoki Ubuntu scrcpy orqali ekran WebRTC va himoyalangan WebSocket kanali bo‘ylab uzatiladi. O‘lcham (480p–1080p) va kadr tezligi (15–60 fps) sozlanadi.',
    protocol: 'WebRTC RTCPeerConnection + WS Frame Relay',
    icon: Smartphone,
  },
  {
    step: '03',
    shortLabel: 'Boshqaruv',
    title: 'Ruxsat etilgan sichqoncha, teginish va klaviatura',
    description:
      'Ubuntu noutbukidan telefon ekraniga bosing, matn kiriting yoki Orqaga / Bosh sahifa / Oxirgi ilovalar tugmalarini boshqaring. Har bir amal qurilma ruxsati bilan tekshiriladi.',
    protocol: 'WS control:input · ADB / Accessibility Bridge',
    icon: Laptop,
  },
  {
    step: '04',
    shortLabel: 'Fayllar',
    title: 'Qo‘ng‘iroqlar, bildirishnomalar va fayl almashish',
    description:
      'NotificationListenerService orqali kiruvchi qo‘ng‘iroq va SMS xabarnomalarini ko‘ring hamda SHA-256 tekshiruvi bilan ikki tomonlama fayl yuboring va yuklab oling.',
    protocol: 'NotificationListenerService · Chunked HTTP + SHA-256',
    icon: FolderSync,
  },
];

export function DemoWalkthroughModal({ open, onClose, onGetStarted }: DemoWalkthroughModalProps) {
  const [activeStage, setActiveStage] = useState(0);
  const stageCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      setActiveStage((prev) => (prev + 1) % DEMO_STAGES.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !stageCardRef.current) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    gsap.fromTo(
      stageCardRef.current,
      { opacity: 0.4, y: 10 },
      { opacity: 1, y: 0, duration: 0.35, ease: 'power2.out' }
    );
  }, [activeStage, open]);

  if (!open) return null;

  const current = DEMO_STAGES[activeStage];
  const Icon = current.icon;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="demo-modal-title"
    >
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-[#0B1120] p-6 sm:p-8 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-4">
            <LottieConnection size={52} active={open} />
            <div>
              <h2 id="demo-modal-title" className="font-display text-xl font-semibold text-white">
                LinkPhone PRO qanday ishlaydi
              </h2>
              <p className="text-sm text-slate-400">
                Real protokollar bo‘yicha jonli arxitektura sharhi
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:text-white hover:border-slate-700 transition-colors"
            aria-label="Demoni yopish"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 grid grid-cols-4 gap-2">
          {DEMO_STAGES.map((stage, idx) => (
            <button
              key={stage.step}
              type="button"
              onClick={() => setActiveStage(idx)}
              className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                activeStage === idx
                  ? 'border-blue-500/60 bg-blue-500/10 text-white'
                  : 'border-slate-800 bg-[#070B14] text-slate-400 hover:text-slate-200'
              }`}
            >
              <span className="font-mono text-xs tabular-nums text-blue-400">{stage.step}</span>
              <p className="mt-1 truncate text-xs font-medium">{stage.shortLabel}</p>
            </button>
          ))}
        </div>

        <div
          ref={stageCardRef}
          className="mt-6 rounded-xl border border-slate-800 bg-[#070B14] p-6"
        >
          <div className="flex items-start gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400">
              <Icon className="h-5 w-5" />
            </div>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-mono tabular-nums text-blue-400">Bosqich {current.step}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{current.protocol}</span>
              </div>
              <h3 className="font-display text-lg font-semibold text-white">{current.title}</h3>
              <p className="text-sm leading-relaxed text-slate-300">{current.description}</p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-800/80 pt-5 text-xs text-slate-400">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-indigo-400 shrink-0" />
              <span>
                Qo‘ng‘iroq xabarnomalari qo‘ng‘iroq qiluvchi ma’lumotini ko‘rsatadi; ovozli aloqa telefonda qoladi.
              </span>
            </div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                Ushbu jarayonni hoziroq ishchi maydonda yoki Android ilova bo‘limida sinab ko‘rishingiz mumkin.
              </span>
            </div>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-800 px-4 py-2 text-sm font-medium text-slate-300 hover:text-white transition-colors"
          >
            Yopish
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onGetStarted();
            }}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 transition-colors"
          >
            Ishchi maydonni ochish
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
