import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
  onSnapshot,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from './firebase';
import { DEFAULT_SCHOOL_DRAFT } from '../data/presets';
import type {
  AlertCategory,
  AlertRecord,
  AlertSeverity,
  AttendanceLogRecord,
  GradeGroup,
  InspectionMode,
  InspectionRecord,
  SchoolRecord,
  SensorReadings,
  StudentGender,
  StudentMealRecord,
  StudentRosterRecord,
  VisionInspectionResult,
} from '../types/poshan';

function cleanId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 120) || 'default-id';
}

function clampStr(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

function clampNum(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, val));
}

function clampInt(val: number, min: number, max: number): number {
  return Math.round(clampNum(val, min, max));
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return cleanId(`${prefix}-${Date.now()}-${rand}`);
}

export function getTodayDateKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getUserDefaultSchoolId(uid: string): string {
  return cleanId(`gps-${uid.slice(0, 10)}`);
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userId = cleanId(user.uid);
  const path = `users/${userId}`;
  try {
    const ref = doc(db, 'users', userId);
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: userId,
        displayName: clampStr(user.displayName || 'School Officer', 100),
        email: clampStr(user.email || 'officer@school.gov.in', 160),
        role: 'school_operator',
        schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
        district: DEFAULT_SCHOOL_DRAFT.district,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeSchool(
  uid: string,
  onData: (school: SchoolRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'schools';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(5));
  return onSnapshot(
    q,
    (snapshot) => {
      if (snapshot.empty) {
        onData(null);
        return;
      }
      const d = snapshot.docs[0];
      onData({ id: d.id, ...(d.data() as Omit<SchoolRecord, 'id'>) });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeSchools(
  uid: string,
  isAdmin: boolean,
  onData: (schools: SchoolRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'schools';
  const q = isAdmin
    ? query(collection(db, path), limit(40))
    : query(collection(db, path), where('ownerId', '==', uid), limit(20));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: SchoolRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<SchoolRecord, 'id'>),
      }));
      rows.sort((a, b) => a.name.localeCompare(b.name));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function createAdditionalSchool(
  uid: string,
  input: {
    name: string;
    schoolCode: string;
    district: string;
    block: string;
    enrolledPrimary: number;
    enrolledUpperPrimary: number;
    deviceId: string;
  }
): Promise<SchoolRecord> {
  const schoolId = makeDocId('sch');
  const path = `schools/${schoolId}`;
  try {
    const payload = {
      schoolCode: cleanId(input.schoolCode).slice(0, 40),
      name: clampStr(input.name, 140),
      district: clampStr(input.district, 80),
      block: clampStr(input.block, 80),
      enrolledPrimary: clampInt(input.enrolledPrimary, 0, 5000),
      enrolledUpperPrimary: clampInt(input.enrolledUpperPrimary, 0, 5000),
      deviceId: cleanId(input.deviceId).slice(0, 48),
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'schools', schoolId), payload);
    return { id: schoolId, ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeInspections(
  uid: string,
  onData: (items: InspectionRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'inspections';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: InspectionRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<InspectionRecord, 'id'>),
      }));
      rows.sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAlerts(
  uid: string,
  isAdmin: boolean,
  onData: (items: AlertRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'alerts';
  const q = isAdmin
    ? query(collection(db, path), limit(50))
    : query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: AlertRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AlertRecord, 'id'>),
      }));
      rows.sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAttendanceLogs(
  uid: string,
  onData: (items: AttendanceLogRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'attendanceLogs';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: AttendanceLogRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AttendanceLogRecord, 'id'>),
      }));
      rows.sort((a, b) => getMillis(b.createdAt) - getMillis(a.createdAt));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function getMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts) {
    const fn = (ts as { toMillis: () => number }).toMillis;
    if (typeof fn === 'function') return fn();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds) * 1000;
  }
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') return Date.parse(ts) || 0;
  return 0;
}

export function formatTimestamp(ts: unknown): string {
  const ms = getMillis(ts);
  if (!ms) return 'Just now';
  return new Date(ms).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function upsertSchoolProfile(
  uid: string,
  existingSchool: SchoolRecord | null,
  input: {
    name: string;
    schoolCode: string;
    district: string;
    block: string;
    enrolledPrimary: number;
    enrolledUpperPrimary: number;
    deviceId: string;
  }
): Promise<SchoolRecord> {
  const schoolId = existingSchool?.id || getUserDefaultSchoolId(uid);
  const path = `schools/${schoolId}`;
  try {
    const ref = doc(db, 'schools', schoolId);
    if (existingSchool) {
      await updateDoc(ref, {
        name: clampStr(input.name, 140),
        district: clampStr(input.district, 80),
        block: clampStr(input.block, 80),
        enrolledPrimary: clampInt(input.enrolledPrimary, 0, 5000),
        enrolledUpperPrimary: clampInt(input.enrolledUpperPrimary, 0, 5000),
        deviceId: cleanId(input.deviceId).slice(0, 48),
        updatedAt: serverTimestamp(),
      });
      return {
        ...existingSchool,
        ...input,
      };
    }
    const payload = {
      schoolCode: cleanId(input.schoolCode).slice(0, 40),
      name: clampStr(input.name, 140),
      district: clampStr(input.district, 80),
      block: clampStr(input.block, 80),
      enrolledPrimary: clampInt(input.enrolledPrimary, 0, 5000),
      enrolledUpperPrimary: clampInt(input.enrolledUpperPrimary, 0, 5000),
      deviceId: cleanId(input.deviceId).slice(0, 48),
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      id: schoolId,
      ...payload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveInspectionBundle(params: {
  uid: string;
  school: SchoolRecord | null;
  sourceLabel: string;
  mode: InspectionMode;
  gradeGroup: GradeGroup;
  sensors: SensorReadings;
  result: VisionInspectionResult;
  dispatchAlert: boolean;
  recipientRole: string;
  recordAttendance: boolean;
  mealType: string;
}): Promise<{ inspectionId: string; alertId?: string; attendanceId?: string }> {
  const {
    uid,
    school,
    sourceLabel,
    mode,
    gradeGroup,
    sensors,
    result,
    dispatchAlert,
    recipientRole,
    recordAttendance,
    mealType,
  } = params;

  const schoolId = school?.id || getUserDefaultSchoolId(uid);
  const schoolName = clampStr(school?.name || DEFAULT_SCHOOL_DRAFT.name, 140);
  const district = clampStr(school?.district || DEFAULT_SCHOOL_DRAFT.district, 80);
  const inspectionId = makeDocId('insp');

  const batch = writeBatch(db);

  if (!school) {
    batch.set(doc(db, 'schools', schoolId), {
      schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
      name: schoolName,
      district,
      block: DEFAULT_SCHOOL_DRAFT.block,
      enrolledPrimary: DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
      enrolledUpperPrimary: DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
      deviceId: DEFAULT_SCHOOL_DRAFT.deviceId,
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const foodItems = result.foodItems
    .slice(0, 10)
    .map((s) => clampStr(String(s), 160))
    .filter(Boolean);
  const hygieneIssues = result.hygieneIssues
    .slice(0, 10)
    .map((s) => clampStr(String(s), 160))
    .filter(Boolean);

  batch.set(doc(db, 'inspections', inspectionId), {
    schoolId,
    schoolName,
    ownerId: cleanId(uid),
    sourceLabel: clampStr(sourceLabel || 'Camera Capture', 100),
    mode,
    gradeGroup,
    overallScore: clampInt(result.overallScore, 0, 100),
    status: result.status,
    foodItems,
    caloriesEstimate: clampInt(result.caloriesEstimate, 0, 3000),
    proteinEstimateG: clampNum(Number(result.proteinEstimateG.toFixed(1)), 0, 200),
    hygieneScore: clampInt(result.hygieneScore, 0, 100),
    hygieneIssues,
    studentsDetected: clampInt(result.studentsDetected, 0, 200),
    platesWithFood: clampInt(result.platesWithFood, 0, 200),
    emptyPlates: clampInt(result.emptyPlates, 0, 200),
    temperatureC: clampNum(sensors.temperatureC, 0, 150),
    humidityPct: clampNum(sensors.humidityPct, 0, 100),
    gasVocPpm: clampNum(sensors.gasVocPpm, 0, 2000),
    waterTdsPpm: clampNum(sensors.waterTdsPpm, 0, 3000),
    plateWeightG: clampNum(sensors.plateWeightG, 0, 2500),
    handwashCount: clampInt(sensors.handwashCount, 0, 5000),
    summary: clampStr(result.mealSummary || 'Inspection completed.', 600),
    recommendedAction: clampStr(result.recommendedAction || 'Continue routine monitoring.', 400),
    createdAt: serverTimestamp(),
  });

  let alertId: string | undefined;
  if (dispatchAlert) {
    alertId = makeDocId('alt');
    const severity: AlertSeverity = result.status === 'CRITICAL' ? 'CRITICAL' : 'WARNING';
    const rawCat: AlertCategory = result.alertCategory;
    const category = rawCat === 'NONE' ? 'FOOD_QUALITY' : rawCat;
    const title = clampStr(
      result.alertTitle || `Meal quality ${severity.toLowerCase()} flagged at ${schoolName}`,
      160
    );
    const message = clampStr(
      result.alertMessage || result.mealSummary || 'Sensor or visual inspection breached PM POSHAN norms.',
      600
    );

    batch.set(doc(db, 'alerts', alertId), {
      schoolId,
      schoolName,
      district,
      inspectionId,
      ownerId: cleanId(uid),
      severity,
      category,
      title,
      message,
      recipientRole: clampStr(recipientRole, 80),
      status: 'OPEN',
      resolutionNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  let attendanceId: string | undefined;
  if (recordAttendance && (result.studentsDetected > 0 || result.platesWithFood > 0)) {
    attendanceId = makeDocId('att');
    batch.set(doc(db, 'attendanceLogs', attendanceId), {
      schoolId,
      schoolName,
      ownerId: cleanId(uid),
      dateKey: getTodayDateKey(),
      gradeGroup,
      studentsDetected: clampInt(result.studentsDetected, 0, 500),
      platesWithFood: clampInt(result.platesWithFood, 0, 500),
      emptyPlates: clampInt(result.emptyPlates, 0, 500),
      mealType: clampStr(mealType || 'Dal, Rice & Vegetable Sabzi', 80),
      avgPlateWeightG: clampNum(sensors.plateWeightG, 0, 2500),
      verifiedByVision: true,
      notes: clampStr(`Auto-logged from ${sourceLabel} inspection`, 300),
      createdAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    return { inspectionId, alertId, attendanceId };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `inspections/${inspectionId}`);
  }
}

export async function dispatchManualDistrictAlert(params: {
  uid: string;
  school: SchoolRecord | null;
  severity: AlertSeverity;
  category: Exclude<AlertCategory, 'NONE'>;
  title: string;
  message: string;
  recipientRole: string;
  inspectionId?: string;
}): Promise<string> {
  const { uid, school, severity, category, title, message, recipientRole, inspectionId } = params;
  const schoolId = school?.id || getUserDefaultSchoolId(uid);
  const schoolName = clampStr(school?.name || DEFAULT_SCHOOL_DRAFT.name, 140);
  const district = clampStr(school?.district || DEFAULT_SCHOOL_DRAFT.district, 80);
  const alertId = makeDocId('alt');
  const path = `alerts/${alertId}`;

  const batch = writeBatch(db);
  if (!school) {
    batch.set(doc(db, 'schools', schoolId), {
      schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
      name: schoolName,
      district,
      block: DEFAULT_SCHOOL_DRAFT.block,
      enrolledPrimary: DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
      enrolledUpperPrimary: DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
      deviceId: DEFAULT_SCHOOL_DRAFT.deviceId,
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'alerts', alertId), {
    schoolId,
    schoolName,
    district,
    inspectionId: clampStr(inspectionId || '', 128),
    ownerId: cleanId(uid),
    severity,
    category,
    title: clampStr(title, 160),
    message: clampStr(message, 600),
    recipientRole: clampStr(recipientRole, 80),
    status: 'OPEN',
    resolutionNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return alertId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function acknowledgeAlert(alertId: string): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'alerts', alertId), {
      status: 'ACKNOWLEDGED',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function resolveAlert(alertId: string, resolutionNote: string): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    await updateDoc(doc(db, 'alerts', alertId), {
      status: 'RESOLVED',
      resolutionNote: clampStr(resolutionNote || 'Issue inspected and rectified at school kitchen.', 400),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAlert(alertId: string): Promise<void> {
  const path = `alerts/${alertId}`;
  try {
    await deleteDoc(doc(db, 'alerts', alertId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createAttendanceEntry(params: {
  uid: string;
  school: SchoolRecord | null;
  gradeGroup: GradeGroup;
  studentsDetected: number;
  platesWithFood: number;
  emptyPlates: number;
  mealType: string;
  avgPlateWeightG: number;
  verifiedByVision: boolean;
  notes: string;
}): Promise<string> {
  const { uid, school } = params;
  const schoolId = school?.id || getUserDefaultSchoolId(uid);
  const schoolName = clampStr(school?.name || DEFAULT_SCHOOL_DRAFT.name, 140);
  const logId = makeDocId('att');
  const path = `attendanceLogs/${logId}`;

  const batch = writeBatch(db);
  if (!school) {
    batch.set(doc(db, 'schools', schoolId), {
      schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
      name: schoolName,
      district: DEFAULT_SCHOOL_DRAFT.district,
      block: DEFAULT_SCHOOL_DRAFT.block,
      enrolledPrimary: DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
      enrolledUpperPrimary: DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
      deviceId: DEFAULT_SCHOOL_DRAFT.deviceId,
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  batch.set(doc(db, 'attendanceLogs', logId), {
    schoolId,
    schoolName,
    ownerId: cleanId(uid),
    dateKey: getTodayDateKey(),
    gradeGroup: params.gradeGroup,
    studentsDetected: clampInt(params.studentsDetected, 0, 500),
    platesWithFood: clampInt(params.platesWithFood, 0, 500),
    emptyPlates: clampInt(params.emptyPlates, 0, 500),
    mealType: clampStr(params.mealType, 80),
    avgPlateWeightG: clampNum(params.avgPlateWeightG, 0, 2500),
    verifiedByVision: params.verifiedByVision,
    notes: clampStr(params.notes, 300),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return logId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAttendanceEntry(logId: string): Promise<void> {
  const path = `attendanceLogs/${logId}`;
  try {
    await deleteDoc(doc(db, 'attendanceLogs', logId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeStudentMeals(
  uid: string,
  onData: (items: StudentMealRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'studentMeals';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(40));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: StudentMealRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StudentMealRecord, 'id'>),
      }));
      rows.sort((a, b) => getMillis(b.updatedAt || b.createdAt) - getMillis(a.updatedAt || a.createdAt));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeStudentRoster(
  uid: string,
  onData: (items: StudentRosterRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = 'studentRoster';
  const q = query(collection(db, path), where('ownerId', '==', uid), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const rows: StudentRosterRecord[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<StudentRosterRecord, 'id'>),
      }));
      rows.sort((a, b) => a.studentName.localeCompare(b.studentName));
      onData(rows);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export interface StudentRosterInput {
  studentName: string;
  rollNumber: string;
  gender: StudentGender;
  age: number;
  className: string;
  section: string;
  gradeGroup: GradeGroup;
  guardianName: string;
  photoThumbUrl: string;
}

export async function createStudentRoster(params: {
  uid: string;
  school: SchoolRecord | null;
  data: StudentRosterInput;
}): Promise<string> {
  const { uid, school, data } = params;
  const schoolId = school?.id || getUserDefaultSchoolId(uid);
  const schoolName = clampStr(school?.name || DEFAULT_SCHOOL_DRAFT.name, 140);
  const rosterId = makeDocId('rst');
  const path = `studentRoster/${rosterId}`;
  const safeThumb =
    data.photoThumbUrl && data.photoThumbUrl.length <= 60000 ? data.photoThumbUrl : '';

  const batch = writeBatch(db);
  if (!school) {
    batch.set(doc(db, 'schools', schoolId), {
      schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
      name: schoolName,
      district: DEFAULT_SCHOOL_DRAFT.district,
      block: DEFAULT_SCHOOL_DRAFT.block,
      enrolledPrimary: DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
      enrolledUpperPrimary: DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
      deviceId: DEFAULT_SCHOOL_DRAFT.deviceId,
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'studentRoster', rosterId), {
    schoolId,
    schoolName,
    ownerId: cleanId(uid),
    studentName: clampStr(data.studentName, 100),
    rollNumber: clampStr(data.rollNumber, 32),
    gender: data.gender,
    age: clampInt(data.age, 0, 25),
    className: clampStr(data.className, 32),
    section: clampStr(data.section || 'A', 16),
    gradeGroup: data.gradeGroup,
    guardianName: clampStr(data.guardianName || '', 100),
    photoThumbUrl: safeThumb,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return rosterId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudentRoster(
  rosterId: string,
  data: StudentRosterInput
): Promise<void> {
  const path = `studentRoster/${rosterId}`;
  const safeThumb =
    data.photoThumbUrl && data.photoThumbUrl.length <= 60000 ? data.photoThumbUrl : '';
  try {
    await updateDoc(doc(db, 'studentRoster', rosterId), {
      studentName: clampStr(data.studentName, 100),
      rollNumber: clampStr(data.rollNumber, 32),
      gender: data.gender,
      age: clampInt(data.age, 0, 25),
      className: clampStr(data.className, 32),
      section: clampStr(data.section || 'A', 16),
      gradeGroup: data.gradeGroup,
      guardianName: clampStr(data.guardianName || '', 100),
      photoThumbUrl: safeThumb,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStudentRoster(rosterId: string): Promise<void> {
  const path = `studentRoster/${rosterId}`;
  try {
    await deleteDoc(doc(db, 'studentRoster', rosterId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface StudentMealInput {
  rosterId?: string;
  studentName: string;
  rollNumber: string;
  gender?: StudentGender;
  age?: number;
  className: string;
  section?: string;
  gradeGroup: GradeGroup;
  guardianName?: string;
  mealItems: string[];
  hasFilledPlate: boolean;
  visionVerified: boolean;
  matchedConfidence?: number;
  visionNote: string;
  photoThumbUrl: string;
  dateKey: string;
  notes: string;
}

export async function createStudentMealRecord(params: {
  uid: string;
  school: SchoolRecord | null;
  data: StudentMealInput;
}): Promise<string> {
  const { uid, school, data } = params;
  const schoolId = school?.id || getUserDefaultSchoolId(uid);
  const schoolName = clampStr(school?.name || DEFAULT_SCHOOL_DRAFT.name, 140);
  const recordId = makeDocId('stm');
  const path = `studentMeals/${recordId}`;

  const mealItems = data.mealItems
    .slice(0, 8)
    .map((s) => clampStr(String(s), 160))
    .filter(Boolean);

  const safeThumb =
    data.photoThumbUrl && data.photoThumbUrl.length <= 60000 ? data.photoThumbUrl : '';
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(data.dateKey) ? data.dateKey : getTodayDateKey();

  const batch = writeBatch(db);
  if (!school) {
    batch.set(doc(db, 'schools', schoolId), {
      schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
      name: schoolName,
      district: DEFAULT_SCHOOL_DRAFT.district,
      block: DEFAULT_SCHOOL_DRAFT.block,
      enrolledPrimary: DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
      enrolledUpperPrimary: DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
      deviceId: DEFAULT_SCHOOL_DRAFT.deviceId,
      ownerId: cleanId(uid),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'studentMeals', recordId), {
    schoolId,
    schoolName,
    ownerId: cleanId(uid),
    rosterId: clampStr(data.rosterId || '', 128),
    studentName: clampStr(data.studentName, 100),
    rollNumber: clampStr(data.rollNumber, 32),
    gender: data.gender || 'Male',
    age: clampInt(data.age ?? 0, 0, 25),
    className: clampStr(data.className, 32),
    section: clampStr(data.section || 'A', 16),
    gradeGroup: data.gradeGroup,
    guardianName: clampStr(data.guardianName || '', 100),
    mealItems,
    hasFilledPlate: Boolean(data.hasFilledPlate),
    visionVerified: Boolean(data.visionVerified),
    matchedConfidence: clampInt(data.matchedConfidence ?? 0, 0, 100),
    visionNote: clampStr(data.visionNote || '', 300),
    photoThumbUrl: safeThumb,
    dateKey: safeDate,
    notes: clampStr(data.notes || '', 300),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    await batch.commit();
    return recordId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudentMealRecord(
  recordId: string,
  data: StudentMealInput
): Promise<void> {
  const path = `studentMeals/${recordId}`;
  const mealItems = data.mealItems
    .slice(0, 8)
    .map((s) => clampStr(String(s), 160))
    .filter(Boolean);
  const safeThumb =
    data.photoThumbUrl && data.photoThumbUrl.length <= 60000 ? data.photoThumbUrl : '';
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(data.dateKey) ? data.dateKey : getTodayDateKey();

  try {
    await updateDoc(doc(db, 'studentMeals', recordId), {
      rosterId: clampStr(data.rosterId || '', 128),
      studentName: clampStr(data.studentName, 100),
      rollNumber: clampStr(data.rollNumber, 32),
      gender: data.gender || 'Male',
      age: clampInt(data.age ?? 0, 0, 25),
      className: clampStr(data.className, 32),
      section: clampStr(data.section || 'A', 16),
      gradeGroup: data.gradeGroup,
      guardianName: clampStr(data.guardianName || '', 100),
      mealItems,
      hasFilledPlate: Boolean(data.hasFilledPlate),
      visionVerified: Boolean(data.visionVerified),
      matchedConfidence: clampInt(data.matchedConfidence ?? 0, 0, 100),
      visionNote: clampStr(data.visionNote || '', 300),
      photoThumbUrl: safeThumb,
      dateKey: safeDate,
      notes: clampStr(data.notes || '', 300),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertTodayStudentMeal(params: {
  uid: string;
  school: SchoolRecord | null;
  existingRecords: StudentMealRecord[];
  data: StudentMealInput;
}): Promise<{ id: string; action: 'created' | 'updated' }> {
  const { uid, school, existingRecords, data } = params;
  const dateKey = /^\d{4}-\d{2}-\d{2}$/.test(data.dateKey) ? data.dateKey : getTodayDateKey();
  const match = existingRecords.find(
    (r) =>
      r.dateKey === dateKey &&
      ((data.rosterId && r.rosterId === data.rosterId) ||
        (r.rollNumber.trim().toLowerCase() === data.rollNumber.trim().toLowerCase() &&
          r.className.trim().toLowerCase() === data.className.trim().toLowerCase()))
  );
  if (match) {
    await updateStudentMealRecord(match.id, { ...data, dateKey });
    return { id: match.id, action: 'updated' };
  }
  const id = await createStudentMealRecord({ uid, school, data: { ...data, dateKey } });
  return { id, action: 'created' };
}

export async function deleteStudentMealRecord(recordId: string): Promise<void> {
  const path = `studentMeals/${recordId}`;
  try {
    await deleteDoc(doc(db, 'studentMeals', recordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function seedSampleSchoolData(uid: string): Promise<void> {
  const schoolId = getUserDefaultSchoolId(uid);
  const existing = await getDocs(query(collection(db, 'schools'), where('ownerId', '==', uid), limit(1)));
  if (!existing.empty) {
    // Only seed once per user account
    return;
  }

  const batch = writeBatch(db);
  const schoolName = DEFAULT_SCHOOL_DRAFT.name;
  const district = DEFAULT_SCHOOL_DRAFT.district;
  const ownerId = cleanId(uid);
  const today = getTodayDateKey();

  batch.set(doc(db, 'schools', schoolId), {
    schoolCode: DEFAULT_SCHOOL_DRAFT.schoolCode,
    name: schoolName,
    district,
    block: DEFAULT_SCHOOL_DRAFT.block,
    enrolledPrimary: DEFAULT_SCHOOL_DRAFT.enrolledPrimary,
    enrolledUpperPrimary: DEFAULT_SCHOOL_DRAFT.enrolledUpperPrimary,
    deviceId: DEFAULT_SCHOOL_DRAFT.deviceId,
    ownerId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const insp1Id = makeDocId('insp-seed1');
  batch.set(doc(db, 'inspections', insp1Id), {
    schoolId,
    schoolName,
    ownerId,
    sourceLabel: 'Mid-Day Serving Batch A',
    mode: 'meal_quality',
    gradeGroup: 'PRIMARY',
    overallScore: 92,
    status: 'PASS',
    foodItems: ['Steamed Rice', 'Yellow Dal Tadka', 'Carrot-Pea Sabzi', 'Banana'],
    caloriesEstimate: 515,
    proteinEstimateG: 15.2,
    hygieneScore: 94,
    hygieneIssues: [],
    studentsDetected: 0,
    platesWithFood: 1,
    emptyPlates: 0,
    temperatureC: 68,
    humidityPct: 54,
    gasVocPpm: 42,
    waterTdsPpm: 168,
    plateWeightG: 365,
    handwashCount: 148,
    summary: 'Meal meets PM POSHAN Primary norms with balanced rice, thick dal, seasonal vegetables, and fruit at safe serving temperature.',
    recommendedAction: 'Log batch as compliant and continue serving Primary classes.',
    createdAt: serverTimestamp(),
  });

  const insp2Id = makeDocId('insp-seed2');
  batch.set(doc(db, 'inspections', insp2Id), {
    schoolId,
    schoolName,
    ownerId,
    sourceLabel: 'Counter Spot Check B',
    mode: 'meal_quality',
    gradeGroup: 'PRIMARY',
    overallScore: 38,
    status: 'CRITICAL',
    foodItems: ['Plain Rice', 'Watery Dal'],
    caloriesEstimate: 290,
    proteinEstimateG: 6.4,
    hygieneScore: 41,
    hygieneIssues: [
      'Serving temperature 48°C below 60°C safe norm',
      'Missing seasonal vegetable side dish',
      'Water TDS 548 ppm exceeds BIS 500 ppm threshold',
    ],
    studentsDetected: 0,
    platesWithFood: 1,
    emptyPlates: 0,
    temperatureC: 48,
    humidityPct: 81,
    gasVocPpm: 164,
    waterTdsPpm: 548,
    plateWeightG: 205,
    handwashCount: 34,
    summary: 'Under-portioned meal with diluted dal and missing vegetables accompanied by elevated VOC gas and high water TDS.',
    recommendedAction: 'Halt distribution of this vessel, inspect water filter, and dispatch immediate alert to DEO/BEO.',
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'alerts', makeDocId('alt-seed1')), {
    schoolId,
    schoolName,
    district,
    inspectionId: insp2Id,
    ownerId,
    severity: 'CRITICAL',
    category: 'SPOILAGE_GAS',
    title: 'Spoilage VOC & cold-hold breach during Spot Check B',
    message: 'MQ-135 read 164 ppm (limit 120 ppm), serving temp 48°C (min 60°C), and plate weight 205 g (min 250 g). Immediate inspection requested.',
    recipientRole: 'District Education Officer (DEO)',
    status: 'OPEN',
    resolutionNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'alerts', makeDocId('alt-seed2')), {
    schoolId,
    schoolName,
    district,
    inspectionId: insp2Id,
    ownerId,
    severity: 'WARNING',
    category: 'WATER_TDS',
    title: 'Kitchen drinking water TDS above BIS limit (548 ppm)',
    message: 'Water probe measured 548 ppm TDS vs BIS permissible 500 ppm. RO cartridge maintenance scheduled.',
    recipientRole: 'Block Education Officer (BEO)',
    status: 'ACKNOWLEDGED',
    resolutionNote: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'attendanceLogs', makeDocId('att-seed1')), {
    schoolId,
    schoolName,
    ownerId,
    dateKey: today,
    gradeGroup: 'PRIMARY',
    studentsDetected: 86,
    platesWithFood: 84,
    emptyPlates: 2,
    mealType: 'Rice, Yellow Dal & Seasonal Sabzi',
    avgPlateWeightG: 352,
    verifiedByVision: true,
    notes: 'Morning serving wave verified at veranda window camera.',
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'attendanceLogs', makeDocId('att-seed2')), {
    schoolId,
    schoolName,
    ownerId,
    dateKey: today,
    gradeGroup: 'UPPER_PRIMARY',
    studentsDetected: 72,
    platesWithFood: 71,
    emptyPlates: 1,
    mealType: 'Rice, Yellow Dal & Seasonal Sabzi',
    avgPlateWeightG: 448,
    verifiedByVision: true,
    notes: 'Afternoon serving wave verified automatically.',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed');
  }
}
