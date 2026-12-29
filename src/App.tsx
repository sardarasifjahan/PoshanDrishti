import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AlertTriangle, CheckCircle2, Info, LogOut, RefreshCw, Volume2, VolumeX, WifiOff, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VisionConsole } from './components/VisionConsole';
import { AlertsPanel } from './components/AlertsPanel';
import { AttendancePanel } from './components/AttendancePanel';
import { HardwareBlueprint } from './components/HardwareBlueprint';
import { NutritionAnalytics } from './components/NutritionAnalytics';
import { SideBySideTrainer } from './components/SideBySideTrainer';
import { KitchenOpsPanel } from './components/KitchenOpsPanel';
import { DistrictPanel } from './components/DistrictPanel';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ADMIN_EMAIL } from './data/presets';
import { LANG_OPTIONS, UI_STRINGS, type AppLang } from './lib/i18n';
import { flushOfflineQueue, getPendingQueue } from './lib/offlineQueue';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  ensureUserProfile,
  subscribeAlerts,
  subscribeAttendanceLogs,
  subscribeInspections,
  subscribeSchool,
  subscribeSchools,
  subscribeStudentMeals,
  subscribeStudentRoster,
} from './lib/firestoreService';
import type {
  AlertRecord,
  AttendanceLogRecord,
  InspectionRecord,
  SchoolRecord,
  StudentMealRecord,
  StudentRosterRecord,
  WorkspaceRole,
} from './types/poshan';

type ActiveTab = 'station' | 'training' | 'kitchen' | 'nutrition' | 'alerts' | 'attendance' | 'district' | 'device';

interface ToastMessage {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}

function DashboardShell() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('station');
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [school, setSchool] = useState<SchoolRecord | null>(null);
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<string>('');
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLogRecord[]>([]);
  const [studentMeals, setStudentMeals] = useState<StudentMealRecord[]>([]);
  const [roster, setRoster] = useState<StudentRosterRecord[]>([]);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [trainingVersion, setTrainingVersion] = useState(0);
  const [, setKitchenVersion] = useState(0);
  const [role, setRole] = useState<WorkspaceRole>(() => {
    try {
      const saved = localStorage.getItem('poshandrishti_role');
      if (saved === 'helper' || saved === 'headmaster' || saved === 'district_officer') return saved;
    } catch {
      // ignore storage errors
    }
    return 'headmaster';
  });

  useEffect(() => {
    try {
      localStorage.setItem('poshandrishti_role', role);
    } catch {
      // ignore storage errors
    }
  }, [role]);

  const [lang, setLang] = useState<AppLang>(() => {
    try {
      const saved = localStorage.getItem('poshandrishti_lang');
      if (saved === 'en' || saved === 'hi' || saved === 'bn') return saved;
    } catch {
      // ignore storage errors
    }
    return 'en';
  });
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('poshandrishti_voice') !== 'off';
    } catch {
      return true;
    }
  });
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(0);
  const [syncingQueue, setSyncingQueue] = useState<boolean>(false);

  const t = UI_STRINGS[lang];

  useEffect(() => {
    try {
      localStorage.setItem('poshandrishti_lang', lang);
    } catch {
      // ignore storage errors
    }
  }, [lang]);

  useEffect(() => {
    try {
      localStorage.setItem('poshandrishti_voice', voiceEnabled ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [voiceEnabled]);

  const refreshQueueCount = useCallback(async () => {
    const items = await getPendingQueue();
    setPendingSyncCount(items.length);
  }, []);

  useEffect(() => {
    void refreshQueueCount();
  }, [refreshQueueCount]);

  const notify = (tone: 'success' | 'error' | 'info', text: string) => {
    setToast({ id: Date.now(), tone, text });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (currentUser) {
        try {
          await ensureUserProfile(currentUser);
        } catch (err) {
          console.error('Could not initialize user profile:', err);
        }
      } else {
        setSchool(null);
        setSchools([]);
        setSelectedSchoolId('');
        setInspections([]);
        setAlerts([]);
        setAttendanceLogs([]);
        setStudentMeals([]);
        setRoster([]);
      }
    });
    return unsubscribe;
  }, []);

  const uid = user?.uid ?? null;
  const isAdmin = Boolean(user?.email === ADMIN_EMAIL && user?.emailVerified);

  useEffect(() => {
    if (!authReady || !uid) return;
    const handleSubError = (err: Error) => {
      notify('error', `Sync notice: ${err.message.slice(0, 120)}`);
    };
    const unsubSchool = subscribeSchool(uid, setSchool, handleSubError);
    const unsubSchools = subscribeSchools(uid, isAdmin, setSchools, handleSubError);
    const unsubInsp = subscribeInspections(uid, setInspections, handleSubError);
    const unsubAlerts = subscribeAlerts(uid, isAdmin, setAlerts, handleSubError);
    const unsubAtt = subscribeAttendanceLogs(uid, setAttendanceLogs, handleSubError);
    const unsubStudentMeals = subscribeStudentMeals(uid, setStudentMeals, handleSubError);
    const unsubRoster = subscribeStudentRoster(uid, setRoster, handleSubError);

    return () => {
      unsubSchool();
      unsubSchools();
      unsubInsp();
      unsubAlerts();
      unsubAtt();
      unsubStudentMeals();
      unsubRoster();
    };
  }, [authReady, uid, isAdmin]);

  const activeSchool =
    (selectedSchoolId && schools.find((s) => s.id === selectedSchoolId)) || school || schools[0] || null;

  const handleFlushQueue = useCallback(
    async (silent = false) => {
      if (!uid) return;
      setSyncingQueue(true);
      try {
        const res = await flushOfflineQueue(uid, school, studentMeals);
        setPendingSyncCount(res.remaining);
        if (res.synced > 0) {
          notify('success', `Synced ${res.synced} offline record(s) to cloud.`);
        } else if (!silent && res.remaining === 0) {
          notify('info', 'All records are up to date.');
        } else if (!silent && res.failed > 0) {
          notify('error', `${res.failed} record(s) could not sync yet. Will retry when online.`);
        }
      } finally {
        setSyncingQueue(false);
      }
    },
    [uid, school, studentMeals]
  );

  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      notify('info', 'Back online. Syncing queued records...');
      void handleFlushQueue(true);
    };
    const onOffline = () => {
      setIsOnline(false);
      notify('info', 'Offline mode active. New records will queue locally.');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [handleFlushQueue]);

  useEffect(() => {
    if (isOnline && uid && pendingSyncCount > 0) {
      void handleFlushQueue(true);
    }
  }, [isOnline, uid]);

  const handleSignIn = async () => {
    setAuthBusy(true);
    try {
      await signInWithGoogle();
      notify('success', 'Signed in. Cloud inspections, alerts, and attendance are now active.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    notify('info', 'Signed out.');
  };

  const openAlertsCount = alerts.filter((a) => a.status === 'OPEN').length;

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('station')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            PoshanDrishti
          </button>

          {/* Zone 2: Clean single-line nav links */}
          <nav className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'station', label: t.navStation },
                { id: 'training', label: t.navTraining },
                { id: 'kitchen', label: t.navKitchen },
                { id: 'nutrition', label: t.navNutrition },
                {
                  id: 'alerts',
                  label: openAlertsCount > 0 ? `${t.navAlerts} (${openAlertsCount})` : t.navAlerts,
                },
                { id: 'attendance', label: t.navAttendance },
                { id: 'district', label: t.navDistrict },
                { id: 'device', label: t.navDevice },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'border-teal-700 text-slate-900'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Language, Voice, Install, Auth */}
          <div className="flex items-center gap-2 shrink-0">
            <select
              aria-label="Language"
              value={lang}
              onChange={(e) => setLang(e.target.value as AppLang)}
              className="text-xs font-medium bg-white border border-slate-300 rounded-md px-2 py-1.5 text-slate-700 cursor-pointer"
            >
              {LANG_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setVoiceEnabled((v) => !v)}
              aria-label={voiceEnabled ? t.voiceOn : t.voiceOff}
              title={voiceEnabled ? t.voiceOn : t.voiceOff}
              className={`p-2 rounded-md border transition-colors cursor-pointer shrink-0 ${
                voiceEnabled
                  ? 'bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100'
                  : 'bg-white border-slate-300 text-slate-400 hover:text-slate-700'
              }`}
            >
              {voiceEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            </button>

            <PWAInstallButton label={t.installApp} />

            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="max-w-[90px] truncate hidden md:inline">
                  {user.displayName || user.email}
                </span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {authBusy ? '...' : t.signIn}
              </button>
            )}
          </div>
        </div>

        {/* Quiet Offline / Pending Sync Bar (only shown when offline or records queued) */}
        {(!isOnline || pendingSyncCount > 0) && (
          <div
            className={`px-4 sm:px-6 py-2 border-t text-xs flex flex-wrap items-center justify-between gap-2 ${
              !isOnline
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-teal-50 border-teal-200 text-teal-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {!isOnline ? (
                <WifiOff className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${syncingQueue ? 'animate-spin' : ''}`} />
              )}
              <span>
                {!isOnline ? `${t.offlineLabel} · ` : ''}
                {pendingSyncCount > 0
                  ? `${pendingSyncCount} ${t.pendingSync} record(s) queued locally`
                  : 'Local face & meal detection continues working offline.'}
              </span>
            </div>
            {isOnline && pendingSyncCount > 0 && uid && (
              <button
                type="button"
                disabled={syncingQueue}
                onClick={() => void handleFlushQueue(false)}
                className="px-2.5 py-1 text-[11px] font-semibold bg-teal-700 text-white rounded hover:bg-teal-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {t.syncNow}
              </button>
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'station' && (
          <VisionConsole
            userUid={uid}
            school={activeSchool}
            recentInspections={inspections}
            roster={roster}
            studentMeals={studentMeals}
            trainingVersion={trainingVersion}
            lang={lang}
            voiceEnabled={voiceEnabled}
            onQueueChanged={refreshQueueCount}
            onOpenTraining={() => setActiveTab('training')}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'training' && (
          <SideBySideTrainer
            userUid={uid}
            school={activeSchool}
            roster={roster}
            onRequireSignIn={handleSignIn}
            onGoToRoster={() => setActiveTab('attendance')}
            onGoToStation={() => setActiveTab('station')}
            onTrainingChanged={() => setTrainingVersion((v) => v + 1)}
            onNotify={notify}
          />
        )}
        {activeTab === 'kitchen' && (
          <KitchenOpsPanel
            school={activeSchool}
            attendanceLogs={attendanceLogs}
            studentMeals={studentMeals}
            inspections={inspections}
            onDataChanged={() => setKitchenVersion((v) => v + 1)}
            onNotify={notify}
          />
        )}
        {activeTab === 'nutrition' && (
          <NutritionAnalytics
            userUid={uid}
            school={activeSchool}
            inspections={inspections}
            onRequireSignIn={handleSignIn}
            onGoToStation={() => setActiveTab('station')}
          />
        )}
        {activeTab === 'alerts' && (
          <AlertsPanel
            userUid={uid}
            school={activeSchool}
            alerts={alerts}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'attendance' && (
          <AttendancePanel
            userUid={uid}
            school={activeSchool}
            logs={attendanceLogs}
            studentMeals={studentMeals}
            roster={roster}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'district' && (
          <DistrictPanel
            userUid={uid}
            role={role}
            onChangeRole={setRole}
            activeSchool={activeSchool}
            schools={schools}
            onSelectSchool={setSelectedSchoolId}
            inspections={inspections}
            attendanceLogs={attendanceLogs}
            studentMeals={studentMeals}
            alerts={alerts}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'device' && (
          <HardwareBlueprint
            userUid={uid}
            school={activeSchool}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>{t.footerSub}</span>
          <span>Computer Vision · IoT Edge Telemetry · District Authority Alerts</span>
        </div>
      </footer>

      {/* Notification Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm">
          <div
            className={`flex items-start gap-2.5 px-4 py-3 rounded-md border shadow-sm text-xs ${
              toast.tone === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : toast.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            {toast.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
            ) : toast.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
            ) : (
              <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-300" />
            )}
            <span className="leading-snug flex-1">{toast.text}</span>
            <button
              type="button"
              aria-label="Dismiss notification"
              onClick={() => setToast(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <DashboardShell />
    </ErrorBoundary>
  );
}
