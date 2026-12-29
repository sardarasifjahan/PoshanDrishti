import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, CheckCircle2, Info, ScanSearch } from 'lucide-react';
import { getNutritionNorm } from '../data/presets';
import { getMillis } from '../lib/firestoreService';
import type { GradeGroup, InspectionRecord, SchoolRecord } from '../types/poshan';

interface NutritionAnalyticsProps {
  userUid: string | null;
  school: SchoolRecord | null;
  inspections: InspectionRecord[];
  onRequireSignIn: () => void;
  onGoToStation: () => void;
}

interface DayMacroPoint {
  day: string;
  menuLabel: string;
  mealsLogged: number;
  calories: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  normCalories: number;
  normProteinG: number;
}

// Standard Indian school meal Atwater derivation (protein 4 kcal/g, carbs 4 kcal/g, fat 9 kcal/g).
// Fat share defaults to ~20% of total kcal typical of cooked dal-rice-sabzi with oil tempering.
function deriveMacrosFromCaloriesProtein(calories: number, proteinG: number): { carbsG: number; fatG: number } {
  if (calories <= 0) return { carbsG: 0, fatG: 0 };
  const proteinKcal = proteinG * 4;
  const fatKcal = Math.max(0, Math.min(calories - proteinKcal, calories * 0.2));
  const carbKcal = Math.max(0, calories - proteinKcal - fatKcal);
  return {
    carbsG: Number((carbKcal / 4).toFixed(1)),
    fatG: Number((fatKcal / 9).toFixed(1)),
  };
}

const WEEK_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

// Official PM POSHAN balanced Mon-Sat weekly reference targets (used as norm baseline)
function buildBaselineWeek(gradeGroup: GradeGroup): DayMacroPoint[] {
  const norm = getNutritionNorm(gradeGroup);
  const scale = gradeGroup === 'PRIMARY' ? 1 : 1.52;
  const items = [
    { day: 'Mon', menu: 'Rice, Yellow Dal & Sabzi', cal: 490, pro: 14.5 },
    { day: 'Tue', menu: 'Vegetable Khichdi & Curd', cal: 475, pro: 13.8 },
    { day: 'Wed', menu: 'Roti, Dal & Seasonal Sabzi', cal: 505, pro: 15.2 },
    { day: 'Thu', menu: 'Rice, Rajma / Chana Masala', cal: 520, pro: 17.4 },
    { day: 'Fri', menu: 'Roti, Mix Veg & Boiled Egg / Banana', cal: 515, pro: 16.5 },
    { day: 'Sat', menu: 'Moong Dal Khichdi & Sprouts', cal: 480, pro: 15.0 },
  ];
  return items.map((item) => {
    const calories = Math.round(item.cal * scale);
    const proteinG = Number((item.pro * scale).toFixed(1));
    const { carbsG, fatG } = deriveMacrosFromCaloriesProtein(calories, proteinG);
    return {
      day: item.day,
      menuLabel: item.menu,
      mealsLogged: 1,
      calories,
      proteinG,
      carbsG,
      fatG,
      normCalories: norm.calories,
      normProteinG: norm.proteinG,
    };
  });
}

function getWeekdayShort(ms: number): string {
  const d = new Date(ms).getDay(); // 0=Sun..6=Sat
  if (d === 0) return 'Sat';
  return WEEK_DAYS[Math.min(5, Math.max(0, d - 1))];
}

export function NutritionAnalytics({
  userUid,
  school,
  inspections,
  onRequireSignIn,
  onGoToStation,
}: NutritionAnalyticsProps) {
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>('PRIMARY');
  const norm = getNutritionNorm(gradeGroup);

  const matchingInspections = useMemo(() => {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    return inspections.filter((item) => {
      if (item.gradeGroup !== gradeGroup) return false;
      const ms = getMillis(item.createdAt);
      if (ms > 0 && ms < sevenDaysAgo) return false;
      return item.caloriesEstimate > 0 || item.proteinEstimateG > 0;
    });
  }, [inspections, gradeGroup]);

  const [sourceMode, setSourceMode] = useState<'logged' | 'baseline'>(
    matchingInspections.length > 0 ? 'logged' : 'baseline'
  );

  // Use baseline automatically if user selects logged but has zero records
  const showingLogged = sourceMode === 'logged' && matchingInspections.length > 0;

  const weeklyData: DayMacroPoint[] = useMemo(() => {
    if (!showingLogged) {
      return buildBaselineWeek(gradeGroup);
    }

    const buckets = new Map<string, InspectionRecord[]>();
    for (const day of WEEK_DAYS) {
      buckets.set(day, []);
    }
    for (const rec of matchingInspections) {
      const ms = getMillis(rec.createdAt) || Date.now();
      const key = getWeekdayShort(ms);
      buckets.get(key)?.push(rec);
    }

    return WEEK_DAYS.map((day) => {
      const rows = buckets.get(day) ?? [];
      if (rows.length === 0) {
        return {
          day,
          menuLabel: 'No scan logged',
          mealsLogged: 0,
          calories: 0,
          proteinG: 0,
          carbsG: 0,
          fatG: 0,
          normCalories: norm.calories,
          normProteinG: norm.proteinG,
        };
      }
      const avgCalories = Math.round(
        rows.reduce((sum, r) => sum + r.caloriesEstimate, 0) / rows.length
      );
      const avgProtein = Number(
        (rows.reduce((sum, r) => sum + r.proteinEstimateG, 0) / rows.length).toFixed(1)
      );
      const { carbsG, fatG } = deriveMacrosFromCaloriesProtein(avgCalories, avgProtein);
      const latestItems = rows[0].foodItems.slice(0, 3).join(', ') || rows[0].sourceLabel;
      return {
        day,
        menuLabel: latestItems,
        mealsLogged: rows.length,
        calories: avgCalories,
        proteinG: avgProtein,
        carbsG,
        fatG,
        normCalories: norm.calories,
        normProteinG: norm.proteinG,
      };
    });
  }, [showingLogged, gradeGroup, matchingInspections, norm.calories, norm.proteinG]);

  const activeDays = weeklyData.filter((d) => d.mealsLogged > 0);
  const avgCalories =
    activeDays.length > 0
      ? Math.round(activeDays.reduce((s, d) => s + d.calories, 0) / activeDays.length)
      : 0;
  const avgProteinG =
    activeDays.length > 0
      ? Number((activeDays.reduce((s, d) => s + d.proteinG, 0) / activeDays.length).toFixed(1))
      : 0;
  const avgCarbsG =
    activeDays.length > 0
      ? Number((activeDays.reduce((s, d) => s + d.carbsG, 0) / activeDays.length).toFixed(1))
      : 0;
  const avgFatG =
    activeDays.length > 0
      ? Number((activeDays.reduce((s, d) => s + d.fatG, 0) / activeDays.length).toFixed(1))
      : 0;

  const totalLoggedCount = showingLogged ? matchingInspections.length : 6;
  const daysMeetingNorm = activeDays.filter(
    (d) => d.calories >= norm.calories && d.proteinG >= norm.proteinG
  ).length;
  const compliancePct =
    activeDays.length > 0 ? Math.round((daysMeetingNorm / activeDays.length) * 100) : 0;

  const macroShareData = useMemo(() => {
    const proKcal = Math.max(0, Math.round(avgProteinG * 4));
    const carbKcal = Math.max(0, Math.round(avgCarbsG * 4));
    const fatKcal = Math.max(0, Math.round(avgFatG * 9));
    const total = proKcal + carbKcal + fatKcal || 1;
    return [
      { name: 'Carbohydrates', grams: avgCarbsG, kcal: carbKcal, pct: Math.round((carbKcal / total) * 100), color: '#334155' },
      { name: 'Protein', grams: avgProteinG, kcal: proKcal, pct: Math.round((proKcal / total) * 100), color: '#0f766e' },
      { name: 'Dietary Fat (est.)', grams: avgFatG, kcal: fatKcal, pct: Math.max(0, 100 - Math.round((carbKcal / total) * 100) - Math.round((proKcal / total) * 100)), color: '#d97706' },
    ];
  }, [avgProteinG, avgCarbsG, avgFatG]);

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {school ? `${school.name} · ${school.district}` : 'Govt. Primary School Rampur · Varanasi'}
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span>{norm.label}</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            Weekly Macronutrient Distribution
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Grade Group Filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            {(
              [
                { id: 'PRIMARY', label: 'Primary (1–5)' },
                { id: 'UPPER_PRIMARY', label: 'Upper (6–8)' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setGradeGroup(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  gradeGroup === item.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Data Source Switch */}
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setSourceMode('logged')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                sourceMode === 'logged'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Logged Meals ({matchingInspections.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('baseline')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                sourceMode === 'baseline'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              PM POSHAN Target
            </button>
          </div>
        </div>
      </div>

      {/* Data Provenance Notice when showing Target Baseline */}
      {!showingLogged && (
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2 text-slate-700">
            <Info className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
            <span>
              {sourceMode === 'logged' && matchingInspections.length === 0 ? (
                <>
                  No saved meal logs found for <strong>{norm.label}</strong> in the past 7 days. Showing the official Mon–Sat PM POSHAN nutritional baseline for comparison.
                </>
              ) : (
                <>
                  Viewing the official Mon–Sat PM POSHAN balanced menu baseline for <strong>{norm.label}</strong> (minimum {norm.calories} kcal and {norm.proteinG} g protein per meal).
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!userUid && (
              <button
                type="button"
                onClick={onRequireSignIn}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={onGoToStation}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer whitespace-nowrap"
            >
              <ScanSearch className="w-3.5 h-3.5" />
              Log Meal Scan
            </button>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-x divide-y lg:divide-y-0 divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Avg Daily Energy</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {avgCalories} <span className="text-xs font-normal text-slate-500">kcal</span>
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            Target ≥ {norm.calories} kcal
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Avg Daily Protein</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-teal-800 mt-0.5">
            {avgProteinG.toFixed(1)} <span className="text-xs font-normal text-slate-500">g</span>
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            Target ≥ {norm.proteinG} g
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Avg Daily Carbs (Est.)</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {avgCarbsG.toFixed(1)} <span className="text-xs font-normal text-slate-500">g</span>
          </div>
          <div className="text-[11px] text-slate-500">
            Atwater balance from kcal &amp; protein
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">
            {showingLogged ? 'Logged Meals (7d)' : 'Norm Compliance'}
          </div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {showingLogged ? totalLoggedCount : `${compliancePct}%`}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {compliancePct}% days meet PM POSHAN norm
          </div>
        </div>
      </div>

      {/* Chart 1: Full-width Weekly Calories vs PM POSHAN Norm */}
      <section className="bg-white border border-slate-200 rounded-lg p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Daily Calorie Intake vs. PM POSHAN Minimum
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Average kcal per served plate across Monday to Saturday with dashed {norm.calories} kcal threshold.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums whitespace-nowrap">
            {showingLogged ? 'Source: Firestore meal logs' : 'Source: Official baseline'}
          </span>
        </div>

        <div className="w-full h-[290px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={weeklyData} margin={{ top: 12, right: 16, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="day"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#cbd5e1' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                width={48}
                unit=" "
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderColor: '#cbd5e1',
                  borderRadius: '6px',
                  fontSize: '12px',
                }}
                formatter={(value, name) => {
                  const num = Number(value ?? 0);
                  if (name === 'Calories (kcal)') return [`${num} kcal`, name];
                  if (name === 'PM POSHAN Norm') return [`${num} kcal`, name];
                  return [`${num}`, name];
                }}
                labelFormatter={(label) => {
                  const point = weeklyData.find((d) => d.day === label);
                  return point ? `${label} — ${point.menuLabel}` : String(label);
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
              <ReferenceLine
                y={norm.calories}
                stroke="#b91c1c"
                strokeDasharray="5 4"
                strokeWidth={1.5}
              />
              <Bar
                dataKey="calories"
                name="Calories (kcal)"
                fill="#0f766e"
                radius={[3, 3, 0, 0]}
                maxBarSize={48}
              />
              <Line
                type="monotone"
                dataKey="normCalories"
                name="PM POSHAN Norm"
                stroke="#b91c1c"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* Charts 2 & 3: Protein vs Carbs + Macronutrient Share Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Protein vs Carbohydrates */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Protein &amp; Carbohydrates by Day (grams)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Compares protein (g) and estimated carbohydrates (g) per served plate against the {norm.proteinG} g protein norm.
            </p>
          </div>
          <div className="w-full h-[270px] mt-auto">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklyData} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="day"
                  tick={{ fontSize: 12, fill: '#475569' }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name) => [`${Number(value ?? 0).toFixed(1)} g`, name]}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <ReferenceLine
                  y={norm.proteinG}
                  stroke="#0f766e"
                  strokeDasharray="4 4"
                  strokeWidth={1.25}
                />
                <Bar
                  dataKey="carbsG"
                  name="Carbohydrates (g)"
                  fill="#334155"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={32}
                />
                <Bar
                  dataKey="proteinG"
                  name="Protein (g)"
                  fill="#0f766e"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={32}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: Macronutrient Energy Share Donut */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg p-5 flex flex-col">
          <div className="mb-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Energy Share by Macronutrient
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Weekly calorie proportion using standard Atwater energy factors.
            </p>
          </div>

          <div className="relative w-full h-[210px] my-auto">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={macroShareData}
                  dataKey="kcal"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={58}
                  outerRadius={86}
                  paddingAngle={2}
                >
                  {macroShareData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} stroke="#ffffff" strokeWidth={2} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#ffffff',
                    borderColor: '#cbd5e1',
                    borderRadius: '6px',
                    fontSize: '12px',
                  }}
                  formatter={(value, name, props) => {
                    const grams = (props?.payload as { grams?: number } | undefined)?.grams ?? 0;
                    const pct = (props?.payload as { pct?: number } | undefined)?.pct ?? 0;
                    return [`${Number(value ?? 0)} kcal · ${grams} g (${pct}%)`, name];
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className="text-xl font-mono font-semibold tabular-nums text-slate-900">
                {avgCalories}
              </span>
              <span className="text-[11px] text-slate-500">avg kcal / meal</span>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-100 space-y-2 text-xs">
            {macroShareData.map((entry) => (
              <div key={entry.name} className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-slate-700">
                  <span
                    style={{ backgroundColor: entry.color }}
                    className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                    aria-hidden="true"
                  />
                  <span>{entry.name}</span>
                </div>
                <div className="font-mono tabular-nums text-slate-900">
                  {entry.grams.toFixed(1)} g
                  <span className="text-slate-400 mx-1.5">·</span>
                  {entry.pct}%
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Daily Breakdown Table */}
      <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900">Weekly Meal Macronutrient Ledger</h2>
          <span className="text-xs text-slate-500">
            {showingLogged ? 'Aggregated from saved scans' : 'Official Mon–Sat reference'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-5 font-medium">Day</th>
                <th className="py-2.5 px-3 font-medium">Menu / Detected Items</th>
                <th className="py-2.5 px-3 font-medium text-right">Meals</th>
                <th className="py-2.5 px-3 font-medium text-right">Calories</th>
                <th className="py-2.5 px-3 font-medium text-right">Protein</th>
                <th className="py-2.5 px-3 font-medium text-right">Est. Carbs</th>
                <th className="py-2.5 px-5 font-medium text-right">Norm Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {weeklyData.map((row) => {
                const meetsNorm =
                  row.mealsLogged > 0 &&
                  row.calories >= norm.calories &&
                  row.proteinG >= norm.proteinG;
                return (
                  <tr key={row.day} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-5 font-semibold text-slate-900 whitespace-nowrap">
                      {row.day}
                    </td>
                    <td className="py-2.5 px-3 text-slate-700 max-w-[260px] truncate">
                      {row.menuLabel}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.mealsLogged}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900">
                      {row.mealsLogged > 0 ? `${row.calories} kcal` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-teal-800">
                      {row.mealsLogged > 0 ? `${row.proteinG.toFixed(1)} g` : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                      {row.mealsLogged > 0 ? `${row.carbsG.toFixed(1)} g` : '—'}
                    </td>
                    <td className="py-2.5 px-5 text-right whitespace-nowrap">
                      {row.mealsLogged === 0 ? (
                        <span className="text-slate-400">No log</span>
                      ) : meetsNorm ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Meets Norm
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 font-medium text-amber-700">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Below Norm
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
