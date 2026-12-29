import type {
  FrameQualityIssue,
  FrameQualityResult,
  LivenessCheckResult,
  StudentMealRecord,
  StudentRosterRecord,
} from '../types/poshan';

function loadCanvasFromSource(
  source: string | HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  targetW = 160,
  targetH = 120
): Promise<CanvasRenderingContext2D | null> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      resolve(null);
      return;
    }

    if (typeof source === 'string') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          ctx.drawImage(img, 0, 0, targetW, targetH);
          resolve(ctx);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = source;
      return;
    }

    try {
      ctx.drawImage(source, 0, 0, targetW, targetH);
      resolve(ctx);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Pure-Canvas Camera Quality Guard:
 * Measures mean brightness (luma 0-255), Laplacian edge variance (sharpness),
 * and optional normalized face framing [ymin, xmin, ymax, xmax] in 0..1000 space.
 */
export async function analyzeFrameQuality(
  source: string | HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
  faceBox?: [number, number, number, number] | null
): Promise<FrameQualityResult> {
  const w = 160;
  const h = 120;
  const ctx = await loadCanvasFromSource(source, w, h);
  if (!ctx) {
    return { ok: true, brightness: 120, sharpness: 100, issues: [], message: 'Quality check skipped' };
  }

  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(0, 0, w, h).data;
  } catch {
    return { ok: true, brightness: 120, sharpness: 100, issues: [], message: 'Quality check skipped' };
  }

  const gray = new Float32Array(w * h);
  let sumLuma = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const y = data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114;
    gray[i] = y;
    sumLuma += y;
  }
  const brightness = Math.round(sumLuma / (w * h));

  // Discrete 3x3 Laplacian variance for blur detection
  let lapSum = 0;
  let lapSqSum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const lap =
        gray[idx - w] +
        gray[idx + w] +
        gray[idx - 1] +
        gray[idx + 1] -
        4 * gray[idx];
      lapSum += lap;
      lapSqSum += lap * lap;
      count++;
    }
  }
  const meanLap = count > 0 ? lapSum / count : 0;
  const variance = count > 0 ? lapSqSum / count - meanLap * meanLap : 0;
  const sharpness = Math.round(Math.max(0, variance));

  const issues: FrameQualityIssue[] = [];
  if (brightness < 52) issues.push('TOO_DARK');
  else if (brightness > 218) issues.push('OVEREXPOSED');
  if (sharpness < 45) issues.push('BLURRY');

  if (faceBox) {
    const [ymin, xmin, ymax, xmax] = faceBox;
    const fw = xmax - xmin;
    const fh = ymax - ymin;
    if (fw < 85 || fh < 85) {
      issues.push('FACE_TOO_SMALL');
    }
    if (xmin < 18 || xmax > 982 || ymin < 18 || ymax > 982) {
      issues.push('FACE_CLIPPED');
    }
  }

  const labelMap: Record<FrameQualityIssue, string> = {
    TOO_DARK: 'Too dark — improve lighting',
    OVEREXPOSED: 'Overexposed — reduce glare',
    BLURRY: 'Blurry frame — hold camera steady',
    FACE_TOO_SMALL: 'Face too far — move closer',
    FACE_CLIPPED: 'Face near edge — center in frame',
  };

  return {
    ok: issues.length === 0,
    brightness,
    sharpness,
    issues,
    message: issues.length === 0 ? 'Clear framing & lighting' : issues.map((i) => labelMap[i]).join(' · '),
  };
}

export async function computeGlareRatio(
  source: string | HTMLVideoElement | HTMLImageElement | HTMLCanvasElement
): Promise<number> {
  const w = 96;
  const h = 72;
  const ctx = await loadCanvasFromSource(source, w, h);
  if (!ctx) return 0;
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    let glarePixels = 0;
    const total = w * h;
    for (let i = 0; i < total; i++) {
      const o = i * 4;
      const r = data[o];
      const g = data[o + 1];
      const b = data[o + 2];
      // Specular phone/monitor glare or washed white screen reflection
      if (r > 242 && g > 242 && b > 242) {
        glarePixels++;
      }
    }
    return Number((glarePixels / total).toFixed(3));
  } catch {
    return 0;
  }
}

export interface LivenessHistoryTracker {
  lastEar: number | null;
  lastBoxCenter: { x: number; y: number } | null;
  blinkCount: number;
  maxEarDelta: number;
  maxMotion: number;
  samples: number;
}

export function createLivenessTracker(): LivenessHistoryTracker {
  return {
    lastEar: null,
    lastBoxCenter: null,
    blinkCount: 0,
    maxEarDelta: 0,
    maxMotion: 0,
    samples: 0,
  };
}

export function evaluateLiveness(params: {
  tracker: LivenessHistoryTracker;
  ear: number | null;
  box: [number, number, number, number] | null;
  glareRatio: number;
  isLiveCamera: boolean;
}): LivenessCheckResult {
  const { tracker, ear, box, glareRatio, isLiveCamera } = params;
  tracker.samples += 1;

  let motionDelta = 0;
  if (box) {
    const cx = (box[1] + box[3]) / 2;
    const cy = (box[0] + box[2]) / 2;
    if (tracker.lastBoxCenter) {
      motionDelta = Math.hypot(cx - tracker.lastBoxCenter.x, cy - tracker.lastBoxCenter.y);
      if (motionDelta > tracker.maxMotion) tracker.maxMotion = motionDelta;
    }
    tracker.lastBoxCenter = { x: cx, y: cy };
  }

  let blinkDetected = false;
  if (ear !== null) {
    if (tracker.lastEar !== null) {
      const earDiff = Math.abs(ear - tracker.lastEar);
      if (earDiff > tracker.maxEarDelta) tracker.maxEarDelta = earDiff;
      // Blink signature: EAR drops below 0.22 or changes significantly between consecutive live frames
      if ((tracker.lastEar > 0.25 && ear < 0.21) || (tracker.lastEar < 0.21 && ear > 0.25)) {
        tracker.blinkCount += 1;
        blinkDetected = true;
      }
    }
    tracker.lastEar = ear;
  }

  if (glareRatio > 0.16) {
    return {
      status: 'SPOOF_RISK',
      score: 25,
      blinkDetected: false,
      motionDelta: Number(motionDelta.toFixed(1)),
      glareRatio,
      ear: ear !== null ? Number(ear.toFixed(3)) : null,
      reason: `High screen reflection/glare (${Math.round(glareRatio * 100)}%) — possible photo or phone screen spoof.`,
    };
  }

  if (!isLiveCamera) {
    return {
      status: 'UNCERTAIN',
      score: 55,
      blinkDetected: false,
      motionDelta: 0,
      glareRatio,
      ear: ear !== null ? Number(ear.toFixed(3)) : null,
      reason: 'Static upload — enable live webcam for full blink & micro-motion liveness check.',
    };
  }

  if (tracker.blinkCount > 0 || tracker.maxEarDelta >= 0.045) {
    return {
      status: 'LIVE',
      score: 94,
      blinkDetected: true,
      motionDelta: Number(motionDelta.toFixed(1)),
      glareRatio,
      ear: ear !== null ? Number(ear.toFixed(3)) : null,
      reason: 'Natural blink/eye-aspect change confirmed live presence.',
    };
  }

  if (tracker.samples >= 3 && tracker.maxMotion < 1.2 && tracker.maxEarDelta < 0.015) {
    return {
      status: 'SPOOF_RISK',
      score: 30,
      blinkDetected: false,
      motionDelta: Number(motionDelta.toFixed(1)),
      glareRatio,
      ear: ear !== null ? Number(ear.toFixed(3)) : null,
      reason: 'No blink or head micro-motion across 3 frames — possible printed photo.',
    };
  }

  if (tracker.maxMotion >= 4 || (ear !== null && ear >= 0.21)) {
    return {
      status: 'LIVE',
      score: 76,
      blinkDetected: false,
      motionDelta: Number(motionDelta.toFixed(1)),
      glareRatio,
      ear: ear !== null ? Number(ear.toFixed(3)) : null,
      reason: 'Live micro-motion & natural eye landmarks observed.',
    };
  }

  return {
    status: 'UNCERTAIN',
    score: 58,
    blinkDetected: false,
    motionDelta: Number(motionDelta.toFixed(1)),
    glareRatio,
    ear: ear !== null ? Number(ear.toFixed(3)) : null,
    reason: 'Hold steady & blink once to complete liveness check.',
  };
}

export function isStudentAlreadyRecordedToday(
  student: Pick<StudentRosterRecord, 'id' | 'rollNumber' | 'className'>,
  existingRecords: StudentMealRecord[],
  dateKey: string
): StudentMealRecord | null {
  const normRoll = student.rollNumber.trim().toLowerCase();
  const normClass = student.className.trim().toLowerCase();
  return (
    existingRecords.find(
      (r) =>
        r.dateKey === dateKey &&
        ((student.id && r.rosterId === student.id) ||
          (r.rollNumber.trim().toLowerCase() === normRoll &&
            r.className.trim().toLowerCase() === normClass))
    ) || null
  );
}
