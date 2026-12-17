import { useEffect, useState } from 'react';
import { X, RefreshCw, Copy, Check, ExternalLink } from 'lucide-react';
import { api } from '../services/api';
import type { PairingSession } from '../types/linkphone';
import { LottieConnection } from './LottieConnection';

interface PairingModalProps {
  open: boolean;
  token: string;
  onClose: () => void;
  onOpenLocalCompanion: (code: string) => void;
}

export function PairingModal({
  open,
  token,
  onClose,
  onOpenLocalCompanion,
}: PairingModalProps) {
  const [session, setSession] = useState<PairingSession | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const generateCode = async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await api.createPairing(token);
      setSession(next);
      setSecondsLeft(Math.max(0, Math.floor((next.expiresAt - Date.now()) / 1000)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ulanish kodini yaratib bo‘lmadi');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    void generateCode();
  }, [open, token]);

  useEffect(() => {
    if (!open || !session) return;
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000));
      setSecondsLeft(remaining);
    }, 500);
    return () => window.clearInterval(timer);
  }, [open, session]);

  if (!open) return null;

  const expired = session !== null && secondsLeft <= 0;
  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secs = String(secondsLeft % 60).padStart(2, '0');

  const handleCopyCode = async () => {
    if (!session) return;
    await navigator.clipboard.writeText(session.code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pairing-dialog-title"
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-[#0B1120] p-6 sm:p-8 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <LottieConnection size={46} active={!expired} />
            <div>
              <h2 id="pairing-dialog-title" className="font-display text-lg font-semibold text-white">
                Android qurilmani ulash
              </h2>
              <p className="text-xs text-slate-400">
                LinkPhone Android ilovasida 6 xonali kodni kiriting yoki QR kodni skanerlang
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-800 p-2 text-slate-400 hover:text-white transition-colors"
            aria-label="Oynani yopish"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {loading && !session ? (
          <div className="py-12 text-center text-sm text-slate-400">
            Kriptografik 6 xonali ulanish kodi yaratilmoqda...
          </div>
        ) : session ? (
          <div className="mt-6 grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
            <div className="sm:col-span-5 flex flex-col items-center justify-center rounded-xl border border-slate-800 bg-white p-3">
              <img
                src={session.qrDataUrl}
                alt={`QR ulanish kodi ${session.code}`}
                referrerPolicy="no-referrer"
                className={`h-44 w-44 object-contain ${expired ? 'opacity-25 grayscale' : ''}`}
              />
            </div>

            <div className="sm:col-span-7 space-y-4">
              <div>
                <p className="text-xs font-medium text-slate-400">6 xonali ulanish kodi</p>
                <div className="mt-2 flex items-center gap-3">
                  <span
                    className={`font-mono text-3xl font-bold tracking-[0.22em] tabular-nums ${
                      expired ? 'text-slate-500 line-through' : 'text-white'
                    }`}
                  >
                    {session.code}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white hover:border-slate-500 transition-colors"
                    aria-label="Kodni nusxalash"
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060913] px-3.5 py-2.5 text-xs">
                <span className="text-slate-400">
                  {expired ? 'Kod muddati tugadi' : 'Telefondan tasdiq kutilmoqda'}
                </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    expired ? 'text-rose-400' : 'text-blue-400'
                  }`}
                >
                  {mins}:{secs}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={generateCode}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#060913] px-3.5 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 transition-colors"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                  Yangi kod yaratish
                </button>
                <button
                  type="button"
                  onClick={() => onOpenLocalCompanion(session.code)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600/15 border border-blue-500/40 px-3.5 py-2 text-xs font-medium text-blue-300 hover:bg-blue-600/25 transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Veb-hamrohda ulash
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {session && !expired && (
          <div className="mt-5 rounded-xl border border-slate-800 bg-[#060913] p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-200">
                Ubuntu noutbukdan to‘liq Android ekranini ulash (boshqa ilovalarga chiqsangiz ham ishlaydi)
              </p>
              <button
                type="button"
                onClick={async () => {
                  const origin = window.location.origin;
                  const cmd = `python3 -m ubuntu-agent.main --server ${origin} --code ${session.code}`;
                  await navigator.clipboard.writeText(cmd).catch(() => {});
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1800);
                }}
                className="shrink-0 rounded-md border border-slate-700 px-2.5 py-1 text-[11px] font-medium text-blue-300 hover:border-blue-500"
              >
                Buyruqni nusxalash
              </button>
            </div>
            <p className="font-mono text-[11px] text-slate-400 break-all">
              {`python3 -m ubuntu-agent.main --server ${window.location.origin} --code ${session.code}`}
            </p>
          </div>
        )}

        <p className="mt-5 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
          Ruxsatsiz qurilmalar ushbu bir martalik kod va Android ekranidagi tasdiqsiz ulana olmaydi.
        </p>
      </div>
    </div>
  );
}
