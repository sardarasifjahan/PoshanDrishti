import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  GraduationCap,
  Layers,
  Loader2,
  Play,
  Save,
  ScanSearch,
  Send,
  ShieldAlert,
  Square,
  Thermometer,
  Droplets,
  Wind,
  Scale,
  Hand,
  Upload,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import {
  DISTRICT_ALERT_RECIPIENTS,
  evaluateSensorBreaches,
  getMinWeightForGrade,
  getNutritionNorm,
  SCENE_PRESETS,
} from '../data/presets';
import type {
  DetectionEngine,
  GradeGroup,
  InspectionRecord,
  LiveIdentifyResult,
  LocalFaceSample,
  LocalIdentifyResult,
  LocalMealClass,
  LocalMealSample,
  SchoolRecord,
  SensorReadings,
  StudentMealRecord,
  StudentRosterRecord,
  VisionDetection,
  VisionInspectionResult,
} from '../types/poshan';
import {
  createStudentMealRecord,
  formatTimestamp,
  getTodayDateKey,
  saveInspectionBundle,
  upsertTodayStudentMeal,
} from '../lib/firestoreService';
import {
  extractAllFaceDescriptors,
  extractFaceDescriptor,
  matchFaceDescriptor,
} from '../lib/localFaceEngine';
import { predictMealLocal } from '../lib/localMealEngine';
import { loadFaceSamples, loadMealClasses, loadMealSamples } from '../lib/localStore';
import {
  formatSpokenAlert,
  formatSpokenDuplicate,
  formatSpokenQualityCue,
  formatSpokenSpoofWarning,
  formatSpokenStudentRecorded,
  UI_STRINGS,
  type AppLang,
} from '../lib/i18n';
import { speakMessage } from '../lib/voiceAlerts';
import { enqueueSyncItem } from '../lib/offlineQueue';
import {
  analyzeFrameQuality,
  computeGlareRatio,
  createLivenessTracker,
  evaluateLiveness,
  isStudentAlreadyRecordedToday,
} from '../lib/visionGuards';
import { loadLocalWeeklyMenu, verifyMealAgainstMenu } from '../lib/menuVerification';
import { RateLimitModal } from './RateLimitModal';
import type {
  FrameQualityResult,
  LivenessCheckResult,
  MenuVerificationResult,
  MultiFaceDetectionItem,
} from '../types/poshan';

interface VisionConsoleProps {
  userUid: string | null;
  school: SchoolRecord | null;
  recentInspections: InspectionRecord[];
  roster: StudentRosterRecord[];
  studentMeals: StudentMealRecord[];
  trainingVersion: number;
  lang: AppLang;
  voiceEnabled: boolean;
  onQueueChanged: () => void;
  onOpenTraining: () => void;
  onRequireSignIn: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

function getBoxColor(category: VisionDetection['category']): { stroke: string; bg: string; text: string } {
  switch (category) {
    case 'FOOD':
      return { stroke: '#0f766e', bg: 'rgba(15, 118, 110, 0.88)', text: '#ffffff' };
    case 'STUDENT':
      return { stroke: '#2563eb', bg: 'rgba(37, 99, 235, 0.88)', text: '#ffffff' };
    case 'FILLED_PLATE':
      return { stroke: '#15803d', bg: 'rgba(21, 128, 61, 0.9)', text: '#ffffff' };
    case 'EMPTY_PLATE':
      return { stroke: '#b45309', bg: 'rgba(180, 83, 9, 0.9)', text: '#ffffff' };
    case 'HYGIENE_RISK':
      return { stroke: '#b91c1c', bg: 'rgba(185, 28, 28, 0.92)', text: '#ffffff' };
    case 'HYGIENE_OK':
      return { stroke: '#047857', bg: 'rgba(4, 120, 87, 0.88)', text: '#ffffff' };
  }
}

async function urlToBase64(url: string): Promise<{ base64: string; mimeType: string }> {
  if (url.startsWith('data:')) {
    const match = /^data:(image\/[a-zA-Z+]+);/.exec(url);
    return { base64: url, mimeType: match ? match[1] : 'image/jpeg' };
  }
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Could not load camera image.');
  }
  const blob = await response.blob();
  const mimeType =
    blob.type && ['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)
      ? blob.type
      : 'image/jpeg';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve({ base64: typeof reader.result === 'string' ? reader.result : '', mimeType });
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

async function computeFrameSignature(source: string): Promise<Uint8Array | null> {
  if (!source) return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = 16;
      const h = 12;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      try {
        const data = ctx.getImageData(0, 0, w, h).data;
        const sig = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) {
          const offset = i * 4;
          sig[i] = Math.round(data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114);
        }
        resolve(sig);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = source;
  });
}

function hasSignatureChanged(prev: Uint8Array | null, next: Uint8Array | null, threshold = 6): boolean {
  if (!prev || !next || prev.length !== next.length) return true;
  let diffSum = 0;
  for (let i = 0; i < prev.length; i++) {
    diffSum += Math.abs(prev[i] - next[i]);
  }
  return diffSum / prev.length >= threshold;
}

async function compressToThumb(source: string): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxW = 260;
      const scale = Math.min(1, maxW / (img.naturalWidth || 260));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round((img.naturalWidth || 260) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || 195) * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve('');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let q = 0.65;
      let out = canvas.toDataURL('image/jpeg', q);
      while (out.length > 55000 && q > 0.25) {
        q -= 0.1;
        out = canvas.toDataURL('image/jpeg', q);
      }
      resolve(out.length <= 59500 ? out : '');
    };
    img.onerror = () => resolve('');
    img.src = source;
  });
}

function DetectionOverlays({ detections }: { detections: VisionDetection[] }) {
  return (
    <div className="absolute inset-0 pointer-events-none">
      {detections.map((det, idx) => {
        const [ymin, xmin, ymax, xmax] = det.box_2d;
        const top = Math.max(0, Math.min(97, ymin / 10));
        const left = Math.max(0, Math.min(97, xmin / 10));
        const height = Math.max(3, Math.min(100 - top, (ymax - ymin) / 10));
        const width = Math.max(3, Math.min(100 - left, (xmax - xmin) / 10));
        const colors = getBoxColor(det.category);
        return (
          <div
            key={`${det.label}-${idx}`}
            style={{
              top: `${top}%`,
              left: `${left}%`,
              width: `${width}%`,
              height: `${height}%`,
              borderColor: colors.stroke,
            }}
            className="absolute border-2 rounded-[2px]"
          >
            <span
              style={{ backgroundColor: colors.bg, color: colors.text }}
              className="absolute -top-5 left-0 px-1.5 py-0.5 text-[10px] font-medium font-mono leading-none whitespace-nowrap rounded-t-[2px]"
            >
              {det.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function VisionConsole({
  userUid,
  school,
  recentInspections,
  roster,
  studentMeals,
  trainingVersion,
  lang,
  voiceEnabled,
  onQueueChanged,
  onOpenTraining,
  onRequireSignIn,
  onNotify,
}: VisionConsoleProps) {
  const t = UI_STRINGS[lang];
  const [layoutMode, setLayoutMode] = useState<'dual' | 'single'>('dual');
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>('PRIMARY');
  const [sensors, setSensors] = useState<SensorReadings>({ ...SCENE_PRESETS[0].sensors });

  // Tunable local face match Euclidean cutoff (lower = stricter, higher = faster/looser)
  const [matchThreshold, setMatchThreshold] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('poshandrishti_match_cutoff'));
      if (Number.isFinite(saved) && saved >= 0.4 && saved <= 0.68) return saved;
    } catch {
      // ignore storage errors
    }
    return 0.56;
  });

  useEffect(() => {
    try {
      localStorage.setItem('poshandrishti_match_cutoff', String(matchThreshold));
    } catch {
      // ignore storage errors
    }
  }, [matchThreshold]);

  // Engine mode switcher: local (free offline) | parallel (both side by side) | cloud (Gemini API)
  const [engineMode, setEngineMode] = useState<DetectionEngine>(() => {
    try {
      const saved = localStorage.getItem('poshandrishti_engine_mode');
      if (saved === 'local' || saved === 'parallel' || saved === 'cloud') return saved;
    } catch {
      // ignore storage errors
    }
    return 'local';
  });

  // Local offline ML datasets loaded from IndexedDB
  const [localFaceSamples, setLocalFaceSamples] = useState<LocalFaceSample[]>([]);
  const [localMealClasses, setLocalMealClasses] = useState<LocalMealClass[]>([]);
  const [localMealSamples, setLocalMealSamples] = useState<LocalMealSample[]>([]);

  // Rate-limit popup modal state
  const [rateLimitOpen, setRateLimitOpen] = useState(false);
  const [rateLimitMessage, setRateLimitMessage] = useState('');
  const [cloudPausedByLimit, setCloudPausedByLimit] = useState(false);

  // Live Auto-Detect face & meal loop state
  const [liveAutoActive, setLiveAutoActive] = useState(false);
  const [autoUpdateRosterMatch, setAutoUpdateRosterMatch] = useState(true);
  const [liveScanning, setLiveScanning] = useState(false);
  const [localScanning, setLocalScanning] = useState(false);
  const [liveIdentify, setLiveIdentify] = useState<LiveIdentifyResult | null>(null);
  const [localIdentify, setLocalIdentify] = useState<LocalIdentifyResult | null>(null);
  const [matchedStudent, setMatchedStudent] = useState<StudentRosterRecord | null>(null);
  const [localMatchedStudent, setLocalMatchedStudent] = useState<StudentRosterRecord | null>(null);
  const [lastLiveSyncMsg, setLastLiveSyncMsg] = useState<string>('');
  const [liveSkipStatus, setLiveSkipStatus] = useState<string>('');
  const liveInFlightRef = useRef(false);
  const localInFlightRef = useRef(false);
  const lastScannedSigRef = useRef<{ student: Uint8Array | null; meal: Uint8Array | null } | null>(null);

  // Enhancements: Queue Mode (multi-face), Quality Guard, Liveness & Duplicate Protection
  const [queueMode, setQueueMode] = useState<boolean>(false);
  const [livenessGuardOn, setLivenessGuardOn] = useState<boolean>(true);
  const [duplicateGuardOn, setDuplicateGuardOn] = useState<boolean>(true);
  const [qualityGuardOn, setQualityGuardOn] = useState<boolean>(true);
  const [studentQuality, setStudentQuality] = useState<FrameQualityResult | null>(null);
  const [mealQuality, setMealQuality] = useState<FrameQualityResult | null>(null);
  const [livenessResult, setLivenessResult] = useState<LivenessCheckResult | null>(null);
  const [duplicateBlockedName, setDuplicateBlockedName] = useState<string>('');
  const [queueFaces, setQueueFaces] = useState<MultiFaceDetectionItem[]>([]);
  const [queueLogging, setQueueLogging] = useState(false);
  const [menuCheck, setMenuCheck] = useState<MenuVerificationResult | null>(null);
  const livenessTrackerRef = useRef(createLivenessTracker());
  const sessionLoggedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    try {
      localStorage.setItem('poshandrishti_engine_mode', engineMode);
    } catch {
      // ignore storage errors
    }
    if (engineMode !== 'cloud') setCloudPausedByLimit(false);
  }, [engineMode]);

  useEffect(() => {
    let active = true;
    void Promise.all([loadFaceSamples(), loadMealClasses(), loadMealSamples()]).then(
      ([faces, classes, meals]) => {
        if (!active) return;
        setLocalFaceSamples(faces);
        setLocalMealClasses(classes);
        setLocalMealSamples(meals);
      }
    );
    return () => {
      active = false;
    };
  }, [trainingVersion]);

  // Available physical video devices (when user connects 2 USB/laptop cameras)
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);

  // Camera 1: Overhead Meal Quality Feed
  const [mealPresetId, setMealPresetId] = useState<string>(SCENE_PRESETS[0].id);
  const [mealUrl, setMealUrl] = useState<string>(SCENE_PRESETS[0].imageUrl);
  const [mealLabel, setMealLabel] = useState<string>(SCENE_PRESETS[0].label);
  const [mealDeviceId, setMealDeviceId] = useState<string>('');
  const [mealCamActive, setMealCamActive] = useState(false);
  const [mealImgFailed, setMealImgFailed] = useState(false);
  const mealVideoRef = useRef<HTMLVideoElement | null>(null);
  const mealStreamRef = useRef<MediaStream | null>(null);
  const mealFileRef = useRef<HTMLInputElement | null>(null);

  // Camera 2: Student & Plate Attendance Feed
  const [studentUrl, setStudentUrl] = useState<string>(SCENE_PRESETS[2].imageUrl);
  const [studentLabel, setStudentLabel] = useState<string>(SCENE_PRESETS[2].label);
  const [studentDeviceId, setStudentDeviceId] = useState<string>('');
  const [studentCamActive, setStudentCamActive] = useState(false);
  const [studentImgFailed, setStudentImgFailed] = useState(false);
  const studentVideoRef = useRef<HTMLVideoElement | null>(null);
  const studentStreamRef = useRef<MediaStream | null>(null);
  const studentFileRef = useRef<HTMLInputElement | null>(null);

  // Vision results for both cameras
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [mealResult, setMealResult] = useState<VisionInspectionResult | null>(null);
  const [studentResult, setStudentResult] = useState<VisionInspectionResult | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);

  // Quick student identity capture linked with dual-camera save
  const [studentName, setStudentName] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [className, setClassName] = useState('Class 4-A');

  const [recipientRole, setRecipientRole] = useState<string>(DISTRICT_ALERT_RECIPIENTS[0]);
  const [autoSendAlert, setAutoSendAlert] = useState(true);
  const [autoLogAttendance, setAutoLogAttendance] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const breaches = evaluateSensorBreaches(sensors, gradeGroup);
  const nutritionNorm = getNutritionNorm(gradeGroup);
  const minWeight = getMinWeightForGrade(gradeGroup);

  const refreshDevices = async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(cams);
      if (cams.length >= 1 && !mealDeviceId) setMealDeviceId(cams[0].deviceId);
      if (cams.length >= 2 && !studentDeviceId) setStudentDeviceId(cams[1].deviceId);
    } catch {
      // ignore enumeration errors
    }
  };

  useEffect(() => {
    void refreshDevices();
    return () => {
      mealStreamRef.current?.getTracks().forEach((t) => t.stop());
      studentStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const liveContextRef = useRef({
    studentCamActive,
    studentUrl,
    mealCamActive,
    mealUrl,
    layoutMode,
    gradeGroup,
    roster,
    studentMeals,
    autoUpdateRosterMatch,
    userUid,
    school,
    engineMode,
    localFaceSamples,
    localMealClasses,
    localMealSamples,
    cloudPausedByLimit,
    matchThreshold,
    lang,
    voiceEnabled,
    queueMode,
    livenessGuardOn,
    duplicateGuardOn,
    qualityGuardOn,
  });
  liveContextRef.current = {
    studentCamActive,
    studentUrl,
    mealCamActive,
    mealUrl,
    layoutMode,
    gradeGroup,
    roster,
    studentMeals,
    autoUpdateRosterMatch,
    userUid,
    school,
    engineMode,
    localFaceSamples,
    localMealClasses,
    localMealSamples,
    cloudPausedByLimit,
    matchThreshold,
    lang,
    voiceEnabled,
    queueMode,
    livenessGuardOn,
    duplicateGuardOn,
    qualityGuardOn,
  };

  const triggerRateLimitPopup = (message: string, stopAutoIfCloudOnly: boolean) => {
    setCloudPausedByLimit(true);
    setRateLimitMessage(message);
    setRateLimitOpen(true);
    if (stopAutoIfCloudOnly && liveContextRef.current.engineMode === 'cloud') {
      setLiveAutoActive(false);
    }
  };

  const runLocalIdentifyCycle = async () => {
    if (localInFlightRef.current) return;
    localInFlightRef.current = true;
    setLocalScanning(true);
    setDuplicateBlockedName('');
    const t0 = performance.now();
    const ctx = liveContextRef.current;
    const todayKey = getTodayDateKey();

    try {
      const studentSrc = ctx.studentCamActive
        ? grabFrameFromVideo(studentVideoRef.current) || ctx.studentUrl
        : ctx.studentUrl;
      const mealSrc =
        ctx.layoutMode === 'dual'
          ? ctx.mealCamActive
            ? grabFrameFromVideo(mealVideoRef.current) || ctx.mealUrl
            : ctx.mealUrl
          : studentSrc;

      // 1. Pure-Canvas Camera Quality Guard (brightness & blur)
      if (ctx.qualityGuardOn) {
        const [sq, mq] = await Promise.all([
          analyzeFrameQuality(studentSrc),
          ctx.layoutMode === 'dual' ? analyzeFrameQuality(mealSrc) : Promise.resolve(null),
        ]);
        setStudentQuality(sq);
        setMealQuality(mq);
        if (!sq.ok && ctx.voiceEnabled && sq.issues[0]) {
          speakMessage(formatSpokenQualityCue(ctx.lang, sq.issues[0]), ctx.lang, `qual-${sq.issues[0]}`, 12000);
        }
      } else {
        setStudentQuality(null);
        setMealQuality(null);
      }

      // 2. Multi-face detection + meal classification + glare anti-spoof check
      const [allFaces, mealPred, glareRatio] = await Promise.all([
        ctx.localFaceSamples.length > 0
          ? extractAllFaceDescriptors(studentSrc).catch(() => [])
          : Promise.resolve([]),
        ctx.localMealSamples.length > 0
          ? predictMealLocal(mealSrc, ctx.localMealClasses, ctx.localMealSamples).catch(() => null)
          : Promise.resolve(null),
        ctx.livenessGuardOn ? computeGlareRatio(studentSrc) : Promise.resolve(0),
      ]);

      // Menu-vs-served check for local meal prediction
      if (mealPred) {
        const menu = loadLocalWeeklyMenu(ctx.school?.id || 'default');
        setMenuCheck(
          verifyMealAgainstMenu({
            menu,
            gradeGroup: ctx.gradeGroup,
            detectedItems: [mealPred.label],
            plateWeightG: sensors.plateWeightG,
          })
        );
      }

      const bestFace =
        allFaces.length > 0
          ? [...allFaces].sort((a, b) => {
              const areaA = (a.box[2] - a.box[0]) * (a.box[3] - a.box[1]);
              const areaB = (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]);
              return areaB - areaA;
            })[0]
          : null;

      // Update framing check once face box is known
      if (ctx.qualityGuardOn && bestFace) {
        const framed = await analyzeFrameQuality(studentSrc, bestFace.box);
        setStudentQuality(framed);
        if (!framed.ok && ctx.voiceEnabled && framed.issues[0]) {
          speakMessage(formatSpokenQualityCue(ctx.lang, framed.issues[0]), ctx.lang, `qual-${framed.issues[0]}`, 12000);
        }
      }

      // 3. Anti-spoofing liveness check (EAR blink + micro-motion + glare)
      const liveness = ctx.livenessGuardOn
        ? evaluateLiveness({
            tracker: livenessTrackerRef.current,
            ear: bestFace?.ear ?? null,
            box: bestFace?.box ?? null,
            glareRatio,
            isLiveCamera: ctx.studentCamActive,
          })
        : null;
      setLivenessResult(liveness);

      if (liveness?.status === 'SPOOF_RISK' && ctx.voiceEnabled) {
        speakMessage(formatSpokenSpoofWarning(ctx.lang), ctx.lang, 'spoof-risk', 14000);
      }

      // 4. Match ALL detected faces (powers Queue Mode & Single Student Mode)
      const matchedQueue: MultiFaceDetectionItem[] = allFaces.map((f, idx) => {
        const m = matchFaceDescriptor(f.descriptor, ctx.localFaceSamples, ctx.roster, ctx.matchThreshold);
        const rosterStudent = m.rosterId ? ctx.roster.find((r) => r.id === m.rosterId) : null;
        const already =
          rosterStudent &&
          (sessionLoggedIdsRef.current.has(`${todayKey}:${rosterStudent.id}`) ||
            Boolean(isStudentAlreadyRecordedToday(rosterStudent, ctx.studentMeals, todayKey)));
        return {
          id: `qface-${idx}-${m.rosterId || 'unk'}`,
          box: f.box,
          descriptor: f.descriptor,
          score: f.score,
          ear: f.ear,
          matchedRosterId: m.rosterId,
          matchedName: m.studentName,
          rollNumber: rosterStudent?.rollNumber || '',
          confidence: m.confidence,
          distance: m.distance,
          isDuplicateToday: Boolean(already),
          livenessStatus: liveness?.status || 'UNCERTAIN',
        };
      });
      setQueueFaces(ctx.queueMode ? matchedQueue : []);

      let matchOutcome = {
        rosterId: '',
        studentName: '',
        confidence: 0,
        distance: 1,
        reason:
          ctx.localFaceSamples.length === 0
            ? 'No local face vectors trained yet. Click Training to enroll student faces.'
            : 'No clear face detected in Camera 2 frame.',
      };

      if (bestFace) {
        matchOutcome = matchFaceDescriptor(
          bestFace.descriptor,
          ctx.localFaceSamples,
          ctx.roster,
          ctx.matchThreshold
        );
      }

      const elapsed = Math.max(1, Math.round(performance.now() - t0));
      const localRes: LocalIdentifyResult = {
        matchedStudentId: matchOutcome.rosterId,
        matchedStudentName: matchOutcome.studentName,
        matchConfidence: matchOutcome.confidence,
        distance: matchOutcome.distance,
        matchReason: matchOutcome.reason,
        facesDetected: allFaces.length,
        studentBox: bestFace?.box || undefined,
        mealPrediction: mealPred,
        inferenceMs: elapsed,
      };
      setLocalIdentify(localRes);

      const latest = liveContextRef.current;
      const found = matchOutcome.rosterId
        ? latest.roster.find((r) => r.id === matchOutcome.rosterId) || null
        : null;
      setLocalMatchedStudent(found);

      if (mealPred && mealPred.status === 'CRITICAL' && latest.voiceEnabled) {
        speakMessage(
          formatSpokenAlert(latest.lang, 'CRITICAL', mealPred.label),
          latest.lang,
          `local-alert-${mealPred.classId}`,
          15000
        );
      }

      // Single-student auto-logging with Duplicate Scan & Spoof Protection
      if (!latest.queueMode && found) {
        if (latest.engineMode === 'local') {
          setMatchedStudent(found);
          setStudentName(found.studentName);
          setRollNumber(found.rollNumber);
          setClassName(`${found.className}-${found.section}`);
        }
        const isDup =
          latest.duplicateGuardOn &&
          (sessionLoggedIdsRef.current.has(`${todayKey}:${found.id}`) ||
            Boolean(isStudentAlreadyRecordedToday(found, latest.studentMeals, todayKey)));

        if (isDup) {
          setDuplicateBlockedName(found.studentName);
          if (latest.voiceEnabled) {
            speakMessage(
              formatSpokenDuplicate(latest.lang, found.studentName),
              latest.lang,
              `dup-${found.id}`,
              18000
            );
          }
          setLastLiveSyncMsg(`Duplicate blocked: ${found.studentName} already logged today`);
          return;
        }

        if (latest.livenessGuardOn && liveness?.status === 'SPOOF_RISK') {
          setLastLiveSyncMsg(`Blocked: suspected photo/screen spoof`);
          return;
        }

        const hasFilled = mealPred ? mealPred.isFilledPlate : true;
        if (latest.voiceEnabled && matchOutcome.confidence >= 60) {
          speakMessage(
            formatSpokenStudentRecorded(
              latest.lang,
              found.studentName,
              found.rollNumber,
              hasFilled,
              mealPred?.label
            ),
            latest.lang,
            `student-${found.id}`,
            15000
          );
        }

        if (latest.autoUpdateRosterMatch && latest.userUid && matchOutcome.confidence >= 60) {
          const thumb = await compressToThumb(studentSrc);
          const mealPayload = {
            rosterId: found.id,
            studentName: found.studentName,
            rollNumber: found.rollNumber,
            gender: found.gender,
            age: found.age,
            className: found.className,
            section: found.section,
            gradeGroup: found.gradeGroup,
            guardianName: found.guardianName,
            mealItems: mealPred ? [mealPred.label] : ['Local Verified Meal'],
            hasFilledPlate: hasFilled,
            visionVerified: true,
            matchedConfidence: matchOutcome.confidence,
            visionNote: `Local offline match (${elapsed} ms, dist ${matchOutcome.distance}${liveness ? `, ${liveness.status}` : ''})`.slice(0, 290),
            photoThumbUrl: thumb,
            dateKey: todayKey,
            notes: `Auto-updated locally (${matchOutcome.confidence}% match · 0 API quota)`,
          };

          if (!navigator.onLine) {
            await enqueueSyncItem({ kind: 'student_meal', payload: mealPayload });
            sessionLoggedIdsRef.current.add(`${todayKey}:${found.id}`);
            onQueueChanged();
            setLastLiveSyncMsg(`Queued offline: ${found.studentName}`);
          } else {
            try {
              const up = await upsertTodayStudentMeal({
                uid: latest.userUid,
                school: latest.school,
                existingRecords: latest.studentMeals,
                data: mealPayload,
              });
              sessionLoggedIdsRef.current.add(`${todayKey}:${found.id}`);
              setLastLiveSyncMsg(
                `Local ${up.action} ${found.studentName} at ${new Date().toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}`
              );
            } catch {
              await enqueueSyncItem({ kind: 'student_meal', payload: mealPayload });
              sessionLoggedIdsRef.current.add(`${todayKey}:${found.id}`);
              onQueueChanged();
              setLastLiveSyncMsg(`Queued offline: ${found.studentName}`);
            }
          }
        }
      }
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Local recognition failed.');
    } finally {
      localInFlightRef.current = false;
      setLocalScanning(false);
    }
  };

  const handleLogAllQueueFaces = async () => {
    const newMatches = queueFaces.filter(
      (f) => f.matchedRosterId && f.confidence >= 58 && (!duplicateGuardOn || !f.isDuplicateToday)
    );
    if (newMatches.length === 0) {
      onNotify('info', 'No new unlogged students detected in the queue frame.');
      return;
    }
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setQueueLogging(true);
    const todayKey = getTodayDateKey();
    const studentSrc = studentCamActive ? grabFrameFromVideo(studentVideoRef.current) || studentUrl : studentUrl;
    const thumb = await compressToThumb(studentSrc);
    let logged = 0;

    try {
      for (const face of newMatches) {
        const stu = roster.find((r) => r.id === face.matchedRosterId);
        if (!stu) continue;
        const mealPayload = {
          rosterId: stu.id,
          studentName: stu.studentName,
          rollNumber: stu.rollNumber,
          gender: stu.gender,
          age: stu.age,
          className: stu.className,
          section: stu.section,
          gradeGroup: stu.gradeGroup,
          guardianName: stu.guardianName,
          mealItems: localIdentify?.mealPrediction ? [localIdentify.mealPrediction.label] : ['Queue Verified Meal'],
          hasFilledPlate: localIdentify?.mealPrediction ? localIdentify.mealPrediction.isFilledPlate : true,
          visionVerified: true,
          matchedConfidence: face.confidence,
          visionNote: `Multi-face queue scan (${face.confidence}% match · dist ${face.distance})`.slice(0, 290),
          photoThumbUrl: thumb,
          dateKey: todayKey,
          notes: `Logged via Lunch-Rush Queue Mode`,
        };
        if (!navigator.onLine) {
          await enqueueSyncItem({ kind: 'student_meal', payload: mealPayload });
          onQueueChanged();
        } else {
          await upsertTodayStudentMeal({
            uid: userUid,
            school,
            existingRecords: studentMeals,
            data: mealPayload,
          });
        }
        sessionLoggedIdsRef.current.add(`${todayKey}:${stu.id}`);
        logged += 1;
      }
      setQueueFaces((prev) =>
        prev.map((f) =>
          newMatches.some((n) => n.matchedRosterId === f.matchedRosterId)
            ? { ...f, isDuplicateToday: true }
            : f
        )
      );
      setLastLiveSyncMsg(`Queue batch logged ${logged} student(s)`);
      onNotify('success', `Queue Mode: logged ${logged} student(s) simultaneously.`);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Queue batch logging failed.');
    } finally {
      setQueueLogging(false);
    }
  };

  const runLiveIdentifyCycle = async (force = false) => {
    const ctx = liveContextRef.current;
    if (ctx.engineMode === 'local') {
      await runLocalIdentifyCycle();
      return;
    }
    if (ctx.engineMode === 'parallel') {
      void runLocalIdentifyCycle();
      if (ctx.cloudPausedByLimit && !force) return;
    }

    if (liveInFlightRef.current) return;
    liveInFlightRef.current = true;

    try {
      const studentSrc = ctx.studentCamActive
        ? grabFrameFromVideo(studentVideoRef.current) || ctx.studentUrl
        : ctx.studentUrl;
      const mealSrc =
        ctx.layoutMode === 'dual'
          ? ctx.mealCamActive
            ? grabFrameFromVideo(mealVideoRef.current) || ctx.mealUrl
            : ctx.mealUrl
          : '';

      const [studentSig, mealSig] = await Promise.all([
        computeFrameSignature(studentSrc),
        mealSrc ? computeFrameSignature(mealSrc) : Promise.resolve(null),
      ]);

      if (!force && lastScannedSigRef.current) {
        const studentChanged = hasSignatureChanged(lastScannedSigRef.current.student, studentSig);
        const mealChanged =
          ctx.layoutMode === 'dual'
            ? hasSignatureChanged(lastScannedSigRef.current.meal, mealSig)
            : false;
        if (!studentChanged && !mealChanged) {
          setLiveSkipStatus('Cloud skipped — scene unchanged');
          return;
        }
      }

      setLiveSkipStatus('');
      setLiveScanning(true);
      setAnalysisError(null);

      const studentPayload = await urlToBase64(studentSrc);
      const mealPayload = mealSrc ? await urlToBase64(mealSrc) : null;

      const response = await fetch('/api/identify-live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentFrameBase64: studentPayload.base64,
          studentMimeType: studentPayload.mimeType,
          mealFrameBase64: mealPayload?.base64 || '',
          mealMimeType: mealPayload?.mimeType || 'image/jpeg',
          gradeGroup: ctx.gradeGroup,
          roster: ctx.roster.slice(0, 12).map((r) => ({
            id: r.id,
            studentName: r.studentName,
            rollNumber: r.rollNumber,
            gender: r.gender,
            className: r.className,
            section: r.section,
            photoThumbUrl: r.photoThumbUrl,
          })),
        }),
      });
      const json = await response.json();
      if (!response.ok) {
        const errorMsg = json.error || `Live identification failed (${response.status}).`;
        if (response.status === 429) {
          setAnalysisError(errorMsg);
          triggerRateLimitPopup(errorMsg, true);
          return;
        }
        throw new Error(errorMsg);
      }

      setCloudPausedByLimit(false);
      lastScannedSigRef.current = { student: studentSig, meal: mealSig };
      const res = json.result as LiveIdentifyResult;
      setLiveIdentify(res);

      const latest = liveContextRef.current;
      const found = res.matchedStudentId
        ? latest.roster.find((r) => r.id === res.matchedStudentId) || null
        : null;
      setMatchedStudent(found);

      if (found) {
        setStudentName(found.studentName);
        setRollNumber(found.rollNumber);
        setClassName(`${found.className}-${found.section}`);

        if (latest.autoUpdateRosterMatch && latest.userUid && res.matchConfidence >= 60) {
          const thumb = await compressToThumb(studentSrc);
          const up = await upsertTodayStudentMeal({
            uid: latest.userUid,
            school: latest.school,
            existingRecords: latest.studentMeals,
            data: {
              rosterId: found.id,
              studentName: found.studentName,
              rollNumber: found.rollNumber,
              gender: found.gender,
              age: found.age,
              className: found.className,
              section: found.section,
              gradeGroup: found.gradeGroup,
              guardianName: found.guardianName,
              mealItems: res.mealItems.slice(0, 8),
              hasFilledPlate: res.platesWithFood > 0,
              visionVerified: true,
              matchedConfidence: res.matchConfidence,
              visionNote: res.summary.slice(0, 290),
              photoThumbUrl: thumb,
              dateKey: getTodayDateKey(),
              notes: `Auto-updated by Gemini Cloud (${res.matchConfidence}% match)`,
            },
          });
          setLastLiveSyncMsg(
            `Cloud ${up.action} ${found.studentName} (Roll ${found.rollNumber}) at ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Live detection error.';
      setAnalysisError(msg);
      if (liveContextRef.current.engineMode === 'cloud') {
        setLiveAutoActive(false);
      }
    } finally {
      liveInFlightRef.current = false;
      setLiveScanning(false);
    }
  };

  useEffect(() => {
    if (!liveAutoActive) return;
    lastScannedSigRef.current = null;
    if (engineMode === 'local') {
      void runLocalIdentifyCycle();
      const localTimer = window.setInterval(() => {
        void runLocalIdentifyCycle();
      }, 2200);
      return () => window.clearInterval(localTimer);
    }
    if (engineMode === 'parallel') {
      void runLocalIdentifyCycle();
      void runLiveIdentifyCycle(true);
      const localTimer = window.setInterval(() => {
        void runLocalIdentifyCycle();
      }, 2500);
      const cloudTimer = window.setInterval(() => {
        if (!liveContextRef.current.cloudPausedByLimit) {
          void runLiveIdentifyCycle(false);
        }
      }, 15000);
      return () => {
        window.clearInterval(localTimer);
        window.clearInterval(cloudTimer);
      };
    }
    void runLiveIdentifyCycle(true);
    const cloudTimer = window.setInterval(() => {
      void runLiveIdentifyCycle(false);
    }, 15000);
    return () => window.clearInterval(cloudTimer);
  }, [liveAutoActive, engineMode]);

  const handleSwitchEngine = (next: DetectionEngine) => {
    setEngineMode(next);
    setAnalysisError(null);
    setLiveSkipStatus('');
    if (next !== 'cloud') setCloudPausedByLimit(false);
    onNotify(
      'info',
      next === 'local'
        ? 'Switched to Local Free Engine (0 API quota, runs offline).'
        : next === 'parallel'
        ? 'Switched to Parallel Mode (Local Free + Gemini Cloud side by side).'
        : 'Switched to Gemini Cloud Vision.'
    );
  };

  const handleToggleLiveAuto = () => {
    if (liveAutoActive) {
      setLiveAutoActive(false);
      setLiveSkipStatus('');
      onNotify('info', 'Live auto-detection stopped.');
      return;
    }
    setLiveSkipStatus('');
    setLiveAutoActive(true);
    onNotify(
      'info',
      engineMode === 'local'
        ? 'Local Free Auto-Detect started (0 API quota).'
        : engineMode === 'parallel'
        ? 'Parallel Auto-Detect started (Local Free + Gemini Cloud side by side).'
        : 'Gemini Cloud Auto-Detect started (15s interval, skips unchanged frames).'
    );
  };

  const stopStream = (which: 'meal' | 'student') => {
    if (which === 'meal') {
      mealStreamRef.current?.getTracks().forEach((t) => t.stop());
      mealStreamRef.current = null;
      setMealCamActive(false);
    } else {
      studentStreamRef.current?.getTracks().forEach((t) => t.stop());
      studentStreamRef.current = null;
      setStudentCamActive(false);
    }
  };

  const startCamera = async (which: 'meal' | 'student') => {
    setAnalysisError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setAnalysisError('Camera access is not supported in this browser. Upload photos instead.');
      return;
    }
    const desiredId = which === 'meal' ? mealDeviceId : studentDeviceId;
    try {
      const constraints: MediaStreamConstraints = {
        video: desiredId
          ? { deviceId: { exact: desiredId }, width: { ideal: 960 }, height: { ideal: 720 } }
          : { facingMode: which === 'meal' ? 'environment' : 'user', width: { ideal: 960 }, height: { ideal: 720 } },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      void refreshDevices();
      if (which === 'meal') {
        mealStreamRef.current = stream;
        setMealCamActive(true);
        requestAnimationFrame(() => {
          if (mealVideoRef.current) {
            mealVideoRef.current.srcObject = stream;
            void mealVideoRef.current.play();
          }
        });
      } else {
        studentStreamRef.current = stream;
        setStudentCamActive(true);
        requestAnimationFrame(() => {
          if (studentVideoRef.current) {
            studentVideoRef.current.srcObject = stream;
            void studentVideoRef.current.play();
          }
        });
      }
    } catch (err) {
      setAnalysisError(
        err instanceof Error
          ? `Could not open Camera ${which === 'meal' ? '1' : '2'} (${err.message}). Upload a photo or use a preset.`
          : 'Could not access camera.'
      );
    }
  };

  const grabFrameFromVideo = (video: HTMLVideoElement | null): string | null => {
    if (!video || video.readyState < 2) return null;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.86);
  };

  const handleManualSnapshot = (which: 'meal' | 'student') => {
    const snap = grabFrameFromVideo(which === 'meal' ? mealVideoRef.current : studentVideoRef.current);
    if (!snap) return;
    if (which === 'meal') {
      setMealUrl(snap);
      setMealLabel('Camera 1 Snapshot');
      setMealPresetId('camera');
      setMealImgFailed(false);
      setMealResult(null);
      stopStream('meal');
    } else {
      setStudentUrl(snap);
      setStudentLabel('Camera 2 Snapshot');
      setStudentImgFailed(false);
      setStudentResult(null);
      stopStream('student');
    }
    setSavedFlag(false);
  };

  const handleSelectMealPreset = (presetId: string) => {
    const preset = SCENE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    stopStream('meal');
    setMealPresetId(preset.id);
    setMealUrl(preset.imageUrl);
    setMealLabel(preset.label);
    setGradeGroup(preset.gradeGroup);
    setSensors({ ...preset.sensors });
    setMealImgFailed(false);
    setMealResult(null);
    setSavedFlag(false);
    setAnalysisError(null);
  };

  const handleUpload = (which: 'meal' | 'student', e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setAnalysisError('Please upload a JPEG, PNG, or WebP photo.');
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setAnalysisError('Photo must be smaller than 6 MB.');
      return;
    }
    stopStream(which);
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (which === 'meal') {
        setMealUrl(dataUrl);
        setMealLabel(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
        setMealPresetId('upload');
        setMealImgFailed(false);
        setMealResult(null);
      } else {
        setStudentUrl(dataUrl);
        setStudentLabel(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
        setStudentImgFailed(false);
        setStudentResult(null);
      }
      setSavedFlag(false);
      setAnalysisError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const callInspectApi = async (
    imageData: { base64: string; mimeType: string },
    mode: 'meal_quality' | 'student_attendance'
  ): Promise<VisionInspectionResult> => {
    const response = await fetch('/api/inspect-meal', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: imageData.base64,
        mimeType: imageData.mimeType,
        mode,
        gradeGroup,
        sensors,
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      const errMsg = data.error || `Inspection failed (HTTP ${response.status}).`;
      if (response.status === 429) {
        triggerRateLimitPopup(errMsg, false);
      }
      throw new Error(errMsg);
    }
    return data.result as VisionInspectionResult;
  };

  const handleInspectSimultaneously = async () => {
    setIsAnalyzing(true);
    setAnalysisError(null);
    setSavedFlag(false);

    try {
      // Grab live video frames on the fly without forcing user to stop streams first
      let activeMealSrc = mealUrl;
      if (mealCamActive) {
        const snap = grabFrameFromVideo(mealVideoRef.current);
        if (snap) {
          activeMealSrc = snap;
          setMealUrl(snap);
          setMealLabel('Cam 1 Live Capture');
          setMealImgFailed(false);
        }
      }

      let activeStudentSrc = studentUrl;
      if (layoutMode === 'dual' && studentCamActive) {
        const snap = grabFrameFromVideo(studentVideoRef.current);
        if (snap) {
          activeStudentSrc = snap;
          setStudentUrl(snap);
          setStudentLabel('Cam 2 Live Capture');
          setStudentImgFailed(false);
        }
      }

      if (layoutMode === 'dual') {
        const [mealPayload, studentPayload] = await Promise.all([
          urlToBase64(activeMealSrc),
          urlToBase64(activeStudentSrc),
        ]);
        const [mealRes, studentRes] = await Promise.all([
          callInspectApi(mealPayload, 'meal_quality'),
          callInspectApi(studentPayload, 'student_attendance'),
        ]);
        setMealResult(mealRes);
        setStudentResult(studentRes);
        setMenuCheck(
          verifyMealAgainstMenu({
            menu: loadLocalWeeklyMenu(school?.id || 'default'),
            gradeGroup,
            detectedItems: mealRes.foodItems,
            plateWeightG: sensors.plateWeightG,
            caloriesEstimate: mealRes.caloriesEstimate,
            proteinEstimateG: mealRes.proteinEstimateG,
          })
        );
        setShowBoxes(true);
        onNotify(
          mealRes.status === 'CRITICAL'
            ? 'error'
            : mealRes.status === 'WARNING'
            ? 'info'
            : 'success',
          `Both cameras analyzed · Meal ${mealRes.overallScore}/100 · ${studentRes.studentsDetected} student(s) & ${studentRes.platesWithFood} filled plate(s)`
        );
      } else {
        const mealPayload = await urlToBase64(activeMealSrc);
        const mealRes = await callInspectApi(mealPayload, 'meal_quality');
        setMealResult(mealRes);
        setStudentResult(null);
        setMenuCheck(
          verifyMealAgainstMenu({
            menu: loadLocalWeeklyMenu(school?.id || 'default'),
            gradeGroup,
            detectedItems: mealRes.foodItems,
            plateWeightG: sensors.plateWeightG,
            caloriesEstimate: mealRes.caloriesEstimate,
            proteinEstimateG: mealRes.proteinEstimateG,
          })
        );
        setShowBoxes(true);
        onNotify(
          mealRes.status === 'CRITICAL' ? 'error' : mealRes.status === 'WARNING' ? 'info' : 'success',
          `Inspection complete: ${mealRes.status} (${mealRes.overallScore}/100)`
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze camera feeds.';
      setAnalysisError(msg);
      onNotify('error', msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveAll = async (forceAlert: boolean) => {
    if (!mealResult) return;
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setIsSaving(true);
    try {
      const studentsDetected = studentResult
        ? studentResult.studentsDetected
        : mealResult.studentsDetected;
      const platesWithFood = studentResult
        ? studentResult.platesWithFood
        : mealResult.platesWithFood;
      const emptyPlates = studentResult ? studentResult.emptyPlates : mealResult.emptyPlates;

      const mergedResult: VisionInspectionResult = {
        ...mealResult,
        studentsDetected,
        platesWithFood,
        emptyPlates,
      };

      const shouldAlert =
        forceAlert ||
        (autoSendAlert && (mealResult.status === 'WARNING' || mealResult.status === 'CRITICAL'));
      const shouldLogAttendance =
        autoLogAttendance && (studentsDetected > 0 || platesWithFood > 0);

      const bundlePayload = {
        sourceLabel: layoutMode === 'dual' ? `${mealLabel} + Cam 2` : mealLabel,
        mode: 'meal_quality' as const,
        gradeGroup,
        sensors,
        result: mergedResult,
        dispatchAlert: shouldAlert,
        recipientRole,
        recordAttendance: shouldLogAttendance,
        mealType: mealResult.foodItems.slice(0, 3).join(', ') || 'Mid-Day Meal',
      };

      if (shouldAlert && voiceEnabled) {
        speakMessage(
          formatSpokenAlert(
            lang,
            mealResult.status === 'CRITICAL' ? 'CRITICAL' : 'WARNING',
            mealResult.alertTitle || mealResult.mealSummary
          ),
          lang,
          `save-alert-${mealResult.status}`,
          10000
        );
      }

      if (!navigator.onLine) {
        await enqueueSyncItem({ kind: 'inspection_bundle', payload: bundlePayload });
        onQueueChanged();
        setSavedFlag(true);
        onNotify('info', 'Offline: inspection queued locally and will auto-sync when online.');
        return;
      }

      const outcome = await saveInspectionBundle({
        uid: userUid,
        school,
        ...bundlePayload,
      });

      const savedParts = ['Inspection saved'];
      if (outcome.alertId) savedParts.push(`alert sent to ${recipientRole}`);
      if (outcome.attendanceId) savedParts.push(`${platesWithFood} plate(s) logged`);

      // If user filled in student details in Dual mode, also save the individual student meal photo record!
      if (layoutMode === 'dual' && studentName.trim() && rollNumber.trim()) {
        const srcForThumb = studentResult ? studentUrl : mealUrl;
        const photoThumbUrl = await compressToThumb(srcForThumb);
        await createStudentMealRecord({
          uid: userUid,
          school,
          data: {
            rosterId: matchedStudent?.id || '',
            studentName: studentName.trim(),
            rollNumber: rollNumber.trim(),
            gender: matchedStudent?.gender || 'Male',
            age: matchedStudent?.age ?? 9,
            className: matchedStudent?.className || className.trim() || 'Class 4',
            section: matchedStudent?.section || 'A',
            gradeGroup: matchedStudent?.gradeGroup || gradeGroup,
            guardianName: matchedStudent?.guardianName || '',
            mealItems: mealResult.foodItems.slice(0, 8),
            hasFilledPlate: platesWithFood > 0,
            visionVerified: true,
            matchedConfidence: liveIdentify?.matchConfidence ?? 0,
            visionNote: (studentResult?.mealSummary || mealResult.mealSummary).slice(0, 290),
            photoThumbUrl,
            dateKey: getTodayDateKey(),
            notes: `Dual-camera capture · Meal quality ${mealResult.overallScore}/100`,
          },
        });
        savedParts.push(`student record saved (${studentName.trim()})`);
        setStudentName('');
        setRollNumber('');
      }

      setSavedFlag(true);
      onNotify('success', savedParts.join(' · '));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save capture.');
    } finally {
      setIsSaving(false);
    }
  };

  const updateSensor = <K extends keyof SensorReadings>(key: K, value: number) => {
    setSensors((prev) => ({ ...prev, [key]: value }));
  };

  const hasAnyResult = Boolean(mealResult || studentResult);

  return (
    <div className="space-y-6">
      {/* Header & Camera Layout Toggle */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {school ? `${school.name} · ${school.district}` : 'Govt. Primary School Rampur · Varanasi'}
            <span className="mx-1.5 text-slate-300" aria-hidden="true">/</span>
            <span className="font-mono">{school?.deviceId || 'PD-NODE-VNS-014'}</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            {t.stationTitle}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Engine Mode Switcher: Local Free | Parallel | Gemini Cloud */}
          <div
            className="flex items-center gap-0.5 p-1 bg-slate-200/70 rounded-md"
            role="group"
            aria-label="Vision engine mode"
          >
            {(
              [
                { id: 'local', label: t.engineLocal, icon: Cpu },
                { id: 'parallel', label: t.engineParallel, icon: Layers },
                { id: 'cloud', label: t.engineCloud, icon: ScanSearch },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = engineMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSwitchEngine(opt.id)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-3 h-3" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onOpenTraining}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <GraduationCap className="w-3.5 h-3.5" />
            {t.trainModels}
          </button>

          <button
            type="button"
            onClick={handleToggleLiveAuto}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              liveAutoActive
                ? 'bg-red-700 text-white hover:bg-red-800'
                : 'bg-teal-700 text-white hover:bg-teal-800'
            }`}
          >
            {liveAutoActive ? (
              <>
                <Square className="w-3.5 h-3.5 fill-current" />
                {t.stopAuto}
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                {t.startAuto}
              </>
            )}
          </button>

          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setLayoutMode('dual')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                layoutMode === 'dual' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.dualCam}
            </button>
            <button
              type="button"
              onClick={() => {
                stopStream('student');
                setLayoutMode('single');
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                layoutMode === 'single' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.singleCam}
            </button>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
            <button
              type="button"
              onClick={() => setQueueMode(false)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                !queueMode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.singleStudent}
            </button>
            <button
              type="button"
              onClick={() => setQueueMode(true)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                queueMode ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.queueMode}
            </button>
          </div>
        </div>
      </div>

      {/* Main Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-[310px_1fr] gap-6 items-start">
        {/* Left: IoT Sensors & Meal Quality Presets */}
        <aside className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          <div className="p-4 space-y-2">
            <h2 className="text-xs font-semibold text-slate-900">Cam 1 Meal Sample Preset</h2>
            <div className="space-y-1.5">
              {SCENE_PRESETS.slice(0, 2).map((preset) => {
                const active = mealPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectMealPreset(preset.id)}
                    className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'bg-teal-50 border-teal-600 text-teal-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold leading-snug">{preset.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                      {preset.shortDesc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="p-4 space-y-2">
            <label className="block text-xs font-semibold text-slate-900">PM POSHAN Norm</label>
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-md">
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
                  className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                    gradeGroup === item.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 tabular-nums">
              Target: {nutritionNorm.calories} kcal · {nutritionNorm.proteinG} g protein · ≥ {minWeight} g
            </p>
          </div>

          {/* IoT Sensors */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">Edge IoT Sensor Readings</h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {breaches.length === 0 ? 'All nominal' : `${breaches.length} breach`}
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Thermometer className="w-3.5 h-3.5 text-slate-400" />
                  Serving Temp
                </span>
                <span className={`font-mono tabular-nums font-medium ${sensors.temperatureC < 60 ? 'text-red-700' : 'text-slate-900'}`}>
                  {sensors.temperatureC} °C
                </span>
              </div>
              <input type="range" min={25} max={90} value={sensors.temperatureC} onChange={(e) => updateSensor('temperatureC', Number(e.target.value))} className="w-full sensor-slider" />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Wind className="w-3.5 h-3.5 text-slate-400" />
                  Spoilage VOC
                </span>
                <span className={`font-mono tabular-nums font-medium ${sensors.gasVocPpm > 120 ? 'text-red-700' : 'text-slate-900'}`}>
                  {sensors.gasVocPpm} ppm
                </span>
              </div>
              <input type="range" min={10} max={300} value={sensors.gasVocPpm} onChange={(e) => updateSensor('gasVocPpm', Number(e.target.value))} className="w-full sensor-slider" />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Droplets className="w-3.5 h-3.5 text-slate-400" />
                  Water TDS
                </span>
                <span className={`font-mono tabular-nums font-medium ${sensors.waterTdsPpm > 500 ? 'text-amber-700' : 'text-slate-900'}`}>
                  {sensors.waterTdsPpm} ppm
                </span>
              </div>
              <input type="range" min={50} max={900} step={5} value={sensors.waterTdsPpm} onChange={(e) => updateSensor('waterTdsPpm', Number(e.target.value))} className="w-full sensor-slider" />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Droplets className="w-3.5 h-3.5 text-slate-400" />
                  Humidity
                </span>
                <span className={`font-mono tabular-nums font-medium ${sensors.humidityPct > 78 ? 'text-amber-700' : 'text-slate-900'}`}>
                  {sensors.humidityPct} %
                </span>
              </div>
              <input type="range" min={20} max={98} value={sensors.humidityPct} onChange={(e) => updateSensor('humidityPct', Number(e.target.value))} className="w-full sensor-slider" />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Scale className="w-3.5 h-3.5 text-slate-400" />
                  Load Cell Weight
                </span>
                <span className={`font-mono tabular-nums font-medium ${sensors.plateWeightG < minWeight ? 'text-red-700' : 'text-slate-900'}`}>
                  {sensors.plateWeightG} g
                </span>
              </div>
              <input type="range" min={80} max={700} step={5} value={sensors.plateWeightG} onChange={(e) => updateSensor('plateWeightG', Number(e.target.value))} className="w-full sensor-slider" />
            </div>

            <div className="flex items-center justify-between pt-1.5 border-t border-slate-100 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-700">
                <Hand className="w-3.5 h-3.5 text-slate-400" />
                Handwash Cycles
              </span>
              <div className="flex items-center gap-2">
                <span className="font-mono tabular-nums font-medium text-slate-900">
                  {sensors.handwashCount}
                </span>
                <button
                  type="button"
                  onClick={() => updateSensor('handwashCount', sensors.handwashCount + 1)}
                  className="px-2 py-0.5 text-[11px] font-medium border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                >
                  +1
                </button>
              </div>
            </div>
          </div>

          <div className="p-4">
            <button
              type="button"
              disabled={isAnalyzing}
              onClick={handleInspectSimultaneously}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {layoutMode === 'dual' ? 'Inspecting Both...' : 'Inspecting Frame...'}
                </>
              ) : (
                <>
                  <ScanSearch className="w-4 h-4" />
                  {layoutMode === 'dual' ? 'Capture & Inspect Both' : 'Run Vision Inspection'}
                </>
              )}
            </button>
          </div>
        </aside>

        {/* Right: Synchronized Camera Viewport(s) + Unified Findings */}
        <div className="space-y-6 min-w-0">
          {/* Control Strip */}
          {hasAnyResult && (
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setShowBoxes((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {showBoxes ? 'Hide Bounding Boxes' : 'Show Bounding Boxes'}
              </button>
            </div>
          )}

          {/* Camera Grid */}
          <div className={layoutMode === 'dual' ? 'grid grid-cols-1 md:grid-cols-2 gap-4 items-stretch' : 'block'}>
            {/* Camera 1: Overhead Meal Quality */}
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
              <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-2 text-xs">
                  <Camera className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span className="font-semibold text-slate-900 whitespace-nowrap">Camera 1 · Meal Plate</span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => mealFileRef.current?.click()}
                    className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                  >
                    <Upload className="w-3 h-3 inline mr-1" />
                    Upload
                  </button>
                  <input ref={mealFileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleUpload('meal', e)} className="hidden" />
                  {mealCamActive ? (
                    <button
                      type="button"
                      onClick={() => stopStream('meal')}
                      className="px-2 py-1 text-[11px] font-medium text-red-700 border border-red-300 rounded hover:bg-red-50 cursor-pointer"
                    >
                      Stop
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => startCamera('meal')}
                      className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                    >
                      <Video className="w-3 h-3 inline mr-1" />
                      Live
                    </button>
                  )}
                </div>
              </div>

              {videoDevices.length > 1 && (
                <div className="px-3.5 py-1.5 bg-slate-50 border-b border-slate-100">
                  <select
                    aria-label="Camera 1 device"
                    value={mealDeviceId}
                    onChange={(e) => setMealDeviceId(e.target.value)}
                    className="w-full text-[11px] bg-white border border-slate-300 rounded px-2 py-1 text-slate-700"
                  >
                    {videoDevices.map((d, idx) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Webcam ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className={`relative bg-slate-900 ${layoutMode === 'dual' ? 'aspect-[4/3]' : 'aspect-[4/3] max-h-[500px]'} w-full flex items-center justify-center overflow-hidden`}>
                {mealCamActive ? (
                  <>
                    <video ref={mealVideoRef} playsInline muted className="w-full h-full object-cover" />
                    {localIdentify?.mealPrediction && showBoxes && (
                      <div className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-slate-900/85 border border-white/20 text-white text-[11px] font-mono pointer-events-none">
                        {localIdentify.mealPrediction.label} · {localIdentify.mealPrediction.confidence}%
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => handleManualSnapshot('meal')}
                      className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 rounded hover:bg-teal-800 shadow cursor-pointer whitespace-nowrap"
                    >
                      Freeze Frame
                    </button>
                  </>
                ) : mealImgFailed ? (
                  <div className="text-slate-300 text-xs text-center p-6">Image unavailable</div>
                ) : (
                  <div className="relative w-full h-full">
                    <img
                      src={mealUrl}
                      alt={mealLabel}
                      referrerPolicy="no-referrer"
                      onError={() => setMealImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                    {localIdentify?.mealPrediction && showBoxes && (
                      <div className="absolute top-2.5 left-2.5 px-2 py-1 rounded bg-slate-900/85 border border-white/20 text-white text-[11px] font-mono pointer-events-none">
                        {localIdentify.mealPrediction.label} · {localIdentify.mealPrediction.confidence}%
                      </div>
                    )}
                    {mealResult && showBoxes && mealResult.detections.length > 0 && (
                      <DetectionOverlays detections={mealResult.detections} />
                    )}
                    {isAnalyzing && (
                      <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center text-white">
                        <Loader2 className="w-6 h-6 animate-spin mb-1.5" />
                        <span className="text-xs font-medium">Checking meal quality...</span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="px-3.5 py-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 mt-auto">
                <span className="truncate">{mealLabel}</span>
                <div className="flex items-center gap-2 ml-auto">
                  {mealQuality && !mealQuality.ok && (
                    <span className="text-amber-700 font-medium whitespace-nowrap">
                      {mealQuality.issues[0] === 'BLURRY' ? 'Blurry' : 'Low light'}
                    </span>
                  )}
                  {mealResult && (
                    <span
                      className={`font-mono font-semibold whitespace-nowrap ${
                        mealResult.status === 'PASS'
                          ? 'text-emerald-700'
                          : mealResult.status === 'WARNING'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {mealResult.status} · {mealResult.overallScore}/100
                    </span>
                  )}
                </div>
              </div>
            </section>

            {/* Camera 2: Student Holding Plate */}
            {layoutMode === 'dual' && (
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
                <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="min-w-0 flex items-center gap-2 text-xs">
                    <Camera className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                    <span className="font-semibold text-slate-900 whitespace-nowrap">Camera 2 · Student &amp; Plate</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => studentFileRef.current?.click()}
                      className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                    >
                      <Upload className="w-3 h-3 inline mr-1" />
                      Upload
                    </button>
                    <input ref={studentFileRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => handleUpload('student', e)} className="hidden" />
                    {studentCamActive ? (
                      <button
                        type="button"
                        onClick={() => stopStream('student')}
                        className="px-2 py-1 text-[11px] font-medium text-red-700 border border-red-300 rounded hover:bg-red-50 cursor-pointer"
                      >
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => startCamera('student')}
                        className="px-2 py-1 text-[11px] font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                      >
                        <Video className="w-3 h-3 inline mr-1" />
                        Live
                      </button>
                    )}
                  </div>
                </div>

                {videoDevices.length > 1 && (
                  <div className="px-3.5 py-1.5 bg-slate-50 border-b border-slate-100">
                    <select
                      aria-label="Camera 2 device"
                      value={studentDeviceId}
                      onChange={(e) => setStudentDeviceId(e.target.value)}
                      className="w-full text-[11px] bg-white border border-slate-300 rounded px-2 py-1 text-slate-700"
                    >
                      {videoDevices.map((d, idx) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Webcam ${idx + 1}`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="relative bg-slate-900 aspect-[4/3] w-full flex items-center justify-center overflow-hidden">
                  {studentCamActive ? (
                    <>
                      <video ref={studentVideoRef} playsInline muted className="w-full h-full object-cover" />
                      {showBoxes && queueMode && queueFaces.length > 0 ? (
                        <DetectionOverlays
                          detections={queueFaces.map((f) => ({
                            label: f.matchedRosterId
                              ? `${f.matchedName}${f.rollNumber ? ` #${f.rollNumber}` : ''} (${f.confidence}%)${f.isDuplicateToday ? ' · Logged' : ''}`
                              : `Unknown (${f.distance})`,
                            category: !f.matchedRosterId
                              ? 'STUDENT'
                              : f.isDuplicateToday
                              ? 'EMPTY_PLATE'
                              : 'FILLED_PLATE',
                            box_2d: f.box,
                          }))}
                        />
                      ) : (
                        localIdentify?.studentBox && showBoxes && (
                          <DetectionOverlays
                            detections={[
                              {
                                label: localMatchedStudent
                                  ? `${localMatchedStudent.studentName} · Roll ${localMatchedStudent.rollNumber} (${localIdentify.matchConfidence}%)`
                                  : `Face (${localIdentify.distance})`,
                                category: duplicateBlockedName
                                  ? 'EMPTY_PLATE'
                                  : localMatchedStudent
                                  ? 'FILLED_PLATE'
                                  : 'STUDENT',
                                box_2d: localIdentify.studentBox,
                              },
                            ]}
                          />
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => handleManualSnapshot('student')}
                        className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded hover:bg-blue-800 shadow cursor-pointer whitespace-nowrap"
                      >
                        Freeze Frame
                      </button>
                    </>
                  ) : studentImgFailed ? (
                    <div className="text-slate-300 text-xs text-center p-6">Image unavailable</div>
                  ) : (
                    <div className="relative w-full h-full">
                      <img
                        src={studentUrl}
                        alt={studentLabel}
                        referrerPolicy="no-referrer"
                        onError={() => setStudentImgFailed(true)}
                        className="w-full h-full object-cover"
                      />
                      {showBoxes && queueMode && queueFaces.length > 0 ? (
                        <DetectionOverlays
                          detections={queueFaces.map((f) => ({
                            label: f.matchedRosterId
                              ? `${f.matchedName}${f.rollNumber ? ` #${f.rollNumber}` : ''} (${f.confidence}%)${f.isDuplicateToday ? ' · Logged' : ''}`
                              : `Unknown (${f.distance})`,
                            category: !f.matchedRosterId
                              ? 'STUDENT'
                              : f.isDuplicateToday
                              ? 'EMPTY_PLATE'
                              : 'FILLED_PLATE',
                            box_2d: f.box,
                          }))}
                        />
                      ) : (
                        localIdentify?.studentBox && showBoxes && (
                          <DetectionOverlays
                            detections={[
                              {
                                label: localMatchedStudent
                                  ? `${localMatchedStudent.studentName} · Roll ${localMatchedStudent.rollNumber} (${localIdentify.matchConfidence}%)`
                                  : `Face (${localIdentify.distance})`,
                                category: duplicateBlockedName
                                  ? 'EMPTY_PLATE'
                                  : localMatchedStudent
                                  ? 'FILLED_PLATE'
                                  : 'STUDENT',
                                box_2d: localIdentify.studentBox,
                              },
                            ]}
                          />
                        )
                      )}
                      {studentResult && showBoxes && studentResult.detections.length > 0 && (
                        <DetectionOverlays detections={studentResult.detections} />
                      )}
                      {isAnalyzing && (
                        <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center text-white">
                          <Loader2 className="w-6 h-6 animate-spin mb-1.5" />
                          <span className="text-xs font-medium">Counting students &amp; plates...</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="px-3.5 py-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 mt-auto">
                  <span className="truncate">{studentLabel}</span>
                  <div className="flex items-center gap-2 ml-auto">
                    {studentQuality && !studentQuality.ok && (
                      <span className="text-amber-700 font-medium whitespace-nowrap">
                        {studentQuality.issues[0].replace(/_/g, ' ').toLowerCase()}
                      </span>
                    )}
                    {livenessResult && (
                      <span
                        className={`font-mono font-semibold whitespace-nowrap ${
                          livenessResult.status === 'LIVE'
                            ? 'text-emerald-700'
                            : livenessResult.status === 'SPOOF_RISK'
                            ? 'text-red-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {livenessResult.status === 'SPOOF_RISK' ? 'Spoof Risk' : livenessResult.status === 'LIVE' ? 'Live' : 'Static'}
                      </span>
                    )}
                    {studentResult && (
                      <span className="font-mono font-semibold text-blue-800 whitespace-nowrap">
                        {studentResult.studentsDetected} students · {studentResult.platesWithFood} filled
                      </span>
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>

          {analysisError && (
            <div className="px-4 py-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{analysisError}</span>
            </div>
          )}

          {/* Live Auto-Detect Results (Single or Parallel Side-by-Side) */}
          {(liveAutoActive || liveIdentify || localIdentify) && (
            <section className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-slate-900">
                  <UserCheck className="w-4 h-4 text-teal-700" />
                  <span>
                    {engineMode === 'parallel'
                      ? 'Parallel Engine Comparison (Local Free + Gemini Cloud)'
                      : engineMode === 'local'
                      ? 'Local Free Engine (Offline · 0 API Quota)'
                      : 'Gemini Cloud Vision'}
                  </span>
                  {(liveScanning || localScanning) && (
                    <span className="text-[11px] font-normal text-slate-500">· Scanning...</span>
                  )}
                  {liveSkipStatus && !liveScanning && engineMode !== 'local' && (
                    <span className="text-[11px] font-normal text-slate-500">· {liveSkipStatus}</span>
                  )}
                  {lastLiveSyncMsg && (
                    <span className="text-[11px] font-normal text-teal-700">· {lastLiveSyncMsg}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={liveScanning || localScanning}
                    onClick={() => void runLiveIdentifyCycle(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded border border-slate-200 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <ScanSearch className="w-3 h-3" />
                    Scan Now
                  </button>
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={autoUpdateRosterMatch}
                      onChange={(e) => setAutoUpdateRosterMatch(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Auto-update daily meal record
                  </label>
                </div>
              </div>

              <div className={engineMode === 'parallel' ? 'grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100' : 'pt-2 border-t border-slate-100'}>
                {/* Column 1: Local Free Engine */}
                {(engineMode === 'local' || engineMode === 'parallel') && (
                  <div className="p-3.5 rounded-md bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        <Cpu className="w-3.5 h-3.5 text-teal-700" />
                        1. Local Free Engine
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {localIdentify ? `${localIdentify.inferenceMs} ms · 0 quota` : 'Ready'}
                      </span>
                    </div>

                    {localMatchedStudent && localIdentify ? (
                      <div className="space-y-1">
                        <div className="font-semibold text-slate-900">
                          {localMatchedStudent.studentName}{' '}
                          <span className="font-mono text-teal-800">
                            Roll {localMatchedStudent.rollNumber} ({localIdentify.matchConfidence}%)
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {localMatchedStudent.gender} · {localMatchedStudent.className}-{localMatchedStudent.section}
                          {' · '}dist {localIdentify.distance}
                        </div>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-600">
                        {localIdentify?.matchReason ||
                          `${localFaceSamples.length} face sample(s) loaded. Click Scan Now or Start Auto-Detect.`}
                      </p>
                    )}

                    <div className="pt-2 border-t border-slate-200/70 space-y-1">
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span>{t.matchSensitivity} ({t.strictLabel} ↔ {t.fastLabel})</span>
                        <span className="font-mono tabular-nums font-medium text-slate-900">
                          {matchThreshold.toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.4}
                        max={0.68}
                        step={0.02}
                        value={matchThreshold}
                        onChange={(e) => setMatchThreshold(Number(e.target.value))}
                        className="w-full sensor-slider"
                      />
                    </div>

                    <div className="pt-1.5 border-t border-slate-200/70 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-700">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={qualityGuardOn}
                          onChange={(e) => setQualityGuardOn(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        Quality Guard
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={livenessGuardOn}
                          onChange={(e) => setLivenessGuardOn(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        Liveness Check
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={duplicateGuardOn}
                          onChange={(e) => setDuplicateGuardOn(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        No Duplicate
                      </label>
                    </div>

                    {duplicateBlockedName && (
                      <div className="px-2.5 py-1.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                        Duplicate blocked: <strong>{duplicateBlockedName}</strong> is already logged for today&apos;s meal.
                      </div>
                    )}

                    {studentQuality && !studentQuality.ok && (
                      <div className="px-2.5 py-1.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                        Camera Guard: {studentQuality.message}
                      </div>
                    )}

                    {livenessResult && livenessResult.status === 'SPOOF_RISK' && (
                      <div className="px-2.5 py-1.5 rounded bg-red-50 border border-red-200 text-[11px] text-red-900">
                        Liveness Alert: {livenessResult.reason}
                      </div>
                    )}

                    {queueMode && queueFaces.length > 0 && (
                      <div className="pt-2 border-t border-slate-200/70 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-slate-900">
                            Queue Frame ({queueFaces.length} face(s))
                          </span>
                          <button
                            type="button"
                            disabled={queueLogging}
                            onClick={() => void handleLogAllQueueFaces()}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-teal-700 text-white rounded hover:bg-teal-800 disabled:opacity-50 cursor-pointer"
                          >
                            {queueLogging ? 'Logging...' : 'Log All New'}
                          </button>
                        </div>
                        <div className="space-y-1 max-h-28 overflow-y-auto">
                          {queueFaces.map((f) => (
                            <div key={f.id} className="flex items-center justify-between text-[11px] px-2 py-1 bg-white border border-slate-200 rounded">
                              <span className="truncate font-medium text-slate-800">
                                {f.matchedRosterId ? `${f.matchedName} (Roll ${f.rollNumber})` : 'Unmatched Face'}
                              </span>
                              <span className={`font-mono whitespace-nowrap ml-2 ${f.isDuplicateToday ? 'text-amber-700' : f.matchedRosterId ? 'text-emerald-700' : 'text-slate-400'}`}>
                                {f.isDuplicateToday ? 'Already Logged' : f.matchedRosterId ? `${f.confidence}%` : `${f.distance}`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="pt-1.5 border-t border-slate-200/70 text-[11px] text-slate-700 flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <strong>Meal class:</strong>{' '}
                        {localIdentify?.mealPrediction
                          ? `${localIdentify.mealPrediction.label} (${localIdentify.mealPrediction.confidence}%)`
                          : localMealSamples.length === 0
                          ? 'No meal samples trained yet'
                          : 'Waiting for scan'}
                      </span>
                      <button
                        type="button"
                        onClick={onOpenTraining}
                        className="text-teal-700 hover:underline font-medium cursor-pointer"
                      >
                        Train
                      </button>
                    </div>

                    {menuCheck && !menuCheck.compliant && (
                      <div className="px-2.5 py-1.5 rounded bg-amber-50 border border-amber-200 text-[11px] text-amber-900 space-y-0.5">
                        <div className="font-semibold">Menu Check ({menuCheck.day}): {menuCheck.expectedTitle}</div>
                        {menuCheck.warnings.map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Column 2: Gemini Cloud Engine */}
                {(engineMode === 'cloud' || engineMode === 'parallel') && (
                  <div className="p-3.5 rounded-md bg-white border border-slate-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                        <ScanSearch className="w-3.5 h-3.5 text-slate-700" />
                        2. Gemini Cloud Vision
                      </span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {cloudPausedByLimit ? 'Paused (429 limit)' : 'gemini-3.5-flash-lite'}
                      </span>
                    </div>

                    {cloudPausedByLimit ? (
                      <div className="flex items-center justify-between gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded px-2.5 py-2">
                        <span>Cloud quota reached. Local Free remains active.</span>
                        <button
                          type="button"
                          onClick={() => handleSwitchEngine('local')}
                          className="font-semibold underline cursor-pointer shrink-0"
                        >
                          Use Local
                        </button>
                      </div>
                    ) : matchedStudent && liveIdentify ? (
                      <div className="space-y-1">
                        <div className="font-semibold text-slate-900">
                          {matchedStudent.studentName}{' '}
                          <span className="font-mono text-teal-800">
                            Roll {matchedStudent.rollNumber} ({liveIdentify.matchConfidence}%)
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600">
                          Meal: {liveIdentify.mealItems.length > 0 ? liveIdentify.mealItems.join(', ') : 'None visible'}
                          {' · '}Score {liveIdentify.mealQualityScore}/100 ({liveIdentify.mealStatus})
                        </div>
                      </div>
                    ) : liveIdentify ? (
                      <div className="space-y-1 text-[11px] text-slate-600">
                        <p>
                          <strong>Meal:</strong>{' '}
                          {liveIdentify.mealItems.length > 0 ? liveIdentify.mealItems.join(', ') : 'None visible'}
                          {' · '}
                          <span className="font-mono">{liveIdentify.platesWithFood} filled plate(s)</span>
                          {' · '}
                          Score {liveIdentify.mealQualityScore}/100 ({liveIdentify.mealStatus})
                        </p>
                        <p className="text-slate-500">{liveIdentify.matchReason}</p>
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500">
                        Waiting for cloud scan (runs every 15s on scene change or click Scan Now).
                      </p>
                    )}
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Unified Inspection Findings & Combined Save */}
          {mealResult ? (
            <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              <div className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    {mealResult.status === 'PASS' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        Meal Compliant — Pass
                      </span>
                    ) : mealResult.status === 'WARNING' ? (
                      <span className="inline-flex items-center gap-1.5 text-amber-700">
                        <AlertTriangle className="w-4 h-4" />
                        Warning — Review Needed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-red-700">
                        <ShieldAlert className="w-4 h-4" />
                        Critical — Alert District Desk
                      </span>
                    )}
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">
                      Portion: {mealResult.portionCompliance.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">{mealResult.mealSummary}</p>
                  {studentResult && (
                    <p className="text-xs text-blue-900 bg-blue-50 border border-blue-200 rounded px-3 py-1.5 inline-block mt-1">
                      Cam 2 Attendance: {studentResult.mealSummary}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-6 shrink-0">
                  <div>
                    <div className="text-[11px] text-slate-500">Quality</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                      {mealResult.overallScore}
                      <span className="text-xs font-normal text-slate-400 ml-0.5">/100</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Hygiene</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                      {mealResult.hygieneScore}
                      <span className="text-xs font-normal text-slate-400 ml-0.5">/100</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Dual Metric Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 bg-slate-50/70">
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Energy (Cam 1)</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                    {mealResult.caloriesEstimate} <span className="text-xs font-normal text-slate-500">kcal</span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">Norm ≥ {nutritionNorm.calories}</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Protein (Cam 1)</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                    {mealResult.proteinEstimateG.toFixed(1)} <span className="text-xs font-normal text-slate-500">g</span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">Norm ≥ {nutritionNorm.proteinG} g</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Students (Cam 2)</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-blue-800 mt-0.5">
                    {studentResult ? studentResult.studentsDetected : mealResult.studentsDetected}
                  </div>
                  <div className="text-[11px] text-slate-500">Detected in queue</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Filled / Empty Plates</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-emerald-800 mt-0.5">
                    {studentResult ? studentResult.platesWithFood : mealResult.platesWithFood}{' '}
                    <span className="text-xs font-normal text-slate-400">
                      / {studentResult ? studentResult.emptyPlates : mealResult.emptyPlates}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500">Attendance eligible</div>
                </div>
              </div>

              {/* Food Items & Hygiene Notes */}
              <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-5 text-xs">
                <div>
                  <h3 className="font-semibold text-slate-900 mb-1">Detected Meal Items (Cam 1)</h3>
                  <p className="text-slate-700 leading-relaxed">
                    {mealResult.foodItems.length > 0 ? mealResult.foodItems.join(' · ') : 'No food items detected.'}
                  </p>
                  {menuCheck && (
                    <div
                      className={`mt-2 px-2.5 py-1.5 rounded border text-[11px] ${
                        menuCheck.compliant
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                          : 'bg-amber-50 border-amber-200 text-amber-900'
                      }`}
                    >
                      <strong>{menuCheck.day} Menu Check:</strong>{' '}
                      {menuCheck.compliant
                        ? `Matches ${menuCheck.expectedTitle}`
                        : menuCheck.warnings.join(' · ')}
                    </div>
                  )}
                  <p className="text-slate-600 mt-2">
                    <span className="font-semibold text-slate-800">Action:</span> {mealResult.recommendedAction}
                  </p>
                </div>
                <div>
                  <h3 className="font-semibold text-slate-900 mb-1">Hygiene Observations</h3>
                  {mealResult.hygieneIssues.length > 0 ? (
                    <ul className="space-y-1 text-red-700">
                      {mealResult.hygieneIssues.map((issue, idx) => (
                        <li key={idx}>• {issue}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-emerald-700">No hygiene risks detected in this inspection.</p>
                  )}
                </div>
              </div>

              {/* Optional inline student details when in Dual mode */}
              {layoutMode === 'dual' && (
                <div className="px-5 py-4 bg-slate-50/50 space-y-2">
                  <div className="text-xs font-semibold text-slate-900">
                    Link Student Taking This Meal (optional — also saves Cam 2 photo to Student Plate Records)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      maxLength={100}
                      value={studentName}
                      onChange={(e) => setStudentName(e.target.value)}
                      placeholder="Student full name"
                      className="text-xs bg-white border border-slate-300 rounded-md px-3 py-1.5"
                    />
                    <input
                      type="text"
                      maxLength={32}
                      value={rollNumber}
                      onChange={(e) => setRollNumber(e.target.value)}
                      placeholder="Roll number"
                      className="text-xs font-mono bg-white border border-slate-300 rounded-md px-3 py-1.5"
                    />
                    <input
                      type="text"
                      maxLength={32}
                      value={className}
                      onChange={(e) => setClassName(e.target.value)}
                      placeholder="Class (e.g. Class 4-A)"
                      className="text-xs bg-white border border-slate-300 rounded-md px-3 py-1.5"
                    />
                  </div>
                </div>
              )}

              {/* Save / Alert Dispatch Bar */}
              <div className="p-4 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSendAlert}
                      onChange={(e) => setAutoSendAlert(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Auto-alert on Warning/Critical
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoLogAttendance}
                      onChange={(e) => setAutoLogAttendance(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    Log plate count
                  </label>
                  <select
                    value={recipientRole}
                    onChange={(e) => setRecipientRole(e.target.value)}
                    aria-label="District alert recipient"
                    className="text-xs border border-slate-300 rounded px-2 py-1 bg-white text-slate-800"
                  >
                    {DISTRICT_ALERT_RECIPIENTS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleSaveAll(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send District Alert
                  </button>
                  <button
                    type="button"
                    disabled={isSaving || savedFlag}
                    onClick={() => handleSaveAll(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : savedFlag ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {savedFlag ? 'Saved' : layoutMode === 'dual' ? 'Save Both' : 'Save Inspection'}
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  {layoutMode === 'dual' ? 'Two cameras ready simultaneously' : 'Single camera ready'}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {layoutMode === 'dual'
                    ? 'Camera 1 inspects the meal plate quality while Camera 2 counts students holding filled plates at the exact same time.'
                    : 'Click Inspect Now to analyze the current camera frame alongside live IoT sensor readings.'}
                </p>
              </div>
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handleInspectSimultaneously}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                {layoutMode === 'dual' ? 'Inspect Both Now' : 'Inspect Now'}
              </button>
            </section>
          )}

          {/* Recent Saved Inspections */}
          {recentInspections.length > 0 && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Recent Saved Inspections</h2>
                <span className="text-xs text-slate-500 tabular-nums">{recentInspections.length} records</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Source</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium text-right">Score</th>
                      <th className="py-2.5 px-3 font-medium text-right">Temp</th>
                      <th className="py-2.5 px-3 font-medium text-right">Plates</th>
                      <th className="py-2.5 px-4 font-medium text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentInspections.slice(0, 6).map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {item.sourceLabel}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              item.status === 'PASS'
                                ? 'text-emerald-700'
                                : item.status === 'WARNING'
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                          {item.overallScore}/100
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {item.temperatureC}°C
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {item.platesWithFood}
                        </td>
                        <td className="py-2.5 px-4 text-right text-slate-500 whitespace-nowrap">
                          {formatTimestamp(item.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>

      <RateLimitModal
        open={rateLimitOpen}
        message={rateLimitMessage}
        currentEngine={engineMode}
        onSwitchEngine={handleSwitchEngine}
        onOpenTraining={onOpenTraining}
        onClose={() => setRateLimitOpen(false)}
      />
    </div>
  );
}
