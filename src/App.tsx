import { useEffect, useState } from 'react';
import { BackgroundVideo } from './components/BackgroundVideo';
import { Navbar } from './components/Navbar';
import { AuthGate } from './components/AuthGate';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { MobileCompanionPage } from './pages/MobileCompanionPage';
import type { UserProfile } from './types/linkphone';

export default function App() {
  const [activeView, setActiveView] = useState<'landing' | 'dashboard' | 'companion'>('landing');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [pairingCodeParam, setPairingCodeParam] = useState<string>('');
  const [openPairingOnEnter, setOpenPairingOnEnter] = useState(false);
  const [companionConnected, setCompanionConnected] = useState(false);

  // Detect ?pair=XXXXXX QR scan URL automatically
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const pairCode = params.get('pair');
    if (pairCode && /^\d{6}$/.test(pairCode)) {
      setPairingCodeParam(pairCode);
      setActiveView('companion');
    }
  }, []);

  const handleConnectAction = () => {
    setOpenPairingOnEnter(true);
    setActiveView('dashboard');
  };

  const handleAuthenticated = (nextToken: string, nextUser: UserProfile) => {
    setToken(nextToken);
    setUser(nextUser);
    setActiveView('dashboard');
  };

  const handleSignOut = () => {
    setToken(null);
    setUser(null);
    setOpenPairingOnEnter(false);
    setActiveView('landing');
  };

  return (
    <div className="relative min-h-screen bg-[#060913] text-slate-100">
      <BackgroundVideo />

      <div className="relative z-10 min-h-screen">
        <Navbar
          activeView={activeView}
          onNavigate={(v) => {
            setOpenPairingOnEnter(false);
            setActiveView(v);
          }}
          onConnectClick={handleConnectAction}
          isAuthenticated={Boolean(token && user)}
          companionConnected={companionConnected}
        />

        <main>
          {activeView === 'landing' && (
            <LandingPage
              onGetStarted={handleConnectAction}
              onOpenCompanion={() => setActiveView('companion')}
            />
          )}

          {/* Telefondan boshqa panelga o‘tganda ham WebSocket aloqasi va ulanish saqlanib qolishi uchun DOMda doim faol turadi */}
          <div className={activeView === 'companion' ? 'block' : 'hidden'}>
            <MobileCompanionPage
              initialCode={pairingCodeParam}
              onConnectionStateChange={(connected) => setCompanionConnected(connected)}
            />
          </div>

          {token && user ? (
            <div className={activeView === 'dashboard' ? 'block' : 'hidden'}>
              <DashboardPage
                token={token}
                user={user}
                onSignOut={handleSignOut}
                openPairingOnMount={openPairingOnEnter}
                onOpenCompanionWithCode={(code) => {
                  setPairingCodeParam(code);
                  setActiveView('companion');
                }}
              />
            </div>
          ) : (
            activeView === 'dashboard' && (
              <AuthGate
                onAuthenticated={handleAuthenticated}
                onOpenCompanion={() => setActiveView('companion')}
              />
            )
          )}
        </main>
      </div>
    </div>
  );
}
