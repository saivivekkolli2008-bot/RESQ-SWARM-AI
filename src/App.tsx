import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  AlertTriangle,
  Bot,
  ClipboardList,
  Cloud,
  Compass,
  Home,
  Languages,
  LogIn,
  LogOut,
  Map as MapIcon,
  Menu,
  Package,
  RotateCcw,
  ShieldAlert,
  Truck,
  Users,
  X,
} from 'lucide-react';
import { apiRequest, ApiPayload } from './api.ts';
import { PrivateRecordsDrawer } from './components/PrivateRecordsDrawer.tsx';
import {
  deleteOperationalRecord,
  ensureCoordinatorProfile,
  type OperationalRecordType,
  saveOperationalRecord,
  type SavedOperationalRecord,
  signInWithGoogle,
  signOutCoordinator,
  subscribeAuth,
  subscribePrivateRecords,
} from './firebase.ts';
import { Lang, NAV_LABELS, PageId, UI_COPY } from './i18n.ts';
import { AITeamPage } from './pages/AITeamPage.tsx';
import { AskAIPage } from './pages/AskAIPage.tsx';
import { DeliveriesPage } from './pages/DeliveriesPage.tsx';
import { HelpRequestsPage } from './pages/HelpRequestsPage.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LiveMapPage } from './pages/LiveMapPage.tsx';
import { SuppliesPage } from './pages/SuppliesPage.tsx';
import { TryDisasterPage } from './pages/TryDisasterPage.tsx';
import { VehiclesPage } from './pages/VehiclesPage.tsx';
import { computeDashboardSummary } from './shared/logic.ts';
import type { AppState, DashboardSummary } from './shared/types.ts';

export const APP_CREDITS = {
  appName: 'RESQ Swarm AI',
  tagline: 'Intelligence That Delivers Hope.',
  thirdParty:
    'Built with Google AI Studio, Gemini, MapLibre GL, Open-Meteo, OpenStreetMap & CARTO, Three.js, React, Express, and TypeScript.',
};

const NAV_ITEMS: { id: PageId; icon: typeof Home }[] = [
  { id: 'home', icon: Home },
  { id: 'map', icon: MapIcon },
  { id: 'requests', icon: ClipboardList },
  { id: 'supplies', icon: Package },
  { id: 'vehicles', icon: Truck },
  { id: 'ai-team', icon: Users },
  { id: 'deliveries', icon: Compass },
  { id: 'try-disaster', icon: AlertTriangle },
  { id: 'ask-ai', icon: Bot },
];

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lang, setLang] = useState<Lang>('en');

  const [state, setState] = useState<AppState | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null);

  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [privateRecords, setPrivateRecords] = useState<SavedOperationalRecord[]>([]);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [savingRecord, setSavingRecord] = useState(false);
  const syncTimerRef = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.classList.add('dark');
  }, []);

  function scheduleFirestoreSync(nextState: AppState, user: User | null) {
    if (!user) return;
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      const nextSummary = computeDashboardSummary(nextState);
      void saveOperationalRecord(user.uid, 'workspace-main', {
        recordType: 'workspace',
        title: 'Active Coordinator Workspace',
        status: 'Active',
        summary: `${nextSummary.areasNeedingHelp} areas needing help · ${nextSummary.deliveriesOnTheWay} active deliveries · ${nextSummary.completedDeliveries} completed`,
        statePayload: nextState,
      }).catch(() => {
        showNotice('Cloud sync interrupted. Local demo fallback remains active.', true);
      });
    }, 1200);
  }

  function applyPayload(payload: ApiPayload, syncToCloud = true) {
    const nextState: AppState = authUser
      ? { ...payload.state, storageMode: 'Firestore' }
      : payload.state;
    setState(nextState);
    setSummary(payload.summary);
    setGeminiConfigured(payload.geminiConfigured);
    if (syncToCloud && authUser) {
      scheduleFirestoreSync(nextState, authUser);
    }
  }

  function showNotice(text: string, isError = false) {
    setNotice({ text, isError });
  }

  useEffect(() => {
    let active = true;
    apiRequest<ApiPayload>('/api/state')
      .then((payload) => {
        if (active) {
          setState(payload.state);
          setSummary(payload.summary);
          setGeminiConfigured(payload.geminiConfigured);
        }
      })
      .catch((err) => {
        if (active) showNotice(err instanceof Error ? err.message : 'Unable to load app data', true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let unsubscribeRecords: (() => void) | null = null;
    const unsubscribeAuth = subscribeAuth((user) => {
      setAuthUser(user);
      if (unsubscribeRecords) {
        unsubscribeRecords();
        unsubscribeRecords = null;
      }
      if (!user) {
        setPrivateRecords([]);
        setRecordsOpen(false);
        setState((prev) => (prev ? { ...prev, storageMode: 'Local Demo Storage' } : prev));
        return;
      }

      setState((prev) => (prev ? { ...prev, storageMode: 'Firestore' } : prev));
      void ensureCoordinatorProfile(user).catch(() => {
        showNotice('Could not verify cloud coordinator profile.', true);
      });

      unsubscribeRecords = subscribePrivateRecords(
        user.uid,
        (records) => {
          setPrivateRecords(records);
        },
        (msg) => showNotice(msg, true)
      );
    });

    return () => {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      if (unsubscribeRecords) unsubscribeRecords();
      unsubscribeAuth();
    };
  }, []);

  async function handleSignIn() {
    setAuthBusy(true);
    try {
      const user = await signInWithGoogle();
      showNotice(`Signed in as ${user.displayName || 'Coordinator'}. Private Firestore cloud sync is active.`);
    } catch (err) {
      showNotice(
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.',
        true
      );
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSignOut() {
    setAuthBusy(true);
    try {
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      await signOutCoordinator();
      showNotice('Signed out. Public exploration continues with Local Demo Fallback.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to sign out.', true);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSavePrivateSnapshot(title: string, recordType: OperationalRecordType) {
    if (!authUser || !state) return;
    setSavingRecord(true);
    try {
      const currentSummary = computeDashboardSummary(state);
      const recordId = `rec-${Date.now()}`;
      await saveOperationalRecord(authUser.uid, recordId, {
        recordType,
        title,
        status: 'Active',
        summary: `${currentSummary.areasNeedingHelp} areas needing help · ${currentSummary.availableVehicles} available vehicles · ${currentSummary.completedDeliveries} completed`,
        statePayload: state,
      });
      showNotice(`Saved "${title}" to your private Firestore records.`);
    } catch {
      showNotice('Failed to save private snapshot to Firestore.', true);
    } finally {
      setSavingRecord(false);
    }
  }

  function handleLoadPrivateSnapshot(record: SavedOperationalRecord) {
    try {
      const parsed = JSON.parse(record.payloadJson) as AppState;
      if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.requests)) {
        showNotice('Selected record format could not be loaded.', true);
        return;
      }
      const nextState: AppState = { ...parsed, storageMode: 'Firestore' };
      setState(nextState);
      setSummary(computeDashboardSummary(nextState));
      setRecordsOpen(false);
      showNotice(`Loaded private view "${record.title}" into your signed-in session.`);
    } catch {
      showNotice('Unable to parse saved cloud record.', true);
    }
  }

  async function handleDeletePrivateRecord(recordId: string) {
    if (!authUser) return;
    try {
      await deleteOperationalRecord(authUser.uid, recordId);
      showNotice('Private record deleted from Firestore.');
    } catch {
      showNotice('Unable to delete private record.', true);
    }
  }

  async function handleStartDemo() {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>('/api/simulation/start', {
        method: 'POST',
        body: JSON.stringify({ scenario: 'Flood Emergency' }),
      });
      applyPayload(payload);
      setActivePage('try-disaster');
      showNotice('Flood Emergency demo started. Click "Next Step" to walk through the response.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not start demo', true);
    } finally {
      setBusy(false);
    }
  }

  async function handlePlanDeliveries() {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>('/api/deliveries/plan', { method: 'POST' });
      applyPayload(payload);
      setActivePage('deliveries');
      showNotice('Delivery plan prepared and ready for your approval.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Could not plan deliveries', true);
    } finally {
      setBusy(false);
    }
  }

  async function handleResetAll() {
    setBusy(true);
    try {
      const payload = await apiRequest<ApiPayload>('/api/reset', { method: 'POST' });
      applyPayload(payload);
      showNotice('Operational data reset to initial baseline.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Reset failed', true);
    } finally {
      setBusy(false);
    }
  }

  function navigateTo(page: PageId) {
    setActivePage(page);
    setMobileMenuOpen(false);
  }

  return (
    <div className="min-h-screen flex bg-[#050B18] text-slate-100 selection:bg-cyan-500/30 selection:text-cyan-100">
      {/* Midnight-Blue Glass Sidebar (Desktop & Mobile Drawer) */}
      <aside
        aria-label="Main Navigation"
        className={`fixed inset-y-0 left-0 z-40 w-64 border-r border-cyan-500/15 bg-[#060E20]/95 backdrop-blur-md text-slate-100 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div>
          <div className="flex items-center justify-between border-b border-cyan-500/15 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/30 bg-cyan-500/15 text-cyan-300 shadow-[0_0_18px_rgba(34,211,238,0.18)]">
                <ShieldAlert className="h-5 w-5 shrink-0" />
              </div>
              <div>
                <div className="font-display text-base font-bold tracking-tight text-white">
                  {APP_CREDITS.appName}
                </div>
                <div className="text-[11px] text-cyan-300/80">Relief Logistics</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="rounded p-1 text-slate-400 hover:text-white lg:hidden"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav className="p-3 space-y-1">
            {NAV_ITEMS.map(({ id, icon: Icon }) => {
              const active = activePage === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => navigateTo(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-all whitespace-nowrap ${
                    active
                      ? 'border border-cyan-400/35 bg-cyan-500/15 text-cyan-100 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                      : 'border border-transparent text-slate-300 hover:bg-slate-800/60 hover:text-white'
                  }`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-cyan-300' : 'text-slate-400'}`} />
                  <span>{NAV_LABELS[id][lang]}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="border-t border-cyan-500/15 p-4 text-xs text-slate-400 space-y-2">
          <div>
            Storage:{' '}
            <span className={authUser ? 'text-emerald-300 font-medium' : 'text-slate-200'}>
              {authUser ? 'Firestore (Private Sync)' : 'Local Demo Fallback'}
            </span>
          </div>
          <div>
            Weather Feed:{' '}
            <span className="text-slate-200">{state?.weather.dataSource ?? 'Open-Meteo'}</span>
          </div>
          <div className="text-[11px] leading-relaxed text-slate-500">
            Human approval is required before any relief dispatch starts.
          </div>
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/65 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(14,116,144,0.14),_transparent_55%)]">
        {/* Clean Glass Top Header */}
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 border-b border-cyan-500/15 bg-[#060E20]/85 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-700/80 p-2 text-slate-200 hover:bg-slate-800/80 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="font-display text-base font-semibold text-white whitespace-nowrap">
                {NAV_LABELS[activePage][lang]}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'en' ? 'te' : 'en'))}
              title="Switch language between English and Telugu"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 hover:text-cyan-200 whitespace-nowrap"
            >
              <Languages className="h-3.5 w-3.5 text-cyan-300" />
              {lang === 'en' ? 'EN / తెలుగు' : 'తెలుగు / EN'}
            </button>

            <button
              type="button"
              disabled={busy}
              onClick={handleResetAll}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-cyan-400/50 hover:text-cyan-200 disabled:opacity-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reset
            </button>

            {authUser ? (
              <>
                <button
                  type="button"
                  onClick={() => setRecordsOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/25 whitespace-nowrap"
                >
                  <Cloud className="h-3.5 w-3.5" />
                  Cloud Records ({privateRecords.length})
                </button>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-200 transition hover:border-rose-400/50 hover:text-rose-200 disabled:opacity-50 whitespace-nowrap"
                >
                  <LogOut className="h-3.5 w-3.5" /> Sign Out
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                title="Sign in with Google to save private records to Cloud Firestore"
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-3 py-1.5 text-xs font-medium text-cyan-200 transition hover:bg-cyan-500/25 disabled:opacity-50 whitespace-nowrap"
              >
                <LogIn className="h-3.5 w-3.5" />
                {authBusy ? 'Signing In...' : 'Sign In'}
              </button>
            )}
          </div>
        </header>

        {/* Feedback Banner */}
        {notice && (
          <div
            role="status"
            aria-live="polite"
            className={`mx-4 mt-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs sm:mx-6 ${
              notice.isError
                ? 'border-rose-500/40 bg-rose-950/60 text-rose-200'
                : 'border-cyan-500/35 bg-cyan-950/45 text-cyan-100'
            }`}
          >
            <span>{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="font-semibold text-white hover:underline whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Page Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {loading || !state || !summary ? (
            <div className="glass-panel rounded-2xl p-8 text-sm text-slate-300">
              Loading RESQ Swarm AI coordination platform...
            </div>
          ) : (
            <>
              {activePage === 'home' && (
                <HomePage
                  state={state}
                  summary={summary}
                  lang={lang}
                  busy={busy}
                  onNavigate={navigateTo}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                  onStartDemo={handleStartDemo}
                  onPlanDeliveries={handlePlanDeliveries}
                />
              )}
              {activePage === 'map' && (
                <LiveMapPage
                  state={state}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                />
              )}
              {activePage === 'requests' && (
                <HelpRequestsPage
                  state={state}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                  onPlannedNavigate={() => navigateTo('deliveries')}
                />
              )}
              {activePage === 'supplies' && (
                <SuppliesPage
                  state={state}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                />
              )}
              {activePage === 'vehicles' && (
                <VehiclesPage
                  state={state}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                />
              )}
              {activePage === 'ai-team' && (
                <AITeamPage
                  state={state}
                  geminiConfigured={geminiConfigured}
                  onPlanTopDelivery={handlePlanDeliveries}
                  onNotify={showNotice}
                />
              )}
              {activePage === 'deliveries' && (
                <DeliveriesPage
                  state={state}
                  geminiConfigured={geminiConfigured}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                />
              )}
              {activePage === 'try-disaster' && (
                <TryDisasterPage
                  state={state}
                  onStateUpdate={applyPayload}
                  onNotify={showNotice}
                  onGoToDeliveries={() => navigateTo('deliveries')}
                />
              )}
              {activePage === 'ask-ai' && <AskAIPage geminiConfigured={geminiConfigured} />}
            </>
          )}
        </main>

        {/* Clean Attribution Footer */}
        <footer className="border-t border-cyan-500/15 bg-[#060E20]/80 px-4 py-5 text-xs text-slate-400 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <strong className="text-white">{APP_CREDITS.appName}</strong> —{' '}
              <span className="text-cyan-300/90">{UI_COPY.tagline.en}</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {authUser ? 'Firestore Private Sync active · ' : 'Local Demo Fallback active · '}
              {geminiConfigured ? 'Gemini API connected on server · ' : 'Rule-based fallback active · '}
              Cloud Run ready · Not endorsed by Google.
            </div>
          </div>
          <p className="mx-auto mt-1.5 max-w-7xl text-[11px] text-slate-500">
            {APP_CREDITS.thirdParty} Route suggestions are for coordination planning only and are never guaranteed safe in real disasters.
          </p>
        </footer>
      </div>

      {authUser && state && (
        <PrivateRecordsDrawer
          open={recordsOpen}
          onClose={() => setRecordsOpen(false)}
          userName={authUser.displayName || 'Coordinator'}
          userEmail={authUser.email || ''}
          records={privateRecords}
          saving={savingRecord}
          onSaveSnapshot={handleSavePrivateSnapshot}
          onLoadSnapshot={handleLoadPrivateSnapshot}
          onDeleteRecord={handleDeletePrivateRecord}
          currentState={state}
        />
      )}
    </div>
  );
}
