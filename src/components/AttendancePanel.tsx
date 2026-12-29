import { useMemo, useState } from 'react';
import { Download, Loader2, Plus, Trash2, Users } from 'lucide-react';
import { DEFAULT_SCHOOL_DRAFT } from '../data/presets';
import {
  createAttendanceEntry,
  deleteAttendanceEntry,
  formatTimestamp,
  getTodayDateKey,
} from '../lib/firestoreService';
import { StudentPlateCapture } from './StudentPlateCapture';
import { StudentRosterPanel } from './StudentRosterPanel';
import type {
  AttendanceLogRecord,
  GradeGroup,
  SchoolRecord,
  StudentMealRecord,
  StudentRosterRecord,
} from '../types/poshan';

interface AttendancePanelProps {
  userUid: string | null;
  school: SchoolRecord | null;
  logs: AttendanceLogRecord[];
  studentMeals: StudentMealRecord[];
  roster: StudentRosterRecord[];
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function AttendancePanel({
  userUid,
  school,
  logs,
  studentMeals,
  roster,
  onRequireSignIn,
  onNotify,
}: AttendancePanelProps) {
  const [subView, setSubView] = useState<'students' | 'roster' | 'batches'>('students');
  const [showForm, setShowForm] = useState(false);
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>('PRIMARY');
  const [studentsDetected, setStudentsDetected] = useState(24);
  const [platesWithFood, setPlatesWithFood] = useState(24);
  const [emptyPlates, setEmptyPlates] = useState(0);
  const [mealType, setMealType] = useState('Steamed Rice, Yellow Dal & Sabzi');
  const [avgPlateWeightG, setAvgPlateWeightG] = useState(350);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const todayKey = getTodayDateKey();
  const enrolledPrimary = school?.enrolledPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledPrimary;
  const enrolledUpper = school?.enrolledUpperPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary;
  const totalEnrolled = enrolledPrimary + enrolledUpper;

  const stats = useMemo(() => {
    const todayLogs = logs.filter((l) => l.dateKey === todayKey);
    const primaryServed = todayLogs
      .filter((l) => l.gradeGroup === 'PRIMARY')
      .reduce((acc, l) => acc + l.platesWithFood, 0);
    const upperServed = todayLogs
      .filter((l) => l.gradeGroup === 'UPPER_PRIMARY')
      .reduce((acc, l) => acc + l.platesWithFood, 0);
    const totalServed = primaryServed + upperServed;
    const visionVerified = logs.filter((l) => l.verifiedByVision).length;
    const rate = totalEnrolled > 0 ? Math.min(100, Math.round((totalServed / totalEnrolled) * 100)) : 0;
    return { primaryServed, upperServed, totalServed, visionVerified, rate };
  }, [logs, todayKey, totalEnrolled]);

  const handleAddLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setSubmitting(true);
    try {
      await createAttendanceEntry({
        uid: userUid,
        school,
        gradeGroup,
        studentsDetected,
        platesWithFood,
        emptyPlates,
        mealType: mealType.trim() || 'Mid-Day Meal',
        avgPlateWeightG,
        verifiedByVision: false,
        notes: notes.trim(),
      });
      setShowForm(false);
      setNotes('');
      onNotify('success', `Logged ${platesWithFood} meal plate(s) to attendance.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not save attendance entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAttendanceEntry(id);
      onNotify('info', 'Attendance entry removed.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not delete entry.');
    }
  };

  const handleExportCsv = () => {
    const header = ['Date', 'School', 'GradeGroup', 'StudentsDetected', 'PlatesWithFood', 'EmptyPlates', 'AvgWeightG', 'MealType', 'VisionVerified'];
    const rows = logs.map((l) => [
      l.dateKey,
      `"${l.schoolName.replace(/"/g, '""')}"`,
      l.gradeGroup,
      l.studentsDetected,
      l.platesWithFood,
      l.emptyPlates,
      l.avgPlateWeightG,
      `"${l.mealType.replace(/"/g, '""')}"`,
      l.verifiedByVision ? 'Yes' : 'No',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `poshandrishti-attendance-${todayKey}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const primaryPct = enrolledPrimary > 0 ? Math.min(100, (stats.primaryServed / enrolledPrimary) * 100) : 0;
  const upperPct = enrolledUpper > 0 ? Math.min(100, (stats.upperServed / enrolledUpper) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Automatic Plate-Verified Meal Attendance · {todayKey}
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            Student Plate Attendance Tracker
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setSubView('students')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'students'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Student Plate Records ({studentMeals.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('roster')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'roster'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Enrolled Roster ({roster.length})
            </button>
            <button
              type="button"
              onClick={() => setSubView('batches')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                subView === 'batches'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Class Batches ({logs.length})
            </button>
          </div>
          {subView === 'batches' && logs.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          {subView === 'batches' && (
            <button
              type="button"
              onClick={() => (userUid ? setShowForm((v) => !v) : onRequireSignIn())}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              {showForm ? 'Close Form' : 'Log Serving Batch'}
            </button>
          )}
        </div>
      </div>

      {subView === 'students' ? (
        <StudentPlateCapture
          userUid={userUid}
          school={school}
          records={studentMeals}
          onRequireSignIn={onRequireSignIn}
          onNotify={onNotify}
        />
      ) : subView === 'roster' ? (
        <StudentRosterPanel
          userUid={userUid}
          school={school}
          roster={roster}
          onRequireSignIn={onRequireSignIn}
          onNotify={onNotify}
        />
      ) : (
        <>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-x divide-y lg:divide-y-0 divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Total Enrolled</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {totalEnrolled}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {enrolledPrimary} Primary · {enrolledUpper} Upper
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Filled Plates Today</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-teal-800 mt-0.5">
            {stats.totalServed}
          </div>
          <div className="text-[11px] text-slate-500">Counted with meal visible</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Meal Attendance Rate</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {stats.rate}%
          </div>
          <div className="text-[11px] text-slate-500">Against enrolled roster</div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Vision-Verified Batches</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {stats.visionVerified}
          </div>
          <div className="text-[11px] text-slate-500">Camera plate-detection logs</div>
        </div>
      </div>

      {/* Class Coverage Progress Visualization */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Today&apos;s Plate Coverage by Class Group</h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {stats.totalServed} / {totalEnrolled} students
          </span>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800">Primary (Classes 1–5)</span>
              <span className="font-mono tabular-nums text-slate-600">
                {stats.primaryServed} / {enrolledPrimary} ({Math.round(primaryPct)}%)
              </span>
            </div>
            <div className="h-3 bg-slate-100 rounded-sm overflow-hidden">
              <div
                style={{ width: `${primaryPct}%` }}
                className="h-full bg-teal-700 transition-all duration-300"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800">Upper Primary (Classes 6–8)</span>
              <span className="font-mono tabular-nums text-slate-600">
                {stats.upperServed} / {enrolledUpper} ({Math.round(upperPct)}%)
              </span>
            </div>
            <div className="h-3 bg-slate-100 rounded-sm overflow-hidden">
              <div
                style={{ width: `${upperPct}%` }}
                className="h-full bg-slate-700 transition-all duration-300"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Manual Serving Batch Form */}
      {showForm && (
        <form
          onSubmit={handleAddLog}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
        >
          <h2 className="text-sm font-semibold text-slate-900">Record Manual Serving Batch</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Grade Group</label>
              <select
                value={gradeGroup}
                onChange={(e) => setGradeGroup(e.target.value as GradeGroup)}
                className="w-full text-xs border border-slate-300 rounded-md px-3 py-2 bg-white"
              >
                <option value="PRIMARY">Primary (1–5)</option>
                <option value="UPPER_PRIMARY">Upper Primary (6–8)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Students Detected</label>
              <input
                type="number"
                min={0}
                max={500}
                value={studentsDetected}
                onChange={(e) => setStudentsDetected(Number(e.target.value))}
                className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Plates With Food</label>
              <input
                type="number"
                min={0}
                max={500}
                value={platesWithFood}
                onChange={(e) => setPlatesWithFood(Number(e.target.value))}
                className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Empty Plates</label>
              <input
                type="number"
                min={0}
                max={500}
                value={emptyPlates}
                onChange={(e) => setEmptyPlates(Number(e.target.value))}
                className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Meal Served</label>
              <input
                type="text"
                maxLength={80}
                value={mealType}
                onChange={(e) => setMealType(e.target.value)}
                className="w-full text-xs border border-slate-300 rounded-md px-3 py-2"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Avg Plate Weight (g)</label>
              <input
                type="number"
                min={0}
                max={2000}
                value={avgPlateWeightG}
                onChange={(e) => setAvgPlateWeightG(Number(e.target.value))}
                className="w-full text-xs font-mono border border-slate-300 rounded-md px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Notes</label>
            <input
              type="text"
              maxLength={300}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional serving window or verification note"
              className="w-full text-xs border border-slate-300 rounded-md px-3 py-2"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Save Attendance Batch
            </button>
          </div>
        </form>
      )}

      {/* Attendance Log Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Meal Attendance Log</h2>
          <span className="text-xs text-slate-500 tabular-nums">{logs.length} batches</span>
        </div>

        {!userUid ? (
          <div className="p-10 text-center space-y-3">
            <Users className="w-7 h-7 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">Sign in to store plate-based attendance</h3>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Run a scan using the Student Plate Attendance Line scene in Live Station, then sign in to save automated counts.
            </p>
            <button
              type="button"
              onClick={onRequireSignIn}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer"
            >
              Sign in with Google
            </button>
          </div>
        ) : logs.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Users className="w-7 h-7 text-slate-400 mx-auto" />
            <h3 className="text-sm font-semibold text-slate-900">No attendance logs yet</h3>
            <p className="text-xs text-slate-500">
              Analyze the Student Plate Attendance Line in Live Station or click Log Serving Batch above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Date / Time</th>
                  <th className="py-2.5 px-3 font-medium">Grade</th>
                  <th className="py-2.5 px-3 font-medium">Meal</th>
                  <th className="py-2.5 px-3 font-medium text-right">Students</th>
                  <th className="py-2.5 px-3 font-medium text-right">Filled Plates</th>
                  <th className="py-2.5 px-3 font-medium text-right">Empty</th>
                  <th className="py-2.5 px-3 font-medium text-right">Avg Weight</th>
                  <th className="py-2.5 px-3 font-medium">Source</th>
                  <th className="py-2.5 px-4 font-medium text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 font-mono text-slate-700 whitespace-nowrap">
                      {row.dateKey} · {formatTimestamp(row.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 whitespace-nowrap">
                      {row.gradeGroup === 'PRIMARY' ? 'Primary (1–5)' : 'Upper (6–8)'}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[200px] truncate">
                      {row.mealType}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {row.studentsDetected}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-teal-800">
                      {row.platesWithFood}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.emptyPlates}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {row.avgPlateWeightG} g
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap text-slate-600">
                      {row.verifiedByVision ? 'Vision Verified' : 'Manual Entry'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        aria-label="Delete attendance row"
                        onClick={() => handleDelete(row.id)}
                        className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
        </>
      )}
    </div>
  );
}
