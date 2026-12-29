import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AlertTriangle, CheckCircle2, Info, LogOut, X } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { VisionConsole } from './components/VisionConsole';
import { AlertsPanel } from './components/AlertsPanel';
import { AttendancePanel } from './components/AttendancePanel';
import { HardwareBlueprint } from './components/HardwareBlueprint';
import { NutritionAnalytics } from './components/NutritionAnalytics';
import { ADMIN_EMAIL } from './data/presets';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  ensureUserProfile,
  subscribeAlerts,
  subscribeAttendanceLogs,
  subscribeInspections,
  subscribeSchool,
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
} from './types/poshan';

type ActiveTab = 'station' | 'nutrition' | 'alerts' | 'attendance' | 'device';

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
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [alerts, setAlerts] = useState<AlertRecord[]>([]);
  const [attendanceLogs, setAttendanceLogs] = useState<AttendanceLogRecord[]>([]);
  const [studentMeals, setStudentMeals] = useState<StudentMealRecord[]>([]);
  const [roster, setRoster] = useState<StudentRosterRecord[]>([]);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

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
    const unsubInsp = subscribeInspections(uid, setInspections, handleSubError);
    const unsubAlerts = subscribeAlerts(uid, isAdmin, setAlerts, handleSubError);
    const unsubAtt = subscribeAttendanceLogs(uid, setAttendanceLogs, handleSubError);
    const unsubStudentMeals = subscribeStudentMeals(uid, setStudentMeals, handleSubError);
    const unsubRoster = subscribeStudentRoster(uid, setRoster, handleSubError);

    return () => {
      unsubSchool();
      unsubInsp();
      unsubAlerts();
      unsubAtt();
      unsubStudentMeals();
      unsubRoster();
    };
  }, [authReady, uid, isAdmin]);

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

          {/* Zone 2: 4 clean single-line nav links */}
          <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'station', label: 'Live Station' },
                { id: 'nutrition', label: 'Nutrition' },
                {
                  id: 'alerts',
                  label: openAlertsCount > 0 ? `Alerts (${openAlertsCount})` : 'Alerts',
                },
                { id: 'attendance', label: 'Attendance' },
                { id: 'device', label: 'Device' },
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

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            {user ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span className="max-w-[110px] truncate hidden sm:inline">
                  {user.displayName || user.email}
                </span>
                <LogOut className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {authBusy ? 'Signing in...' : 'Sign In'}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeTab === 'station' && (
          <VisionConsole
            userUid={uid}
            school={school}
            recentInspections={inspections}
            roster={roster}
            studentMeals={studentMeals}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'nutrition' && (
          <NutritionAnalytics
            userUid={uid}
            school={school}
            inspections={inspections}
            onRequireSignIn={handleSignIn}
            onGoToStation={() => setActiveTab('station')}
          />
        )}
        {activeTab === 'alerts' && (
          <AlertsPanel
            userUid={uid}
            school={school}
            alerts={alerts}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'attendance' && (
          <AttendancePanel
            userUid={uid}
            school={school}
            logs={attendanceLogs}
            studentMeals={studentMeals}
            roster={roster}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
        {activeTab === 'device' && (
          <HardwareBlueprint
            userUid={uid}
            school={school}
            onRequireSignIn={handleSignIn}
            onNotify={notify}
          />
        )}
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-slate-200 bg-white mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>PoshanDrishti · PM POSHAN Mid-Day Meal Monitoring Console</span>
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
