import * as faceapi from '@vladmandic/face-api';
import type { LocalFaceSample, StudentRosterRecord } from '../types/poshan';
import { saveFaceSample } from './localStore';

const MODEL_URI = '/models/face-api';

let modelsLoadPromise: Promise<void> | null = null;
let modelsReady = false;

export function areFaceModelsReady(): boolean {
  return modelsReady;
}

export async function ensureFaceModelsLoaded(
  onStatus?: (msg: string) => void
): Promise<void> {
  if (modelsReady) return;
  if (modelsLoadPromise) return modelsLoadPromise;

  modelsLoadPromise = (async () => {
    onStatus?.('Loading local face detector...');
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URI);
    onStatus?.('Loading facial landmark model...');
    await faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URI);
    onStatus?.('Loading 128-D face recognition model...');
    await faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URI);
    modelsReady = true;
    onStatus?.('Local face models ready (offline)');
  })().catch((err) => {
    modelsLoadPromise = null;
    modelsReady = false;
    throw err instanceof Error
      ? err
      : new Error('Failed to load local face recognition models.');
  });

  return modelsLoadPromise;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode image for local analysis.'));
    img.src = src;
  });
}

function normalizeBox(
  box: { x: number; y: number; width: number; height: number },
  imgW: number,
  imgH: number
): [number, number, number, number] {
  const safeW = imgW || 1;
  const safeH = imgH || 1;
  const ymin = Math.max(0, Math.min(1000, Math.round((box.y / safeH) * 1000)));
  const xmin = Math.max(0, Math.min(1000, Math.round((box.x / safeW) * 1000)));
  const ymax = Math.max(ymin + 10, Math.min(1000, Math.round(((box.y + box.height) / safeH) * 1000)));
  const xmax = Math.max(xmin + 10, Math.min(1000, Math.round(((box.x + box.width) / safeW) * 1000)));
  return [ymin, xmin, ymax, xmax];
}

export interface ExtractedFaceResult {
  descriptor: number[] | null;
  box: [number, number, number, number] | null;
  facesDetected: number;
  score: number;
}

export async function extractFaceDescriptor(
  source: string | HTMLImageElement | HTMLVideoElement | HTMLCanvasElement
): Promise<ExtractedFaceResult> {
  await ensureFaceModelsLoaded();
  const input = typeof source === 'string' ? await loadImageElement(source) : source;
  const width =
    input instanceof HTMLVideoElement
      ? input.videoWidth || input.clientWidth || 640
      : input instanceof HTMLImageElement
      ? input.naturalWidth || input.width || 640
      : input.width || 640;
  const height =
    input instanceof HTMLVideoElement
      ? input.videoHeight || input.clientHeight || 480
      : input instanceof HTMLImageElement
      ? input.naturalHeight || input.height || 480
      : input.height || 480;

  const detectorOpts = new faceapi.TinyFaceDetectorOptions({
    inputSize: 320,
    scoreThreshold: 0.4,
  });

  const detections = await faceapi
    .detectAllFaces(input, detectorOpts)
    .withFaceLandmarks(true)
    .withFaceDescriptors();

  if (!detections || detections.length === 0) {
    return { descriptor: null, box: null, facesDetected: 0, score: 0 };
  }

  // Pick largest/highest-confidence foreground face
  const best = [...detections].sort((a, b) => {
    const areaA = a.detection.box.width * a.detection.box.height;
    const areaB = b.detection.box.width * b.detection.box.height;
    return areaB - areaA;
  })[0];

  return {
    descriptor: Array.from(best.descriptor),
    box: normalizeBox(best.detection.box, width, height),
    facesDetected: detections.length,
    score: best.detection.score,
  };
}

export function euclideanDistance(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return Number.POSITIVE_INFINITY;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export interface FaceMatchOutcome {
  rosterId: string;
  studentName: string;
  confidence: number;
  distance: number;
  reason: string;
}

export function matchFaceDescriptor(
  query: number[],
  samples: LocalFaceSample[],
  roster: StudentRosterRecord[],
  threshold = 0.56
): FaceMatchOutcome {
  if (samples.length === 0) {
    return {
      rosterId: '',
      studentName: '',
      confidence: 0,
      distance: 1,
      reason: 'No local face training samples enrolled yet. Open Training to enroll faces.',
    };
  }

  const validRosterIds = new Set(roster.map((r) => r.id));
  const grouped = new Map<string, number[]>();

  for (const s of samples) {
    if (roster.length > 0 && !validRosterIds.has(s.rosterId)) continue;
    if (!Array.isArray(s.descriptor) || s.descriptor.length !== 128) continue;
    const d = euclideanDistance(query, s.descriptor);
    const list = grouped.get(s.rosterId) || [];
    list.push(d);
    grouped.set(s.rosterId, list);
  }

  let bestId = '';
  let bestEffectiveDist = Number.POSITIVE_INFINITY;
  let bestMinDist = Number.POSITIVE_INFINITY;

  for (const [rosterId, dists] of grouped.entries()) {
    dists.sort((a, b) => a - b);
    const minDist = dists[0];
    const topMean =
      dists.slice(0, Math.min(3, dists.length)).reduce((acc, v) => acc + v, 0) /
      Math.min(3, dists.length);
    const effective = minDist * 0.65 + topMean * 0.35;
    if (effective < bestEffectiveDist) {
      bestEffectiveDist = effective;
      bestMinDist = minDist;
      bestId = rosterId;
    }
  }

  if (!bestId || bestMinDist > threshold) {
    return {
      rosterId: '',
      studentName: '',
      confidence: 0,
      distance: Number.isFinite(bestMinDist) ? Number(bestMinDist.toFixed(3)) : 1,
      reason:
        Number.isFinite(bestMinDist)
          ? `Face detected, closest distance ${bestMinDist.toFixed(2)} (> ${threshold} match cutoff).`
          : 'No matching enrolled face vectors found.',
    };
  }

  // Map Euclidean distance [0.18 .. 0.56] -> realistic confidence [99% .. 58%]
  const norm = Math.max(0, Math.min(1, (threshold - bestMinDist) / (threshold - 0.18)));
  const confidence = Math.round(58 + norm * 41);
  const found = roster.find((r) => r.id === bestId);
  const sampleCount = grouped.get(bestId)?.length || 1;

  return {
    rosterId: bestId,
    studentName: found?.studentName || 'Enrolled Student',
    confidence,
    distance: Number(bestMinDist.toFixed(3)),
    reason: `Matched locally across ${sampleCount} trained photo(s) · Euclidean dist ${bestMinDist.toFixed(2)}.`,
  };
}

export async function indexRosterPhotosToLocal(
  roster: StudentRosterRecord[],
  existingSamples: LocalFaceSample[],
  onProgress?: (done: number, total: number, msg: string) => void
): Promise<{ added: LocalFaceSample[]; failed: number }> {
  await ensureFaceModelsLoaded((msg) => onProgress?.(0, roster.length, msg));
  const alreadyIndexed = new Set(
    existingSamples.filter((s) => s.source === 'roster').map((s) => s.rosterId)
  );
  const targets = roster.filter((r) => r.photoThumbUrl && !alreadyIndexed.has(r.id));
  const added: LocalFaceSample[] = [];
  let failed = 0;

  for (let i = 0; i < targets.length; i++) {
    const student = targets[i];
    onProgress?.(i + 1, targets.length, `Indexing ${student.studentName}...`);
    try {
      const res = await extractFaceDescriptor(student.photoThumbUrl);
      if (res.descriptor) {
        const sample: LocalFaceSample = {
          id: `face-roster-${student.id}`,
          rosterId: student.id,
          studentName: student.studentName,
          rollNumber: student.rollNumber,
          thumbUrl: student.photoThumbUrl,
          descriptor: res.descriptor,
          source: 'roster',
          createdAt: new Date().toISOString(),
        };
        await saveFaceSample(sample);
        added.push(sample);
      } else {
        failed += 1;
      }
    } catch {
      failed += 1;
    }
  }
  return { added, failed };
}
