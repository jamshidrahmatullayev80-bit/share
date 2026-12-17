import { useEffect, useState, type FormEvent } from 'react';
import { Lock, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { api } from '../services/api';
import type { UserProfile } from '../types/linkphone';

interface AuthGateProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
  onOpenCompanion: () => void;
}

export function AuthGate({ onAuthenticated, onOpenCompanion }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .getBootstrapStatus()
      .then(({ hasUsers }) => {
        setMode(hasUsers ? 'login' : 'register');
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'register') {
        const res = await api.register({ email, name, password });
        onAuthenticated(res.token, res.user);
      } else {
        const res = await api.login({ email, password });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Autentifikatsiyada xatolik yuz berdi');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-72px)] max-w-6xl items-center justify-center px-6 py-12">
      <div className="grid w-full max-w-4xl grid-cols-1 md:grid-cols-12 overflow-hidden rounded-2xl border border-slate-800 bg-[#0B1120]/95">
        <div className="md:col-span-5 flex flex-col justify-between border-b md:border-b-0 md:border-r border-slate-800 bg-[#070B14]/95 p-8">
          <div className="space-y-4">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-500/30 bg-blue-500/10 text-blue-400">
              <Lock className="h-5 w-5" />
            </div>
            <h1 className="font-display text-2xl font-bold text-white">
              {mode === 'register' ? 'Kompyuter hisobini yaratish' : 'LinkPhone PRO tizimiga kirish'}
            </h1>
            <p className="text-sm leading-relaxed text-slate-400">
              Shaxsiy hisobingiz ulangan Android qurilmalarini, ulanish kodlarini, fayl
              o‘tkazmalarini va qo‘ng‘iroq bildirishnomalarini HMAC-SHA256 tokenlari bilan himoyalaydi.
            </p>
          </div>

          <div className="mt-8 space-y-3 border-t border-slate-800/80 pt-5 text-xs text-slate-400">
            <p>Android telefondan ulanmoqchimisiz?</p>
            <button
              type="button"
              onClick={onOpenCompanion}
              className="font-medium text-blue-400 hover:text-blue-300 transition-colors"
            >
              Android ulanish hamrohini ochish →
            </button>
          </div>
        </div>

        <div className="md:col-span-7 p-8">
          <div className="flex items-center gap-1 rounded-lg bg-[#060913] p-1 border border-slate-800 w-fit mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'login' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Kirish
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                mode === 'register' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              Ro‘yxatdan o‘tish
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Foydalanuvchi nomi
                </label>
                <input
                  id="auth-name"
                  type="text"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Foydalanuvchi"
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                Elektron pochta
              </label>
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="foydalanuvchi@misol.uz"
                className="w-full rounded-lg border border-slate-700 bg-[#060913] px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                Parol (kamida 8 ta belgi)
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Kamida 8 ta belgi"
                  className="w-full rounded-lg border border-slate-700 bg-[#060913] pl-3.5 pr-11 py-2.5 text-sm text-white placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:text-white transition-colors"
                  aria-label={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                  title={showPassword ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 disabled:opacity-60 transition-colors"
            >
              {loading
                ? 'Tekshirilmoqda...'
                : mode === 'register'
                ? 'Hisob yaratish va davom etish'
                : 'Ishchi maydonga kirish'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
