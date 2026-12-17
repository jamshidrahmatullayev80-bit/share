interface NavbarProps {
  activeView: 'landing' | 'dashboard' | 'companion';
  onNavigate: (view: 'landing' | 'dashboard' | 'companion') => void;
  onConnectClick: () => void;
  isAuthenticated: boolean;
  companionConnected?: boolean;
}

export function Navbar({
  activeView,
  onNavigate,
  onConnectClick,
  isAuthenticated,
  companionConnected = false,
}: NavbarProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/80 bg-[#060913]/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-8 px-6 py-4">
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-blue-400 transition-colors"
        >
          LinkPhone PRO
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-300">
          <a
            href="#features"
            onClick={(e) => {
              if (activeView !== 'landing') {
                e.preventDefault();
                onNavigate('landing');
              }
            }}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Imkoniyatlar
          </a>
          <a
            href="#how-it-works"
            onClick={(e) => {
              if (activeView !== 'landing') {
                e.preventDefault();
                onNavigate('landing');
              }
            }}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Ishlash tartibi
          </a>
          <a
            href="#security"
            onClick={(e) => {
              if (activeView !== 'landing') {
                e.preventDefault();
                onNavigate('landing');
              }
            }}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Xavfsizlik
          </a>
          <button
            type="button"
            onClick={() => onNavigate('companion')}
            className={`inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'companion' ? 'text-blue-400' : 'hover:text-white'
            }`}
          >
            <span>Android Ilova</span>
            {companionConnected && (
              <span className="text-[11px] font-medium text-emerald-400">(Ulangan)</span>
            )}
          </button>
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className={`transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'dashboard' ? 'text-blue-400' : 'hover:text-white'
            }`}
          >
            Boshqaruv paneli
          </button>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={onConnectClick}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
          >
            {isAuthenticated ? 'Qurilma ulash' : 'Boshlash'}
          </button>
        </div>
      </div>

      {/* Mobil qurilmalarda panellar orasida aloqani uzmasdan o‘tish */}
      <div className="flex md:hidden items-center gap-4 overflow-x-auto border-t border-slate-800/70 px-6 py-2.5 text-xs font-medium text-slate-300">
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className={`whitespace-nowrap shrink-0 ${
            activeView === 'landing' ? 'text-blue-400 font-semibold' : 'hover:text-white'
          }`}
        >
          Bosh sahifa
        </button>
        <button
          type="button"
          onClick={() => onNavigate('companion')}
          className={`inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
            activeView === 'companion' ? 'text-blue-400 font-semibold' : 'hover:text-white'
          }`}
        >
          <span>Android Ilova</span>
          {companionConnected && <span className="text-emerald-400">· Ulangan</span>}
        </button>
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className={`whitespace-nowrap shrink-0 ${
            activeView === 'dashboard' ? 'text-blue-400 font-semibold' : 'hover:text-white'
          }`}
        >
          Boshqaruv paneli
        </button>
      </div>
    </header>
  );
}
