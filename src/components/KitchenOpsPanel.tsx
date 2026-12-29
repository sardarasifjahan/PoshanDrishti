import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Minus,
  Package,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { getTodayDateKey } from '../lib/firestoreService';
import {
  buildDefaultWeeklyMenu,
  DEFAULT_HYGIENE_CHECKLIST,
  getTodayMenuDayKey,
  loadLocalHygieneLogs,
  loadLocalRationStock,
  loadLocalRationTxns,
  loadLocalWeeklyMenu,
  MENU_DAYS,
  saveLocalHygieneLogs,
  saveLocalRationStock,
  saveLocalRationTxns,
  saveLocalWeeklyMenu,
  verifyMealAgainstMenu,
  type LocalHygieneEntry,
} from '../lib/menuVerification';
import type {
  AttendanceLogRecord,
  DayOfWeekKey,
  GradeGroup,
  HygieneChecklistItem,
  InspectionRecord,
  RationStockItem,
  RationTransaction,
  SchoolRecord,
  StudentMealRecord,
  WeeklyMenuDay,
  WeeklyMenuPlan,
} from '../types/poshan';

interface KitchenOpsPanelProps {
  school: SchoolRecord | null;
  attendanceLogs: AttendanceLogRecord[];
  studentMeals: StudentMealRecord[];
  inspections: InspectionRecord[];
  onDataChanged: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

export function KitchenOpsPanel({
  school,
  attendanceLogs,
  studentMeals,
  inspections,
  onDataChanged,
  onNotify,
}: KitchenOpsPanelProps) {
  const schoolId = school?.id || 'default';
  const todayKey = getTodayDateKey();
  const todayDay = getTodayMenuDayKey();

  const [subView, setSubView] = useState<'menu' | 'ration' | 'hygiene'>('menu');

  // Weekly menu state
  const [menu, setMenu] = useState<WeeklyMenuPlan>(() => loadLocalWeeklyMenu(schoolId));
  const [editingDay, setEditingDay] = useState<DayOfWeekKey>(todayDay);
  const [testGrade, setTestGrade] = useState<GradeGroup>('PRIMARY');
  const [testItemsInput, setTestItemsInput] = useState('Rice, Yellow Dal');
  const [testWeight, setTestWeight] = useState(320);

  // Ration stock state
  const [stock, setStock] = useState<RationStockItem[]>(() => loadLocalRationStock(schoolId));
  const [txns, setTxns] = useState<RationTransaction[]>(() => loadLocalRationTxns(schoolId));
  const [restockItemId, setRestockItemId] = useState<string>('rice');
  const [restockQty, setRestockQty] = useState<number>(25);
  const [restockNote, setRestockNote] = useState<string>('PDS monthly delivery');

  // Hygiene checklist state
  const [inspectorName, setInspectorName] = useState('Headmaster');
  const [checkItems, setCheckItems] = useState<HygieneChecklistItem[]>(
    DEFAULT_HYGIENE_CHECKLIST.map((i) => ({ ...i }))
  );
  const [hygNotes, setHygNotes] = useState('');
  const [hygPhoto, setHygPhoto] = useState('');
  const [hygLogs, setHygLogs] = useState<LocalHygieneEntry[]>(() => loadLocalHygieneLogs(schoolId));
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setMenu(loadLocalWeeklyMenu(schoolId));
    setStock(loadLocalRationStock(schoolId));
    setTxns(loadLocalRationTxns(schoolId));
    setHygLogs(loadLocalHygieneLogs(schoolId));
  }, [schoolId]);

  const activeDayPlan =
    menu.days.find((d) => d.day === editingDay) || menu.days[0];

  const todayCounts = useMemo(() => {
    const todayAtt = attendanceLogs.filter((l) => l.dateKey === todayKey);
    const primaryBatch = todayAtt
      .filter((l) => l.gradeGroup === 'PRIMARY')
      .reduce((acc, r) => acc + r.platesWithFood, 0);
    const upperBatch = todayAtt
      .filter((l) => l.gradeGroup === 'UPPER_PRIMARY')
      .reduce((acc, r) => acc + r.platesWithFood, 0);

    const todayStu = studentMeals.filter((m) => m.dateKey === todayKey && m.hasFilledPlate);
    const primaryStu = todayStu.filter((m) => m.gradeGroup === 'PRIMARY').length;
    const upperStu = todayStu.filter((m) => m.gradeGroup === 'UPPER_PRIMARY').length;

    const primary = Math.max(primaryBatch, primaryStu);
    const upper = Math.max(upperBatch, upperStu);
    return { primary, upper, total: primary + upper };
  }, [attendanceLogs, studentMeals, todayKey]);

  const latestInspectionCheck = useMemo(() => {
    const latest = inspections[0];
    if (!latest) return null;
    return verifyMealAgainstMenu({
      menu,
      day: todayDay,
      gradeGroup: latest.gradeGroup,
      detectedItems: latest.foodItems,
      plateWeightG: latest.plateWeightG,
      caloriesEstimate: latest.caloriesEstimate,
      proteinEstimateG: latest.proteinEstimateG,
    });
  }, [inspections, menu, todayDay]);

  const quickTestResult = useMemo(() => {
    const items = testItemsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return verifyMealAgainstMenu({
      menu,
      day: editingDay,
      gradeGroup: testGrade,
      detectedItems: items,
      plateWeightG: testWeight,
    });
  }, [menu, editingDay, testGrade, testItemsInput, testWeight]);

  const updateDayField = (day: DayOfWeekKey, patch: Partial<WeeklyMenuDay>) => {
    setMenu((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      days: prev.days.map((d) => (d.day === day ? { ...d, ...patch } : d)),
    }));
  };

  const handleSaveMenu = () => {
    const updated: WeeklyMenuPlan = { ...menu, schoolId, updatedAt: new Date().toISOString() };
    saveLocalWeeklyMenu(updated);
    onDataChanged();
    onNotify('success', `Weekly PM POSHAN menu saved for ${school?.name || 'current school'}.`);
  };

  const handleResetMenu = () => {
    const fresh = buildDefaultWeeklyMenu(schoolId);
    setMenu(fresh);
    saveLocalWeeklyMenu(fresh);
    onNotify('info', 'Reset weekly menu to standard PM POSHAN defaults.');
  };

  const lowStockCount = stock.filter((i) => i.currentQty <= i.minThreshold).length;

  const estimatedDailyDeduction = useMemo(() => {
    const pCount = todayCounts.primary || 0;
    const uCount = todayCounts.upper || 0;
    return stock.map((item) => {
      const qty = Number((pCount * item.perPrimaryStudent + uCount * item.perUpperStudent).toFixed(2));
      return { itemId: item.id, name: item.name, unit: item.unit, qty };
    });
  }, [stock, todayCounts]);

  const handleApplyTodayDeduction = () => {
    if (todayCounts.total <= 0) {
      onNotify('info', 'No meals logged today yet. Record attendance first to auto-deduct ration.');
      return;
    }
    const now = new Date().toISOString();
    const newTxns: RationTransaction[] = [];
    const nextStock = stock.map((item) => {
      const used = Number(
        (
          todayCounts.primary * item.perPrimaryStudent +
          todayCounts.upper * item.perUpperStudent
        ).toFixed(2)
      );
      if (used <= 0) return item;
      const updatedQty = Math.max(0, Number((item.currentQty - used).toFixed(2)));
      newTxns.push({
        id: `txn-${Date.now()}-${item.id}`,
        schoolId,
        itemId: item.id,
        itemName: item.name,
        type: 'DEDUCT',
        qty: used,
        unit: item.unit,
        note: `Auto-deducted for ${todayCounts.total} meal(s) (${todayCounts.primary}P / ${todayCounts.upper}U)`,
        dateKey: todayKey,
        createdAt: now,
      });
      return { ...item, currentQty: updatedQty, lastUpdated: now };
    });
    const mergedTxns = [...newTxns, ...txns].slice(0, 80);
    setStock(nextStock);
    setTxns(mergedTxns);
    saveLocalRationStock(schoolId, nextStock);
    saveLocalRationTxns(schoolId, mergedTxns);
    onDataChanged();
    onNotify('success', `Deducted ration for ${todayCounts.total} meal(s) served today.`);
  };

  const handleRestock = (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isFinite(restockQty) || restockQty <= 0) return;
    const now = new Date().toISOString();
    const target = stock.find((i) => i.id === restockItemId);
    if (!target) return;
    const nextStock = stock.map((i) =>
      i.id === restockItemId
        ? { ...i, currentQty: Number((i.currentQty + restockQty).toFixed(2)), lastUpdated: now }
        : i
    );
    const txn: RationTransaction = {
      id: `txn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      schoolId,
      itemId: target.id,
      itemName: target.name,
      type: 'RESTOCK',
      qty: restockQty,
      unit: target.unit,
      note: restockNote.trim() || 'Stock replenishment',
      dateKey: todayKey,
      createdAt: now,
    };
    const nextTxns = [txn, ...txns].slice(0, 80);
    setStock(nextStock);
    setTxns(nextTxns);
    saveLocalRationStock(schoolId, nextStock);
    saveLocalRationTxns(schoolId, nextTxns);
    setRestockNote('');
    onDataChanged();
    onNotify('success', `Added ${restockQty} ${target.unit} of ${target.name}.`);
  };

  const hygCheckedCount = checkItems.filter((i) => i.checked).length;
  const hygScorePct = Math.round((hygCheckedCount / Math.max(1, checkItems.length)) * 100);

  const handleHygienePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 320 / (img.naturalWidth || 320));
          canvas.width = Math.max(1, Math.round((img.naturalWidth || 320) * scale));
          canvas.height = Math.max(1, Math.round((img.naturalHeight || 240) * scale));
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            setHygPhoto(canvas.toDataURL('image/jpeg', 0.65));
          }
        };
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveHygieneLog = () => {
    const entry: LocalHygieneEntry = {
      id: `hyg-${Date.now()}`,
      schoolId,
      dateKey: todayKey,
      inspectorName: inspectorName.trim() || 'Headmaster',
      items: checkItems.map((i) => ({ ...i })),
      scorePct: hygScorePct,
      notes: hygNotes.trim(),
      photoThumbUrl: hygPhoto,
      createdAt: new Date().toISOString(),
    };
    const next = [entry, ...hygLogs].slice(0, 60);
    setHygLogs(next);
    saveLocalHygieneLogs(schoolId, next);
    setHygNotes('');
    setHygPhoto('');
    onDataChanged();
    onNotify('success', `Daily kitchen hygiene checklist saved (${hygScorePct}%).`);
  };

  const handleDeleteHygLog = (id: string) => {
    const next = hygLogs.filter((l) => l.id !== id);
    setHygLogs(next);
    saveLocalHygieneLogs(schoolId, next);
    onDataChanged();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {school ? `${school.name} · ${school.district}` : 'Govt. Primary School Rampur · Varanasi'}
            <span className="mx-1.5 text-slate-300" aria-hidden="true">·</span>
            <span>Today: {todayDay} ({todayKey})</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            Menu Verification, Ration Stock &amp; Kitchen Hygiene
          </h1>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md shrink-0">
          {(
            [
              { id: 'menu', label: 'Weekly Menu', icon: UtensilsCrossed },
              { id: 'ration', label: lowStockCount > 0 ? `Ration (${lowStockCount} low)` : 'Ration Stock', icon: Package },
              { id: 'hygiene', label: 'Hygiene Log', icon: ClipboardCheck },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                  subView === tab.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-lg divide-x divide-y lg:divide-y-0 divide-slate-200">
        <div className="p-4">
          <div className="text-xs text-slate-500">Scheduled Today ({todayDay})</div>
          <div className="text-sm font-semibold text-slate-900 mt-1 truncate">
            {menu.days.find((d) => d.day === todayDay)?.mealTitle}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {menu.days.find((d) => d.day === todayDay)?.requiredItems.join(', ')}
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Meals Served Today</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-teal-800 mt-0.5">
            {todayCounts.total}
          </div>
          <div className="text-[11px] text-slate-500 tabular-nums">
            {todayCounts.primary} Primary · {todayCounts.upper} Upper
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Low Ration Alerts</div>
          <div className={`text-2xl font-mono font-semibold tabular-nums mt-0.5 ${lowStockCount > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
            {lowStockCount}
          </div>
          <div className="text-[11px] text-slate-500">
            Out of {stock.length} tracked stock items
          </div>
        </div>
        <div className="p-4">
          <div className="text-xs text-slate-500">Latest Hygiene Score</div>
          <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
            {hygLogs[0] ? `${hygLogs[0].scorePct}%` : `${hygScorePct}%`}
          </div>
          <div className="text-[11px] text-slate-500">
            {hygLogs[0] ? `Logged ${hygLogs[0].dateKey}` : 'Current checklist draft'}
          </div>
        </div>
      </div>

      {/* Sub-view 1: Weekly Menu-vs-Served */}
      {subView === 'menu' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Official Mon–Sat PM POSHAN Menu</h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleResetMenu}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
                <button
                  type="button"
                  onClick={handleSaveMenu}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer"
                >
                  <Save className="w-3 h-3" />
                  Save Menu
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md">
              {MENU_DAYS.map((day) => (
                <button
                  key={day}
                  type="button"
                  onClick={() => setEditingDay(day)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                    editingDay === day ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {day}
                  {day === todayDay ? ' *' : ''}
                </button>
              ))}
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Meal Name ({editingDay})</label>
                <input
                  type="text"
                  value={activeDayPlan.mealTitle}
                  onChange={(e) => updateDayField(editingDay, { mealTitle: e.target.value })}
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Required Items (comma separated — e.g. Rice, Dal, Vegetable, Egg)
                </label>
                <input
                  type="text"
                  value={activeDayPlan.requiredItems.join(', ')}
                  onChange={(e) =>
                    updateDayField(editingDay, {
                      requiredItems: e.target.value
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                    })
                  }
                  className="w-full border border-slate-300 rounded-md px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Primary Min kcal</label>
                  <input
                    type="number"
                    value={activeDayPlan.targetCaloriesPrimary}
                    onChange={(e) => updateDayField(editingDay, { targetCaloriesPrimary: Number(e.target.value) })}
                    className="w-full font-mono border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Primary Min Protein (g)</label>
                  <input
                    type="number"
                    value={activeDayPlan.targetProteinPrimaryG}
                    onChange={(e) => updateDayField(editingDay, { targetProteinPrimaryG: Number(e.target.value) })}
                    className="w-full font-mono border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Primary Min Weight (g)</label>
                  <input
                    type="number"
                    value={activeDayPlan.minWeightPrimaryG}
                    onChange={(e) => updateDayField(editingDay, { minWeightPrimaryG: Number(e.target.value) })}
                    className="w-full font-mono border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Upper Min kcal</label>
                  <input
                    type="number"
                    value={activeDayPlan.targetCaloriesUpper}
                    onChange={(e) => updateDayField(editingDay, { targetCaloriesUpper: Number(e.target.value) })}
                    className="w-full font-mono border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Upper Min Protein (g)</label>
                  <input
                    type="number"
                    value={activeDayPlan.targetProteinUpperG}
                    onChange={(e) => updateDayField(editingDay, { targetProteinUpperG: Number(e.target.value) })}
                    className="w-full font-mono border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Upper Min Weight (g)</label>
                  <input
                    type="number"
                    value={activeDayPlan.minWeightUpperG}
                    onChange={(e) => updateDayField(editingDay, { minWeightUpperG: Number(e.target.value) })}
                    className="w-full font-mono border border-slate-300 rounded-md px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Day</th>
                    <th className="py-2 pr-3 font-medium">Menu</th>
                    <th className="py-2 font-medium">Required Items</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {menu.days.map((d) => (
                    <tr key={d.day} className={d.day === todayDay ? 'bg-teal-50/50' : ''}>
                      <td className="py-2 pr-3 font-semibold text-slate-900 whitespace-nowrap">{d.day}</td>
                      <td className="py-2 pr-3 text-slate-700">{d.mealTitle}</td>
                      <td className="py-2 text-slate-500">{d.requiredItems.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="lg:col-span-5 space-y-4">
            {/* Latest live inspection check */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Latest Scan vs. Today&apos;s Menu ({todayDay})</h2>
              {latestInspectionCheck ? (
                <div className="space-y-2">
                  <div className={`flex items-center gap-1.5 font-semibold ${latestInspectionCheck.compliant ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {latestInspectionCheck.compliant ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <AlertTriangle className="w-4 h-4" />
                    )}
                    {latestInspectionCheck.compliant ? 'Compliant with scheduled menu' : 'Menu mismatch / shortfall flagged'}
                  </div>
                  <p className="text-slate-600">
                    <strong>Expected:</strong> {latestInspectionCheck.expectedTitle}
                  </p>
                  <p className="text-slate-600">
                    <strong>Matched:</strong>{' '}
                    {latestInspectionCheck.matchedItems.length > 0
                      ? latestInspectionCheck.matchedItems.join(', ')
                      : 'None'}
                  </p>
                  {latestInspectionCheck.warnings.length > 0 && (
                    <ul className="space-y-1 text-red-700 pt-1">
                      {latestInspectionCheck.warnings.map((w, idx) => (
                        <li key={idx}>• {w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : (
                <p className="text-slate-500">
                  Run a meal inspection in Live Station to automatically verify served items against today&apos;s scheduled menu.
                </p>
              )}
            </div>

            {/* Interactive Menu Compliance Simulator */}
            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">Quick Menu-vs-Served Check ({editingDay})</h2>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={testGrade}
                  onChange={(e) => setTestGrade(e.target.value as GradeGroup)}
                  className="border border-slate-300 rounded px-2.5 py-1.5 bg-white"
                >
                  <option value="PRIMARY">Primary (1–5)</option>
                  <option value="UPPER_PRIMARY">Upper (6–8)</option>
                </select>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={testWeight}
                  onChange={(e) => setTestWeight(Number(e.target.value))}
                  placeholder="Plate weight (g)"
                  className="font-mono border border-slate-300 rounded px-2.5 py-1.5"
                />
              </div>
              <input
                type="text"
                value={testItemsInput}
                onChange={(e) => setTestItemsInput(e.target.value)}
                placeholder="Served items (comma separated)"
                className="w-full border border-slate-300 rounded px-2.5 py-1.5"
              />
              <div className={`p-3 rounded border ${quickTestResult.compliant ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}`}>
                <div className="font-semibold">
                  {quickTestResult.compliant ? 'All required items & portion norms met' : 'Action required'}
                </div>
                {quickTestResult.warnings.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-[11px]">
                    {quickTestResult.warnings.map((w, i) => (
                      <li key={i}>• {w}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Sub-view 2: Ration Stock Tracker */}
      {subView === 'ration' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Grain, Pulses &amp; Fuel Inventory</h2>
                  <p className="text-[11px] text-slate-500">
                    Auto-deduction norms: Primary 100g rice / 20g dal / 5ml oil · Upper 150g rice / 30g dal / 7.5ml oil per child
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleApplyTodayDeduction}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <Minus className="w-3.5 h-3.5" />
                  Apply Today&apos;s Deduction ({todayCounts.total})
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Item</th>
                      <th className="py-2.5 px-3 font-medium text-right">Opening</th>
                      <th className="py-2.5 px-3 font-medium text-right">Current Stock</th>
                      <th className="py-2.5 px-3 font-medium text-right">Est. Today Use</th>
                      <th className="py-2.5 px-3 font-medium text-right">Est. Days Left</th>
                      <th className="py-2.5 px-4 font-medium text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stock.map((item) => {
                      const low = item.currentQty <= item.minThreshold;
                      const estUseToday =
                        estimatedDailyDeduction.find((d) => d.itemId === item.id)?.qty || 0;
                      const enrolledUse =
                        ((school?.enrolledPrimary || 184) * item.perPrimaryStudent) +
                        ((school?.enrolledUpperPrimary || 126) * item.perUpperStudent);
                      const daysLeft = enrolledUse > 0 ? Math.floor(item.currentQty / enrolledUse) : 0;
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-medium text-slate-900">{item.name}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                            {item.openingQty} {item.unit}
                          </td>
                          <td className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold ${low ? 'text-red-700' : 'text-slate-900'}`}>
                            {item.currentQty} {item.unit}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {estUseToday} {item.unit}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                            ~{daysLeft} d
                          </td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap">
                            {low ? (
                              <span className="font-semibold text-red-700">Low Stock</span>
                            ) : (
                              <span className="font-medium text-emerald-700">Adequate</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            <form
              onSubmit={handleRestock}
              className="lg:col-span-4 bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs"
            >
              <h2 className="text-sm font-semibold text-slate-900">Record Restock / Delivery</h2>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Stock Item</label>
                <select
                  value={restockItemId}
                  onChange={(e) => setRestockItemId(e.target.value)}
                  className="w-full border border-slate-300 rounded px-2.5 py-2 bg-white"
                >
                  {stock.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.unit})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Quantity Added</label>
                <input
                  type="number"
                  step="0.1"
                  min={0.1}
                  value={restockQty}
                  onChange={(e) => setRestockQty(Number(e.target.value))}
                  className="w-full font-mono border border-slate-300 rounded px-2.5 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Challan / Note</label>
                <input
                  type="text"
                  value={restockNote}
                  onChange={(e) => setRestockNote(e.target.value)}
                  placeholder="Supplier / FCI receipt number"
                  className="w-full border border-slate-300 rounded px-2.5 py-2"
                />
              </div>
              <button
                type="submit"
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded hover:bg-slate-800 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add to Stock Ledger
              </button>
            </form>
          </div>

          {txns.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Recent Stock Ledger Entries</h2>
                <span className="text-xs text-slate-500 tabular-nums">{txns.length} transactions</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2 px-4 font-medium">Date</th>
                      <th className="py-2 px-3 font-medium">Item</th>
                      <th className="py-2 px-3 font-medium">Type</th>
                      <th className="py-2 px-3 font-medium text-right">Qty</th>
                      <th className="py-2 px-4 font-medium">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {txns.slice(0, 12).map((t) => (
                      <tr key={t.id}>
                        <td className="py-2 px-4 font-mono text-slate-600">{t.dateKey}</td>
                        <td className="py-2 px-3 font-medium text-slate-900">{t.itemName}</td>
                        <td className={`py-2 px-3 font-semibold ${t.type === 'RESTOCK' ? 'text-emerald-700' : 'text-amber-700'}`}>
                          {t.type}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">
                          {t.type === 'DEDUCT' ? '-' : '+'}{t.qty} {t.unit}
                        </td>
                        <td className="py-2 px-4 text-slate-600">{t.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {/* Sub-view 3: Daily Kitchen Hygiene Checklist */}
      {subView === 'hygiene' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Daily Kitchen Cleanliness Checklist</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {hygCheckedCount} of {checkItems.length} standards passed · Score {hygScorePct}%
                </p>
              </div>
              <span className={`text-lg font-mono font-bold tabular-nums ${hygScorePct >= 85 ? 'text-emerald-700' : hygScorePct >= 60 ? 'text-amber-700' : 'text-red-700'}`}>
                {hygScorePct}%
              </span>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {checkItems.map((item) => (
                <label
                  key={item.id}
                  className="flex items-center gap-3 px-3.5 py-2.5 text-xs text-slate-800 hover:bg-slate-50 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={() =>
                      setCheckItems((prev) =>
                        prev.map((c) => (c.id === item.id ? { ...c, checked: !c.checked } : c))
                      )
                    }
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span className={item.checked ? 'text-slate-900' : 'text-slate-600'}>{item.label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Inspector Name / Role</label>
                <input
                  type="text"
                  value={inspectorName}
                  onChange={(e) => setInspectorName(e.target.value)}
                  className="w-full border border-slate-300 rounded px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Kitchen Photo Proof (optional)</label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => photoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 border border-slate-300 rounded bg-white hover:bg-slate-50 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {hygPhoto ? 'Replace Photo' : 'Attach Photo'}
                  </button>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleHygienePhoto}
                    className="hidden"
                  />
                  {hygPhoto && (
                    <img src={hygPhoto} alt="Kitchen proof" className="w-9 h-9 rounded object-cover border border-slate-200" />
                  )}
                </div>
              </div>
            </div>

            <textarea
              rows={2}
              value={hygNotes}
              onChange={(e) => setHygNotes(e.target.value)}
              placeholder="Observations or corrective actions taken today..."
              className="w-full text-xs border border-slate-300 rounded px-3 py-2"
            />

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleSaveHygieneLog}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save Daily Hygiene Log
              </button>
            </div>
          </section>

          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
            <div className="px-5 py-3.5 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Saved Hygiene History</h2>
              <span className="text-xs text-slate-500 tabular-nums">{hygLogs.length} logs</span>
            </div>
            {hygLogs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No hygiene checklists submitted yet. Complete the checklist on the left to start your daily record.
              </div>
            ) : (
              hygLogs.slice(0, 10).map((entry) => (
                <div key={entry.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                  <div className="flex items-start gap-3 min-w-0">
                    {entry.photoThumbUrl && (
                      <img
                        src={entry.photoThumbUrl}
                        alt="Kitchen hygiene"
                        className="w-12 h-12 rounded object-cover border border-slate-200 shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">
                        {entry.dateKey} · <span className={`font-mono ${entry.scorePct >= 85 ? 'text-emerald-700' : 'text-amber-700'}`}>{entry.scorePct}%</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {entry.inspectorName} · {entry.items.filter((i) => i.checked).length}/{entry.items.length} passed
                      </div>
                      {entry.notes && <p className="text-[11px] text-slate-600 mt-1">{entry.notes}</p>}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Delete hygiene entry"
                    onClick={() => handleDeleteHygLog(entry.id)}
                    className="p-1 text-slate-400 hover:text-red-700 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}
