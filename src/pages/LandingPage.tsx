import { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Play,
  MonitorSmartphone,
  MousePointerClick,
  FolderUp,
  BellRing,
  Lock,
  Terminal,
  Smartphone,
} from 'lucide-react';
import { HeroScene3D } from '../components/HeroScene3D';
import { DemoWalkthroughModal } from '../components/DemoWalkthroughModal';

interface LandingPageProps {
  onGetStarted: () => void;
  onOpenCompanion: () => void;
}

export function LandingPage({ onGetStarted, onOpenCompanion }: LandingPageProps) {
  const [demoOpen, setDemoOpen] = useState(false);

  return (
    <div className="min-h-screen bg-transparent text-slate-100">
      {/* Asosiy qism */}
      <section className="mx-auto max-w-7xl px-6 pt-12 pb-20 lg:pt-16 lg:pb-24">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className="lg:col-span-5 flex flex-col justify-center space-y-6"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-blue-400">
              <span>Ubuntu Linux</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>Android 10+</span>
              <span aria-hidden="true" className="text-slate-600">·</span>
              <span>WebRTC va scrcpy ko‘prigi</span>
            </div>

            <h1
              className="font-display font-bold tracking-tight text-white leading-[1.08]"
              style={{ fontSize: 'clamp(2.25rem, 4vw, 3.6rem)', textWrap: 'balance' }}
            >
              Telefoningiz. Kompyuteringiz. Bitta Ulanish.
            </h1>

            <p className="max-w-xl text-base leading-relaxed text-slate-300">
              LinkPhone PRO Android smartfoningizni Ubuntu noutbukingiz va brauzeringizga himoyalangan
              WebSocket hamda WebRTC orqali ulaydi. 6 xonali kod yoki QR skanerlash orqali soniyalar
              ichida bog‘laning: ekraningizni jonli ko‘ring, sichqoncha va klaviaturada boshqaring,
              fayl almashing hamda qo‘ng‘iroq va SMS xabarlarini oling.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={onGetStarted}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
              >
                Boshlash
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => setDemoOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#0B1120] px-5 py-3 text-sm font-semibold text-slate-200 hover:border-slate-500 hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Play className="h-4 w-4 text-blue-400" />
                Demoni ko‘rish
              </button>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-slate-800/80 pt-6 text-xs">
              <div>
                <p className="font-mono text-lg font-semibold text-white tabular-nums">120s</p>
                <p className="mt-1 text-slate-400">Kod amal qilish muddati</p>
              </div>
              <div>
                <p className="font-mono text-lg font-semibold text-white tabular-nums">60 fps</p>
                <p className="mt-1 text-slate-400">Sozlanadigan oqim tezligi</p>
              </div>
              <div>
                <p className="font-mono text-lg font-semibold text-white tabular-nums">SHA-256</p>
                <p className="mt-1 text-slate-400">Fayl yaxlitligi nazorati</p>
              </div>
            </div>
          </motion.div>

          <div className="lg:col-span-7 rounded-2xl border border-slate-800/90 bg-[#0A0F1E] overflow-hidden min-h-[400px] lg:min-h-[520px]">
            <HeroScene3D />
          </div>
        </div>
      </section>

      {/* Asosiy imkoniyatlar */}
      <section id="features" className="mx-auto max-w-7xl px-6 py-20 border-t border-slate-800/70">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-medium text-blue-400">Platforma imkoniyatlari</p>
          <h2 className="font-display text-3xl font-bold tracking-tight text-white" style={{ textWrap: 'balance' }}>
            Telefondan Ubuntu kompyuteriga tezkor va barqaror integratsiya
          </h2>
          <p className="text-sm leading-relaxed text-slate-400">
            Har bir funksiya haqiqiy qurilma protokollari — WebRTC, MediaProjection, scrcpy, ADB va
            NotificationListenerService asosida ishlaydi.
          </p>
        </div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-2 rounded-2xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-blue-400 tabular-nums">01. Real vaqtda ekran aks ettirish</span>
                <MonitorSmartphone className="h-5 w-5 text-blue-400" />
              </div>
              <h3 className="font-display text-xl font-semibold text-white">
                Android ekranini brauzer yoki Ubuntu ish stolida past kechikish bilan ko‘rish
              </h3>
              <p className="text-sm leading-relaxed text-slate-300 max-w-2xl">
                MediaProjection API yoki USB/Wi-Fi scrcpy orqali jonli tasvirni uzating. Ekran
                sifatini (480p, 720p, 1080p) va kadr tezligini (60 fps gacha) sozlang, to‘liq ekran
                rejimini yoqing va uzilishlardan keyin avtomatik qayta ulaning.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
              <span>MediaProjection API</span>
              <span aria-hidden="true">·</span>
              <span>scrcpy oqim ko‘prigi</span>
              <span aria-hidden="true">·</span>
              <span>WebRTC RTCPeerConnection</span>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-indigo-400 tabular-nums">02. Masofaviy boshqaruv</span>
                <MousePointerClick className="h-5 w-5 text-indigo-400" />
              </div>
              <h3 className="font-display text-xl font-semibold text-white">
                Ruxsat etilgan sichqoncha va klaviatura
              </h3>
              <p className="text-sm leading-relaxed text-slate-300">
                Ekran ustiga bosing, noutbuk klaviaturasidan matn tering hamda Orqaga, Bosh sahifa
                va Oxirgi ilovalar tugmalaridan foydalaning. Qulflangan ekran va xavfsizlikni chetlab
                o‘tmaydi.
              </p>
            </div>
            <div className="mt-6 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
              Har bir qurilma uchun aniq ruxsat talab etiladi
            </div>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-blue-400 tabular-nums">03. Qo‘ng‘iroq va bildirishnomalar</span>
                <BellRing className="h-5 w-5 text-blue-400" />
              </div>
              <h3 className="font-display text-xl font-semibold text-white">
                Kiruvchi qo‘ng‘iroq va SMS ogohlantirishlari
              </h3>
              <p className="text-sm leading-relaxed text-slate-300">
                Qo‘ng‘iroq qiluvchi raqami, holati, SMS va ilova xabarnomalarini real vaqtda ko‘ring.
                Qo‘ng‘iroq xabarlari faqat ogohlantirish ko‘rsatadi, ovozli aloqa telefonda qoladi.
              </p>
            </div>
            <div className="mt-6 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
              NotificationListenerService · READ_PHONE_STATE
            </div>
          </div>

          <div className="md:col-span-2 rounded-2xl border border-slate-800 bg-[#0B1120] p-7 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-indigo-400 tabular-nums">04. Ikki tomonlama fayl almashinuvi</span>
                <FolderUp className="h-5 w-5 text-indigo-400" />
              </div>
              <h3 className="font-display text-xl font-semibold text-white">
                Kompyuterdan telefonga va telefondan kompyuterga xavfsiz fayl yuborish
              </h3>
              <p className="text-sm leading-relaxed text-slate-300 max-w-2xl">
                APK, hujjat, rasm va arxivlarni jonli foiz ko‘rsatkichi, bekor qilish tugmasi,
                yo‘l xavfsizligi (path confinement) va SHA-256 nazorati bilan ikki tomonga uzating.
                Barcha o‘tkazmalar tarixi SQLite bazasida saqlanadi.
              </p>
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-800/80 pt-4 text-xs text-slate-400">
              <span>50 MB gacha oqimli yuklash</span>
              <span aria-hidden="true">·</span>
              <span>WebSocket orqali tezkor xabarnoma</span>
              <span aria-hidden="true">·</span>
              <span>Yuklashni bekor qilish imkoniyati</span>
            </div>
          </div>
        </div>
      </section>

      {/* Ishlash tartibi */}
      <section id="how-it-works" className="mx-auto max-w-7xl px-6 py-20 border-t border-slate-800/70">
        <div className="max-w-2xl space-y-3">
          <p className="text-xs font-medium text-blue-400">Ulanish jarayoni</p>
          <h2 className="font-display text-3xl font-bold tracking-tight text-white" style={{ textWrap: 'balance' }}>
            15 soniyadan kam vaqt ichida xavfsiz ulanish yarating
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-6 space-y-3">
            <span className="font-mono text-xs text-blue-400 tabular-nums">01-qadam</span>
            <h3 className="font-display text-lg font-semibold text-white">
              6 xonali kod va QR yarating
            </h3>
            <p className="text-sm leading-relaxed text-slate-300">
              LinkPhone PRO tizimiga kiring va «Qurilma ulash» tugmasini bosing. Server 2 daqiqa
              amal qiladigan kriptografik 6 xonali kod yaratadi.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-6 space-y-3">
            <span className="font-mono text-xs text-blue-400 tabular-nums">02-qadam</span>
            <h3 className="font-display text-lg font-semibold text-white">
              Android qurilmada tasdiqlang
            </h3>
            <p className="text-sm leading-relaxed text-slate-300">
              LinkPhone Android ilovasini oching yoki QR kodni brauzer hamrohi orqali skanerlang.
              Kerakli ruxsatlarni belgilab, ulanishni tasdiqlang.
            </p>
          </div>

          <div className="rounded-2xl border border-slate-800 bg-[#0B1120] p-6 space-y-3">
            <span className="font-mono text-xs text-blue-400 tabular-nums">03-qadam</span>
            <h3 className="font-display text-lg font-semibold text-white">
              Boshqaring va istalgan vaqtda uzing
            </h3>
            <p className="text-sm leading-relaxed text-slate-300">
              Boshqaruv paneli WebSocket orqali avtomatik yangilanadi. Batareya darajasini kuzating,
              ekranni aks ettiring va tugatgach bir bosishda aloqani uzing.
            </p>
          </div>
        </div>

        <div className="mt-10 rounded-2xl border border-slate-800 bg-[#0A1020] p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="flex items-start gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-slate-900 text-blue-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                O‘rnatilgan Android Veb-hamroh orqali hoziroq sinab ko‘ring
              </h3>
              <p className="text-sm text-slate-400 mt-1">
                Haqiqiy 6 xonali ulanish, jonli ekran ulashish, batareya holati va fayl almashishni
                sinash uchun ushbu sahifani telefoningiz brauzerida yoki boshqa oynada oching.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenCompanion}
            className="rounded-lg border border-blue-500/40 bg-blue-500/10 px-4 py-2.5 text-xs font-semibold text-blue-300 hover:bg-blue-500/20 transition-colors whitespace-nowrap shrink-0"
          >
            Android Hamrohni ochish
          </button>
        </div>
      </section>

      {/* Xavfsizlik */}
      <section id="security" className="mx-auto max-w-7xl px-6 py-20 border-t border-slate-800/70">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 space-y-4">
            <p className="text-xs font-medium text-blue-400">Xavfsizlik arxitekturasi</p>
            <h2 className="font-display text-3xl font-bold tracking-tight text-white" style={{ textWrap: 'balance' }}>
              Qurilmalarning qat’iy izolyatsiyasi va ruxsatsiz kirishdan himoya
            </h2>
            <p className="text-sm leading-relaxed text-slate-300">
              LinkPhone PRO shaxsiy telefon ma’lumotlarini boshqa foydalanuvchilarga bermaydi va
              foydalanuvchi roziligisiz masofaviy boshqaruvni bajarmaydi.
            </p>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Lock className="h-4 w-4 text-blue-400" />
                <span>JWT va Scrypt himoyasi</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Parollar tuzlangan scrypt xeshi bilan saqlanadi. Kompyuter va qurilma sessiyalari
                har bir REST so‘rovi va WebSocket xabarida tekshiriladigan JWT token oladi.
              </p>
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#0B1120] p-5 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Terminal className="h-4 w-4 text-indigo-400" />
                <span>Ubuntu agenti va Audit jurnali</span>
              </div>
              <p className="text-xs leading-relaxed text-slate-400">
                Python FastAPI serveri, Ubuntu ADB/scrcpy agenti, Kotlin Android ilovasi, so‘rovlar
                cheklovi (rate limit) va barcha amallar bo‘yicha audit jurnali mavjud.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Pastki qism */}
      <footer className="border-t border-slate-800/80 bg-[#05070F]">
        <div className="mx-auto max-w-7xl px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="flex items-center gap-3">
            <span className="font-display font-semibold text-slate-200">LinkPhone PRO</span>
            <span aria-hidden="true">·</span>
            <span>Ubuntu Linux va Android integratsiya platformasi</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#features" className="hover:text-slate-200 transition-colors">Imkoniyatlar</a>
            <a href="#how-it-works" className="hover:text-slate-200 transition-colors">Ishlash tartibi</a>
            <a href="#security" className="hover:text-slate-200 transition-colors">Xavfsizlik</a>
            <button type="button" onClick={onGetStarted} className="hover:text-slate-200 transition-colors">
              Ishchi maydon
            </button>
          </div>
        </div>
      </footer>

      <DemoWalkthroughModal
        open={demoOpen}
        onClose={() => setDemoOpen(false)}
        onGetStarted={onGetStarted}
      />
    </div>
  );
}
