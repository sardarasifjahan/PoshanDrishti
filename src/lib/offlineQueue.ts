import { saveInspectionBundle, upsertTodayStudentMeal } from './firestoreService';
import type {
  GradeGroup,
  SchoolRecord,
  SensorReadings,
  StudentGender,
  StudentMealRecord,
  VisionInspectionResult,
} from '../types/poshan';

const QUEUE_DB = 'poshandrishti_sync_queue_v1';
const QUEUE_STORE = 'pendingOps';

export interface QueuedStudentMealPayload {
  rosterId: string;
  studentName: string;
  rollNumber: string;
  gender: StudentGender;
  age: number;
  className: string;
  section: string;
  gradeGroup: GradeGroup;
  guardianName: string;
  mealItems: string[];
  hasFilledPlate: boolean;
  visionVerified: boolean;
  matchedConfidence: number;
  visionNote: string;
  photoThumbUrl: string;
  dateKey: string;
  notes: string;
}

export interface QueuedInspectionPayload {
  sourceLabel: string;
  mode: 'meal_quality' | 'student_attendance' | 'kitchen_hygiene';
  gradeGroup: GradeGroup;
  sensors: SensorReadings;
  result: VisionInspectionResult;
  dispatchAlert: boolean;
  recipientRole: string;
  recordAttendance: boolean;
  mealType: string;
}

export type QueuedSyncItem =
  | { id: string; kind: 'student_meal'; createdAt: string; payload: QueuedStudentMealPayload }
  | { id: string; kind: 'inspection_bundle'; createdAt: string; payload: QueuedInspectionPayload };

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(QUEUE_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(QUEUE_STORE)) {
        req.result.createObjectStore(QUEUE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open offline sync queue.'));
  });
}

export async function getPendingQueue(): Promise<QueuedSyncItem[]> {
  try {
    const db = await openQueueDb();
    const rows = await new Promise<QueuedSyncItem[]>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readonly');
      const req = tx.objectStore(QUEUE_STORE).getAll();
      req.onsuccess = () => resolve((req.result as QueuedSyncItem[]) || []);
      req.onerror = () => reject(req.error);
    });
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    try {
      const raw = localStorage.getItem(QUEUE_DB);
      return raw ? (JSON.parse(raw) as QueuedSyncItem[]) : [];
    } catch {
      return [];
    }
  }
}

export async function enqueueSyncItem(
  item: Omit<QueuedSyncItem, 'id' | 'createdAt'>
): Promise<QueuedSyncItem> {
  const full = {
    ...item,
    id: `sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
  } as QueuedSyncItem;

  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).put(full);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const current = await getPendingQueue();
    localStorage.setItem(QUEUE_DB, JSON.stringify([...current, full]));
  }
  return full;
}

export async function removeSyncItem(id: string): Promise<void> {
  try {
    const db = await openQueueDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(QUEUE_STORE, 'readwrite');
      tx.objectStore(QUEUE_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    const current = await getPendingQueue();
    localStorage.setItem(QUEUE_DB, JSON.stringify(current.filter((x) => x.id !== id)));
  }
}

let flushInFlight = false;

export async function flushOfflineQueue(
  uid: string,
  school: SchoolRecord | null,
  existingStudentMeals: StudentMealRecord[]
): Promise<{ synced: number; failed: number; remaining: number }> {
  if (flushInFlight || !uid || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    const current = await getPendingQueue();
    return { synced: 0, failed: 0, remaining: current.length };
  }
  flushInFlight = true;
  let synced = 0;
  let failed = 0;
  try {
    const items = await getPendingQueue();
    for (const item of items) {
      try {
        if (item.kind === 'student_meal') {
          await upsertTodayStudentMeal({
            uid,
            school,
            existingRecords: existingStudentMeals,
            data: item.payload,
          });
        } else {
          await saveInspectionBundle({
            uid,
            school,
            ...item.payload,
          });
        }
        await removeSyncItem(item.id);
        synced += 1;
      } catch {
        failed += 1;
      }
    }
    const remaining = (await getPendingQueue()).length;
    return { synced, failed, remaining };
  } finally {
    flushInFlight = false;
  }
}
