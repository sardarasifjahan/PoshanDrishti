import type {
  LocalFaceSample,
  LocalFaceStudentMeta,
  LocalMealClass,
  LocalMealSample,
  LocalSchoolMeta,
  LocalTrainingBundle,
} from '../types/poshan';

const DB_NAME = 'poshandrishti_local_ml_v1';
const DB_VERSION = 1;

const STORE_FACES = 'faceSamples';
const STORE_MEAL_CLASSES = 'mealClasses';
const STORE_MEAL_SAMPLES = 'mealSamples';

const DEFAULT_MEAL_CLASSES: Array<Omit<LocalMealClass, 'createdAt'>> = [
  { id: 'cls-balanced-filled', label: 'Filled Balanced Plate', isFilledPlate: true, status: 'PASS' },
  { id: 'cls-poor-meal', label: 'Watery / Poor Meal', isFilledPlate: true, status: 'WARNING' },
  { id: 'cls-empty-plate', label: 'Empty Plate', isFilledPlate: false, status: 'WARNING' },
  { id: 'cls-hygiene-risk', label: 'Hygiene Issue', isFilledPlate: false, status: 'CRITICAL' },
];

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_FACES)) {
        db.createObjectStore(STORE_FACES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEAL_CLASSES)) {
        db.createObjectStore(STORE_MEAL_CLASSES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEAL_SAMPLES)) {
        db.createObjectStore(STORE_MEAL_SAMPLES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open local model database.'));
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error || new Error(`Failed reading ${storeName}.`));
    });
  } catch {
    try {
      const raw = localStorage.getItem(`${DB_NAME}:${storeName}`);
      return raw ? (JSON.parse(raw) as T[]) : [];
    } catch {
      return [];
    }
  }
}

async function putItem<T extends { id: string }>(storeName: string, item: T): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Failed saving to ${storeName}.`));
    });
  } catch {
    const current = await getAll<T>(storeName);
    const next = [...current.filter((x) => x.id !== item.id), item];
    localStorage.setItem(`${DB_NAME}:${storeName}`, JSON.stringify(next));
  }
}

async function deleteItem(storeName: string, id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Failed deleting from ${storeName}.`));
    });
  } catch {
    const current = await getAll<{ id: string }>(storeName);
    const next = current.filter((x) => x.id !== id);
    localStorage.setItem(`${DB_NAME}:${storeName}`, JSON.stringify(next));
  }
}

export async function loadFaceSamples(): Promise<LocalFaceSample[]> {
  const rows = await getAll<LocalFaceSample>(STORE_FACES);
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveFaceSample(sample: LocalFaceSample): Promise<void> {
  await putItem(STORE_FACES, sample);
}

export async function deleteFaceSample(id: string): Promise<void> {
  await deleteItem(STORE_FACES, id);
}

export async function loadMealClasses(): Promise<LocalMealClass[]> {
  const existing = await getAll<LocalMealClass>(STORE_MEAL_CLASSES);
  if (existing.length > 0) {
    return existing.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  const now = new Date().toISOString();
  const seeded: LocalMealClass[] = DEFAULT_MEAL_CLASSES.map((c, idx) => ({
    ...c,
    createdAt: new Date(Date.now() + idx).toISOString() || now,
  }));
  for (const cls of seeded) {
    await putItem(STORE_MEAL_CLASSES, cls);
  }
  return seeded;
}

export async function saveMealClass(cls: LocalMealClass): Promise<void> {
  await putItem(STORE_MEAL_CLASSES, cls);
}

export async function deleteMealClass(id: string): Promise<void> {
  await deleteItem(STORE_MEAL_CLASSES, id);
  const samples = await loadMealSamples();
  for (const sample of samples.filter((s) => s.classId === id)) {
    await deleteItem(STORE_MEAL_SAMPLES, sample.id);
  }
}

export async function loadMealSamples(): Promise<LocalMealSample[]> {
  const rows = await getAll<LocalMealSample>(STORE_MEAL_SAMPLES);
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function saveMealSample(sample: LocalMealSample): Promise<void> {
  await putItem(STORE_MEAL_SAMPLES, sample);
}

export async function deleteMealSample(id: string): Promise<void> {
  await deleteItem(STORE_MEAL_SAMPLES, id);
}

export async function updateFaceSampleMetadataForRoster(
  rosterId: string,
  studentName: string,
  rollNumber: string,
  studentMeta?: LocalFaceStudentMeta
): Promise<number> {
  const all = await loadFaceSamples();
  let updated = 0;
  for (const s of all) {
    if (s.rosterId === rosterId) {
      await putItem(STORE_FACES, {
        ...s,
        studentName,
        rollNumber,
        studentMeta: studentMeta ? { ...s.studentMeta, ...studentMeta } : s.studentMeta,
      });
      updated += 1;
    }
  }
  return updated;
}

export async function exportLocalTrainingBundle(
  schoolMeta?: LocalSchoolMeta
): Promise<LocalTrainingBundle> {
  const [faceSamples, mealClasses, mealSamples] = await Promise.all([
    loadFaceSamples(),
    loadMealClasses(),
    loadMealSamples(),
  ]);
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    schoolMeta,
    faceSamples,
    mealClasses,
    mealSamples,
  };
}

export async function importLocalTrainingBundle(bundle: LocalTrainingBundle): Promise<{
  faces: number;
  classes: number;
  meals: number;
  schoolMeta?: LocalSchoolMeta;
}> {
  if (!bundle || typeof bundle !== 'object') {
    throw new Error('Invalid training bundle JSON.');
  }
  const faces = Array.isArray(bundle.faceSamples) ? bundle.faceSamples : [];
  const classes = Array.isArray(bundle.mealClasses) ? bundle.mealClasses : [];
  const meals = Array.isArray(bundle.mealSamples) ? bundle.mealSamples : [];

  for (const f of faces) {
    if (f && f.id && f.rosterId && Array.isArray(f.descriptor) && f.descriptor.length === 128) {
      await putItem(STORE_FACES, f);
    }
  }
  for (const c of classes) {
    if (c && c.id && c.label) {
      await putItem(STORE_MEAL_CLASSES, c);
    }
  }
  for (const m of meals) {
    if (m && m.id && m.classId && Array.isArray(m.vector) && m.vector.length > 0) {
      await putItem(STORE_MEAL_SAMPLES, m);
    }
  }
  return {
    faces: faces.length,
    classes: classes.length,
    meals: meals.length,
    schoolMeta: bundle.schoolMeta,
  };
}
