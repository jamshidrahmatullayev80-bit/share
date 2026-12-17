import { useEffect, useState } from 'react';
import { BackgroundVideo } from './components/BackgroundVideo';
import { Navbar } from './components/Navbar';
import { AuthGate } from './components/AuthGate';
import { LandingPage } from './pages/LandingPage';
import { DashboardPage } from './pages/DashboardPage';
import { MobileCompanionPage } from './pages/MobileCompanionPage';
import { api } from './services/api';
import type { UserProfile } from './types/linkphone';

const DESKTOP_SESSION_KEY = 'linkphone_desktop_session';

function loadDesktopSession(): { token: string; user: UserProfile } | null {
  try {
    const raw = window.localStorage.getItem(DESKTOP_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; user?: UserProfile };
    if (parsed?.token && parsed?.user?.id) {
      return { token: parsed.token, user: parsed.user };
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function saveDesktopSession(session: { token: string; user: UserProfile } | null): void {
  try {
    if (!session) {
      window.localStorage.removeItem(DESKTOP_SESSION_KEY);
    } else {
      window.localStorage.setItem(DESKTOP_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage write errors
  }
}

export default function App() {
  const initialSession = loadDesktopSession();
  const [activeView, setActiveView] = useState<'landing' | 'dashboard' | 'companion'>('landing');
  const [token, setToken] = useState<string | null>(initialSession?.token ?? null);
  const [user, setUser] = useState<UserProfile | null>(initialSession?.user ?? null);
  const [pairingCodeParam, setPairingCodeParam] = useState<string>('');
  const [openPairingOnEnter, setOpenPairingOnEnter] = useState(false);
  const [companionConnected, setCompanionConnected] = useState(false);

  // Validate saved desktop session on boot without wiping on transient network errors
  useEffect(() => {
    if (!token) return;
    api
      .getMe(token)
      .then((res) => {
        setUser(res.user);
        saveDesktopSession({ token, user: res.user });
      })
      .catch((err) => {
        const msg = err instanceof Error ? err.message : '';
        if (
          msg.includes('401') ||
          msg.includes('404') ||
          msg.toLowerCase().includes('authentication') ||
          msg.toLowerCase().includes('not found')
        ) {
          saveDesktopSession(null);
          setToken(null);
          setUser(null);
        }
      });
  }, []);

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
    saveDesktopSession({ token: nextToken, user: nextUser });
    setActiveView('dashboard');
  };

  const handleSignOut = () => {
    saveDesktopSession(null);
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
