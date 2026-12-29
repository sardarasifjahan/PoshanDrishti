import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Building2,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  ShieldCheck,
  UserCog,
} from 'lucide-react';
import { DEFAULT_SCHOOL_DRAFT } from '../data/presets';
import { exportComplianceExcel, exportCompliancePdf } from '../lib/exportUtils';
import { createAdditionalSchool, getTodayDateKey } from '../lib/firestoreService';
import { loadLocalHygieneLogs, loadLocalRationStock } from '../lib/menuVerification';
import type {
  AlertRecord,
  AttendanceLogRecord,
  ExportPeriod,
  InspectionRecord,
  SchoolRecord,
  StudentMealRecord,
  WorkspaceRole,
} from '../types/poshan';

interface DistrictPanelProps {
  userUid: string | null;
  role: WorkspaceRole;
  onChangeRole: (role: WorkspaceRole) => void;
  activeSchool: SchoolRecord | null;
  schools: SchoolRecord[];
  onSelectSchool: (schoolId: string) => void;
  inspections: InspectionRecord[];
  attendanceLogs: AttendanceLogRecord[];
  studentMeals: StudentMealRecord[];
  alerts: AlertRecord[];
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const ROLE_META: Record<
  WorkspaceRole,
  { label: string; scope: string; focus: string }
> = {
  helper: {
    label: 'Helper / Cook',
    scope: 'Serving & Hygiene',
    focus: 'Run daily plate scans, check camera framing, complete kitchen cleanliness checklist, and serve today’s scheduled menu.',
  },
  headmaster: {
    label: 'Headmaster',
    scope: 'School Compliance',
    focus: 'Monitor enrolled student attendance, review ration stock shortages, verify menu compliance, and download daily/monthly registers.',
  },
  district_officer: {
    label: 'Block / District Officer',
    scope: 'Multi-School Oversight',
    focus: 'Compare meal quality, hygiene, attendance %, and unresolved critical alerts across all schools in the block or district.',
  },
};

export function DistrictPanel({
  userUid,
  role,
  onChangeRole,
  activeSchool,
  schools,
  onSelectSchool,
  inspections,
  attendanceLogs,
  studentMeals,
  alerts,
  onRequireSignIn,
  onNotify,
}: DistrictPanelProps) {
  const [exportPeriod, setExportPeriod] = useState<ExportPeriod>('weekly');
  const [searchDistrict, setSearchDistrict] = useState('');
  const [showAddSchool, setShowAddSchool] = useState(false);

  const [newSchoolName, setNewSchoolName] = useState('');
  const [newSchoolCode, setNewSchoolCode] = useState('');
  const [newDistrict, setNewDistrict] = useState(activeSchool?.district || 'Varanasi');
  const [newBlock, setNewBlock] = useState(activeSchool?.block || 'Kashi Vidyapeeth');
  const [newEnrolledP, setNewEnrolledP] = useState(140);
  const [newEnrolledU, setNewEnrolledU] = useState(95);
  const [newDeviceId, setNewDeviceId] = useState('PD-NODE-002');
  const [savingSchool, setSavingSchool] = useState(false);

  const todayKey = getTodayDateKey();

  const schoolList: SchoolRecord[] = useMemo(() => {
    if (schools.length > 0) return schools;
    return [
      {
        id: activeSchool?.id || DEFAULT_SCHOOL_DRAFT.id,
        schoolCode: activeSchool?.schoolCode || DEFAULT_SCHOOL_DRAFT.schoolCode,
        name: activeSchool?.name || DEFAULT_SCHOOL_DRAFT.name,
        district: activeSchool?.district || DEFAULT_SCHOOL_DRAFT.district,
        block: activeSchool?.block || DEFAULT_SCHOOL_DRAFT.block,
        enrolledPrimary: activeSchool?.enrolledPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
        enrolledUpperPrimary:
          activeSchool?.enrolledUpperPrimary ?? DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
        deviceId: activeSchool?.deviceId || DEFAULT_SCHOOL_DRAFT.deviceId,
        ownerId: activeSchool?.ownerId || 'local',
      },
    ];
  }, [schools, activeSchool]);

  const rows = useMemo(() => {
    const q = searchDistrict.trim().toLowerCase();
    return schoolList
      .filter((s) =>
        !q
          ? true
          : s.name.toLowerCase().includes(q) ||
            s.district.toLowerCase().includes(q) ||
            s.block.toLowerCase().includes(q) ||
            s.schoolCode.toLowerCase().includes(q)
      )
      .map((s) => {
        const sInsp = inspections.filter((i) => i.schoolId === s.id);
        const sAtt = attendanceLogs.filter((a) => a.schoolId === s.id && a.dateKey === todayKey);
        const sAlerts = alerts.filter((a) => a.schoolId === s.id && a.status !== 'RESOLVED');
        const enrolled = s.enrolledPrimary + s.enrolledUpperPrimary;
        const servedToday = sAtt.reduce((sum, r) => sum + r.platesWithFood, 0);
        const attendancePct = enrolled > 0 ? Math.min(100, Math.round((servedToday / enrolled) * 100)) : 0;
        const avgQuality =
          sInsp.length > 0
            ? Math.round(sInsp.reduce((sum, r) => sum + r.overallScore, 0) / sInsp.length)
            : 0;
        const avgHygiene =
          sInsp.length > 0
            ? Math.round(sInsp.reduce((sum, r) => sum + r.hygieneScore, 0) / sInsp.length)
            : 0;
        const criticalAlerts = sAlerts.filter((a) => a.severity === 'CRITICAL').length;
        return {
          school: s,
          enrolled,
          servedToday,
          attendancePct,
          avgQuality,
          avgHygiene,
          openAlerts: sAlerts.length,
          criticalAlerts,
          inspectionsCount: sInsp.length,
        };
      });
  }, [schoolList, searchDistrict, inspections, attendanceLogs, alerts, todayKey]);

  const chartData = rows.map((r) => ({
    name: r.school.name.replace(/^Govt\.\s*(Primary|Upper Primary)?\s*School\s*/i, '').slice(0, 16) || r.school.schoolCode,
    Quality: r.avgQuality,
    Hygiene: r.avgHygiene,
    Attendance: r.attendancePct,
  }));

  const totals = useMemo(() => {
    const enrolled = rows.reduce((s, r) => s + r.enrolled, 0);
    const served = rows.reduce((s, r) => s + r.servedToday, 0);
    const openAlerts = rows.reduce((s, r) => s + r.openAlerts, 0);
    const withScores = rows.filter((r) => r.avgQuality > 0);
    const avgQuality =
      withScores.length > 0
        ? Math.round(withScores.reduce((s, r) => s + r.avgQuality, 0) / withScores.length)
        : 0;
    return { enrolled, served, openAlerts, avgQuality };
  }, [rows]);

  const handleExport = (format: 'pdf' | 'excel') => {
    const schoolId = activeSchool?.id || 'default';
    const payload = {
      period: exportPeriod,
      school: activeSchool,
      schools: schoolList,
      inspections,
      attendanceLogs,
      studentMeals,
      alerts,
      rationStock: loadLocalRationStock(schoolId),
      hygieneLogs: loadLocalHygieneLogs(schoolId),
    };
    try {
      const file = format === 'pdf' ? exportCompliancePdf(payload) : exportComplianceExcel(payload);
      onNotify('success', `Downloaded ${file}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  const handleCreateSchool = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    if (newSchoolName.trim().length < 2 || newSchoolCode.trim().length < 2) {
      onNotify('error', 'Enter a valid school name and UDISE code.');
      return;
    }
    setSavingSchool(true);
    try {
      const created = await createAdditionalSchool(userUid, {
        name: newSchoolName.trim(),
        schoolCode: newSchoolCode.trim(),
        district: newDistrict.trim() || 'Varanasi',
        block: newBlock.trim() || 'Central',
        enrolledPrimary: newEnrolledP,
        enrolledUpperPrimary: newEnrolledU,
        deviceId: newDeviceId.trim() || `PD-${Date.now().toString().slice(-5)}`,
      });
      onSelectSchool(created.id);
      setNewSchoolName('');
      setNewSchoolCode('');
      setShowAddSchool(false);
      onNotify('success', `Added school: ${created.name}`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Could not add school.');
    } finally {
      setSavingSchool(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Role-Based Access &amp; Multi-School Oversight · {schoolList.length} school(s)
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            District Dashboard &amp; Compliance Exports
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md" role="group" aria-label="Workspace role">
            {(['helper', 'headmaster', 'district_officer'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => onChangeRole(r)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  role === r ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {ROLE_META[r].label}
              </button>
            ))}
          </div>
          {role !== 'helper' && (
            <button
              type="button"
              onClick={() => (userUid ? setShowAddSchool((v) => !v) : onRequireSignIn())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Add School
            </button>
          )}
        </div>
      </div>

      {/* Role Context Strip */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-start gap-2.5">
          <UserCog className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-900">{ROLE_META[role].label} View</span>
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span className="text-slate-500">{ROLE_META[role].scope}</span>
            <p className="text-slate-600 mt-0.5">{ROLE_META[role].focus}</p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 whitespace-nowrap shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
          Cloud permissions enforced by account role
        </span>
      </div>

      {/* One-Tap Compliance Exports (PDF / Excel) */}
      <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Download className="w-4 h-4 text-teal-700" />
            One-Tap PM POSHAN Compliance Registers (PDF / Excel)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Generates printable registers with Attendance, Student Records, Meal Audits, Ration Stock, Kitchen Hygiene, and Alerts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            {(['daily', 'weekly', 'monthly'] as const).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setExportPeriod(p)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors cursor-pointer capitalize ${
                  exportPeriod === p ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => handleExport('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" />
            Download PDF
          </button>
          <button
            type="button"
            onClick={() => handleExport('excel')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 border border-teal-300 rounded-md hover:bg-teal-100 cursor-pointer whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Download Excel
          </button>
        </div>
      </section>

      {/* Add School Form */}
      {showAddSchool && (
        <form
          onSubmit={handleCreateSchool}
          className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs"
        >
          <h2 className="text-sm font-semibold text-slate-900">Register Additional School in District</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              required
              type="text"
              value={newSchoolName}
              onChange={(e) => setNewSchoolName(e.target.value)}
              placeholder="School Name (e.g. UPS Shivpur)"
              className="border border-slate-300 rounded px-3 py-2"
            />
            <input
              required
              type="text"
              value={newSchoolCode}
              onChange={(e) => setNewSchoolCode(e.target.value)}
              placeholder="UDISE Code (e.g. UDISE-09120401109)"
              className="font-mono border border-slate-300 rounded px-3 py-2"
            />
            <input
              type="text"
              value={newDeviceId}
              onChange={(e) => setNewDeviceId(e.target.value)}
              placeholder="Edge Device ID"
              className="font-mono border border-slate-300 rounded px-3 py-2"
            />
            <input
              type="text"
              value={newDistrict}
              onChange={(e) => setNewDistrict(e.target.value)}
              placeholder="District"
              className="border border-slate-300 rounded px-3 py-2"
            />
            <input
              type="text"
              value={newBlock}
              onChange={(e) => setNewBlock(e.target.value)}
              placeholder="Block"
              className="border border-slate-300 rounded px-3 py-2"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={0}
                value={newEnrolledP}
                onChange={(e) => setNewEnrolledP(Number(e.target.value))}
                placeholder="Primary"
                className="font-mono border border-slate-300 rounded px-2.5 py-2"
              />
              <input
                type="number"
                min={0}
                value={newEnrolledU}
                onChange={(e) => setNewEnrolledU(Number(e.target.value))}
                placeholder="Upper"
                className="font-mono border border-slate-300 rounded px-2.5 py-2"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowAddSchool(false)}
              className="px-3 py-1.5 border border-slate-300 rounded bg-white cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingSchool}
              className="px-4 py-1.5 font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 disabled:opacity-60 cursor-pointer"
            >
              {savingSchool ? 'Saving...' : 'Save School'}
            </button>
          </div>
        </form>
      )}

      {/* District KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-x divide-y lg:divide-y-0 divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Schools Monitored</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {rows.length}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Meals Served / Enrolled Today</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-teal-800 mt-0.5">
            {totals.served} <span className="text-xs font-normal text-slate-500">/ {totals.enrolled}</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Avg Meal Quality Score</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {totals.avgQuality}<span className="text-xs font-normal text-slate-500">/100</span>
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Unresolved Alerts</div>
          <div className={`text-2xl font-mono font-semibold tabular-nums mt-0.5 ${totals.openAlerts > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {totals.openAlerts}
          </div>
        </div>
      </div>

      {/* Multi-School Comparison Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900 inline-flex items-center gap-2">
            <Building2 className="w-4 h-4 text-teal-700" />
            School Comparison Matrix
          </h2>
          <input
            type="text"
            value={searchDistrict}
            onChange={(e) => setSearchDistrict(e.target.value)}
            placeholder="Filter by school, district, or block..."
            className="text-xs border border-slate-300 rounded px-3 py-1.5 w-full sm:w-64"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-4 font-medium">School</th>
                <th className="py-2.5 px-3 font-medium">District / Block</th>
                <th className="py-2.5 px-3 font-medium text-right">Served / Enrolled</th>
                <th className="py-2.5 px-3 font-medium text-right">Attendance</th>
                <th className="py-2.5 px-3 font-medium text-right">Quality</th>
                <th className="py-2.5 px-3 font-medium text-right">Hygiene</th>
                <th className="py-2.5 px-3 font-medium text-right">Open Alerts</th>
                <th className="py-2.5 px-4 font-medium text-right">Workspace</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => {
                const isActive = activeSchool?.id === r.school.id;
                return (
                  <tr key={r.school.id} className={isActive ? 'bg-teal-50/40' : 'hover:bg-slate-50/70'}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{r.school.name}</div>
                      <div className="text-[11px] font-mono text-slate-500">{r.school.schoolCode}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">
                      {r.school.district} · {r.school.block}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {r.servedToday} / {r.enrolled}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-medium text-teal-800">
                      {r.attendancePct}%
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {r.avgQuality > 0 ? `${r.avgQuality}/100` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                      {r.avgHygiene > 0 ? `${r.avgHygiene}/100` : '—'}
                    </td>
                    <td className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${r.criticalAlerts > 0 ? 'text-red-700' : r.openAlerts > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {r.openAlerts}
                      {r.criticalAlerts > 0 ? ` (${r.criticalAlerts} crit)` : ''}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onSelectSchool(r.school.id)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium border cursor-pointer ${
                          isActive
                            ? 'bg-teal-700 text-white border-teal-700'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {isActive ? 'Active' : 'Switch'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Comparison Chart */}
      {chartData.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">
            Cross-School Quality, Hygiene &amp; Attendance (%)
          </h2>
          <div className="w-full h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} axisLine={{ stroke: '#cbd5e1' }} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} width={36} />
                <Tooltip contentStyle={{ backgroundColor: '#fff', borderColor: '#cbd5e1', borderRadius: '6px', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="Quality" fill="#0f766e" radius={[3, 3, 0, 0]} maxBarSize={32} />
                <Bar dataKey="Hygiene" fill="#334155" radius={[3, 3, 0, 0]} maxBarSize={32} />
                <Bar dataKey="Attendance" fill="#d97706" radius={[3, 3, 0, 0]} maxBarSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      )}
    </div>
  );
}
