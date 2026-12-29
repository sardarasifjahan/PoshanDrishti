import type {
  DayOfWeekKey,
  GradeGroup,
  HygieneChecklistItem,
  MenuVerificationResult,
  RationStockItem,
  RationTransaction,
  WeeklyMenuDay,
  WeeklyMenuPlan,
} from '../types/poshan';

export const MENU_DAYS: DayOfWeekKey[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const MENU_STORAGE_KEY = 'poshandrishti_weekly_menu_v1';
const RATION_STORAGE_KEY = 'poshandrishti_ration_stock_v1';
const RATION_TXN_STORAGE_KEY = 'poshandrishti_ration_txns_v1';
const HYGIENE_STORAGE_KEY = 'poshandrishti_hygiene_logs_v1';

export function getTodayMenuDayKey(): DayOfWeekKey {
  const d = new Date().getDay(); // 0=Sun..6=Sat
  if (d === 0) return 'Sat';
  return MENU_DAYS[Math.min(5, Math.max(0, d - 1))];
}

export function buildDefaultWeeklyMenu(schoolId = 'default'): WeeklyMenuPlan {
  const days: WeeklyMenuDay[] = [
    {
      day: 'Mon',
      mealTitle: 'Steamed Rice, Yellow Dal & Seasonal Sabzi',
      requiredItems: ['Rice', 'Dal', 'Vegetable'],
      targetCaloriesPrimary: 450,
      targetProteinPrimaryG: 12,
      targetCaloriesUpper: 700,
      targetProteinUpperG: 20,
      minWeightPrimaryG: 250,
      minWeightUpperG: 380,
    },
    {
      day: 'Tue',
      mealTitle: 'Vegetable Khichdi & Curd / Sprouts',
      requiredItems: ['Khichdi', 'Vegetable', 'Curd'],
      targetCaloriesPrimary: 450,
      targetProteinPrimaryG: 12,
      targetCaloriesUpper: 700,
      targetProteinUpperG: 20,
      minWeightPrimaryG: 250,
      minWeightUpperG: 380,
    },
    {
      day: 'Wed',
      mealTitle: 'Roti, Thick Dal & Green Veg Sabzi',
      requiredItems: ['Roti', 'Dal', 'Green Veg'],
      targetCaloriesPrimary: 450,
      targetProteinPrimaryG: 12,
      targetCaloriesUpper: 700,
      targetProteinUpperG: 20,
      minWeightPrimaryG: 250,
      minWeightUpperG: 380,
    },
    {
      day: 'Thu',
      mealTitle: 'Rice, Rajma / Chana Masala & Salad',
      requiredItems: ['Rice', 'Chana', 'Salad'],
      targetCaloriesPrimary: 450,
      targetProteinPrimaryG: 12,
      targetCaloriesUpper: 700,
      targetProteinUpperG: 20,
      minWeightPrimaryG: 250,
      minWeightUpperG: 380,
    },
    {
      day: 'Fri',
      mealTitle: 'Roti, Mix Veg & Boiled Egg / Fruit',
      requiredItems: ['Roti', 'Vegetable', 'Egg'],
      targetCaloriesPrimary: 450,
      targetProteinPrimaryG: 12,
      targetCaloriesUpper: 700,
      targetProteinUpperG: 20,
      minWeightPrimaryG: 250,
      minWeightUpperG: 380,
    },
    {
      day: 'Sat',
      mealTitle: 'Moong Dal Khichdi, Sprouts & Banana',
      requiredItems: ['Khichdi', 'Dal', 'Fruit'],
      targetCaloriesPrimary: 450,
      targetProteinPrimaryG: 12,
      targetCaloriesUpper: 700,
      targetProteinUpperG: 20,
      minWeightPrimaryG: 250,
      minWeightUpperG: 380,
    },
  ];
  return {
    schoolId,
    days,
    updatedAt: new Date().toISOString(),
  };
}

export function loadLocalWeeklyMenu(schoolId = 'default'): WeeklyMenuPlan {
  try {
    const raw = localStorage.getItem(`${MENU_STORAGE_KEY}_${schoolId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as WeeklyMenuPlan;
      if (parsed && Array.isArray(parsed.days) && parsed.days.length === 6) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return buildDefaultWeeklyMenu(schoolId);
}

export function saveLocalWeeklyMenu(plan: WeeklyMenuPlan): void {
  try {
    localStorage.setItem(`${MENU_STORAGE_KEY}_${plan.schoolId}`, JSON.stringify(plan));
  } catch {
    // ignore storage errors
  }
}

const ITEM_SYNONYMS: Record<string, string[]> = {
  rice: ['rice', 'chawal', 'bhat', 'khichdi', 'pulao'],
  dal: ['dal', 'daal', 'lentil', 'sambar', 'moong', 'toor', 'masoor', 'rajma', 'chana'],
  vegetable: ['veg', 'sabzi', 'subzi', 'carrot', 'pea', 'potato', 'aloo', 'gourd', 'spinach', 'palak', 'bhindi', 'tarkari'],
  'green veg': ['green', 'spinach', 'palak', 'saag', 'methi', 'beans', 'pea', 'sabzi', 'veg'],
  roti: ['roti', 'chapati', 'phulka', 'wheat', 'paratha', 'ruti'],
  khichdi: ['khichdi', 'khichuri', 'rice', 'dal'],
  curd: ['curd', 'dahi', 'yogurt', 'raita', 'doi'],
  chana: ['chana', 'rajma', 'chickpea', 'gram', 'bean', 'dal'],
  salad: ['salad', 'cucumber', 'tomato', 'onion', 'carrot'],
  egg: ['egg', 'anda', 'dim', 'banana', 'fruit', 'apple', 'kela'],
  fruit: ['fruit', 'banana', 'kela', 'apple', 'orange', 'guava', 'egg', 'kola'],
};

function matchesExpectedItem(expected: string, detectedList: string[]): boolean {
  const key = expected.trim().toLowerCase();
  const hay = detectedList.map((d) => d.trim().toLowerCase()).join(' | ');
  if (!hay) return false;
  if (hay.includes(key)) return true;
  const syns = ITEM_SYNONYMS[key];
  if (syns) {
    return syns.some((s) => hay.includes(s));
  }
  const tokens = key.split(/\s+/).filter((t) => t.length >= 3);
  return tokens.some((t) => hay.includes(t));
}

export function verifyMealAgainstMenu(params: {
  menu: WeeklyMenuPlan;
  day?: DayOfWeekKey;
  gradeGroup: GradeGroup;
  detectedItems: string[];
  plateWeightG?: number;
  caloriesEstimate?: number;
  proteinEstimateG?: number;
}): MenuVerificationResult {
  const dayKey = params.day || getTodayMenuDayKey();
  const schedule =
    params.menu.days.find((d) => d.day === dayKey) || buildDefaultWeeklyMenu().days[0];
  const isPrimary = params.gradeGroup === 'PRIMARY';
  const minWeight = isPrimary ? schedule.minWeightPrimaryG : schedule.minWeightUpperG;
  const targetCal = isPrimary ? schedule.targetCaloriesPrimary : schedule.targetCaloriesUpper;
  const targetPro = isPrimary ? schedule.targetProteinPrimaryG : schedule.targetProteinUpperG;

  const matchedItems: string[] = [];
  const missingItems: string[] = [];

  for (const req of schedule.requiredItems) {
    if (matchesExpectedItem(req, params.detectedItems)) {
      matchedItems.push(req);
    } else {
      missingItems.push(req);
    }
  }

  const weightShortfallG =
    typeof params.plateWeightG === 'number' && params.plateWeightG > 0 && params.plateWeightG < minWeight
      ? Math.round(minWeight - params.plateWeightG)
      : 0;
  const calorieShortfall =
    typeof params.caloriesEstimate === 'number' &&
    params.caloriesEstimate > 0 &&
    params.caloriesEstimate < targetCal
      ? Math.round(targetCal - params.caloriesEstimate)
      : 0;
  const proteinShortfallG =
    typeof params.proteinEstimateG === 'number' &&
    params.proteinEstimateG > 0 &&
    params.proteinEstimateG < targetPro
      ? Number((targetPro - params.proteinEstimateG).toFixed(1))
      : 0;

  const warnings: string[] = [];
  if (missingItems.length > 0) {
    warnings.push(`Missing from ${dayKey} menu: ${missingItems.join(', ')}`);
  }
  if (weightShortfallG > 0) {
    warnings.push(`Portion weight is ${weightShortfallG} g below norm (${minWeight} g)`);
  }
  if (calorieShortfall > 0) {
    warnings.push(`Energy is ${calorieShortfall} kcal below norm (${targetCal} kcal)`);
  }
  if (proteinShortfallG > 0) {
    warnings.push(`Protein is ${proteinShortfallG} g below norm (${targetPro} g)`);
  }

  return {
    day: dayKey,
    expectedTitle: schedule.mealTitle,
    matchedItems,
    missingItems,
    weightShortfallG,
    calorieShortfall,
    proteinShortfallG,
    compliant: warnings.length === 0,
    warnings,
  };
}

export function buildDefaultRationStock(): RationStockItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'rice',
      name: 'Rice (Fortified)',
      unit: 'kg',
      openingQty: 180,
      currentQty: 142.5,
      minThreshold: 40,
      perPrimaryStudent: 0.1,
      perUpperStudent: 0.15,
      lastUpdated: now,
    },
    {
      id: 'dal',
      name: 'Dal (Pulses / Tur / Moong)',
      unit: 'kg',
      openingQty: 45,
      currentQty: 31.2,
      minThreshold: 12,
      perPrimaryStudent: 0.02,
      perUpperStudent: 0.03,
      lastUpdated: now,
    },
    {
      id: 'oil',
      name: 'Cooking Oil (Fortified)',
      unit: 'L',
      openingQty: 16,
      currentQty: 9.4,
      minThreshold: 4,
      perPrimaryStudent: 0.005,
      perUpperStudent: 0.0075,
      lastUpdated: now,
    },
    {
      id: 'veg',
      name: 'Seasonal Vegetables',
      unit: 'kg',
      openingQty: 60,
      currentQty: 26.0,
      minThreshold: 15,
      perPrimaryStudent: 0.05,
      perUpperStudent: 0.075,
      lastUpdated: now,
    },
    {
      id: 'lpg',
      name: 'Cooking Gas (LPG Cylinders)',
      unit: 'cyl',
      openingQty: 4,
      currentQty: 2.2,
      minThreshold: 1,
      perPrimaryStudent: 0.0025,
      perUpperStudent: 0.0035,
      lastUpdated: now,
    },
  ];
}

export function loadLocalRationStock(schoolId = 'default'): RationStockItem[] {
  try {
    const raw = localStorage.getItem(`${RATION_STORAGE_KEY}_${schoolId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as RationStockItem[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return buildDefaultRationStock();
}

export function saveLocalRationStock(schoolId: string, items: RationStockItem[]): void {
  try {
    localStorage.setItem(`${RATION_STORAGE_KEY}_${schoolId}`, JSON.stringify(items));
  } catch {
    // ignore storage errors
  }
}

export function loadLocalRationTxns(schoolId = 'default'): RationTransaction[] {
  try {
    const raw = localStorage.getItem(`${RATION_TXN_STORAGE_KEY}_${schoolId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as RationTransaction[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function saveLocalRationTxns(schoolId: string, txns: RationTransaction[]): void {
  try {
    localStorage.setItem(`${RATION_TXN_STORAGE_KEY}_${schoolId}`, JSON.stringify(txns.slice(0, 80)));
  } catch {
    // ignore storage errors
  }
}

export const DEFAULT_HYGIENE_CHECKLIST: HygieneChecklistItem[] = [
  { id: 'cap_apron', label: 'Cook & helpers wearing clean headcap and apron', checked: true },
  { id: 'utensils', label: 'Utensils & steel plates washed, dried, and covered', checked: true },
  { id: 'water', label: 'Drinking water container covered and TDS tested', checked: true },
  { id: 'veg_wash', label: 'Vegetables and pulses rinsed thoroughly before cooking', checked: true },
  { id: 'handwash', label: 'Handwash station stocked with soap and running water', checked: true },
  { id: 'waste_bin', label: 'Kitchen waste bin lined and tightly covered', checked: false },
  { id: 'gas_safety', label: 'LPG valve, hose, and ventilation inspected', checked: true },
  { id: 'floor', label: 'Kitchen floor and serving counter sanitized', checked: true },
];

export interface LocalHygieneEntry {
  id: string;
  schoolId: string;
  dateKey: string;
  inspectorName: string;
  items: HygieneChecklistItem[];
  scorePct: number;
  notes: string;
  photoThumbUrl: string;
  createdAt: string;
}

export function loadLocalHygieneLogs(schoolId = 'default'): LocalHygieneEntry[] {
  try {
    const raw = localStorage.getItem(`${HYGIENE_STORAGE_KEY}_${schoolId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalHygieneEntry[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export function saveLocalHygieneLogs(schoolId: string, logs: LocalHygieneEntry[]): void {
  try {
    localStorage.setItem(`${HYGIENE_STORAGE_KEY}_${schoolId}`, JSON.stringify(logs.slice(0, 60)));
  } catch {
    // ignore storage errors
  }
}
