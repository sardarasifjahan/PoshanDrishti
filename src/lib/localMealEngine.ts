import type {
  LocalMealClass,
  LocalMealPrediction,
  LocalMealSample,
} from '../types/poshan';
import { loadImageElement } from './localFaceEngine';

function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  const v = max;
  return [h, s, v];
}

function l2Normalize(vec: number[]): number[] {
  let sq = 0;
  for (let i = 0; i < vec.length; i++) sq += vec[i] * vec[i];
  const norm = Math.sqrt(sq) || 1;
  return vec.map((v) => Number((v / norm).toFixed(5)));
}

/**
 * Extracts a fast, offline, 192-dimension spatial HSV color + metallic steel +
 * edge-texture descriptor for distinguishing school meal plates, dal/rice/sabzi,
 * empty stainless-steel trays, and hygiene anomalies with zero external downloads.
 */
export async function extractMealFeatureVector(
  source: string | HTMLImageElement | HTMLVideoElement | HTMLCanvasElement
): Promise<number[]> {
  const input = typeof source === 'string' ? await loadImageElement(source) : source;
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize canvas for meal feature extraction.');
  ctx.drawImage(input, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);

  const gray = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) {
    const o = i * 4;
    gray[i] = data[o] * 0.299 + data[o + 1] * 0.587 + data[o + 2] * 0.114;
  }

  // 3x3 spatial grid x 16 features = 144 features
  const grid = 3;
  const cellW = size / grid;
  const feats: number[] = [];

  // Global stats accumulators
  const globalHueBins = new Array<number>(18).fill(0);
  const globalSatBins = new Array<number>(6).fill(0);
  const globalValBins = new Array<number>(6).fill(0);
  let steelPixels = 0;
  let foodWarmPixels = 0;
  let foodGreenPixels = 0;
  let whiteRicePixels = 0;
  let totalEdge = 0;
  const totalPixels = size * size;

  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      const hueBins = new Array<number>(10).fill(0);
      let satSum = 0;
      let valSum = 0;
      let steelCell = 0;
      let edgeCell = 0;
      let count = 0;
      let warmCell = 0;
      let greenCell = 0;
      let brightLowSat = 0;

      const y0 = Math.floor(gy * cellW);
      const y1 = Math.floor((gy + 1) * cellW);
      const x0 = Math.floor(gx * cellW);
      const x1 = Math.floor((gx + 1) * cellW);

      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const idx = y * size + x;
          const o = idx * 4;
          const [h, s, v] = rgbToHsv(data[o], data[o + 1], data[o + 2]);

          const hBin = Math.min(9, Math.floor(h / 36));
          hueBins[hBin] += s * 0.8 + 0.2;
          const ghBin = Math.min(17, Math.floor(h / 20));
          globalHueBins[ghBin] += s > 0.12 ? s : 0.05;
          globalSatBins[Math.min(5, Math.floor(s * 6))] += 1;
          globalValBins[Math.min(5, Math.floor(v * 6))] += 1;

          satSum += s;
          valSum += v;

          if (s < 0.18 && v >= 0.35 && v <= 0.85) {
            steelCell += 1;
            steelPixels += 1;
          }
          if (s < 0.22 && v > 0.78) {
            brightLowSat += 1;
            whiteRicePixels += 1;
          }
          if (s > 0.28 && ((h >= 12 && h <= 65) || h >= 340)) {
            warmCell += 1;
            foodWarmPixels += 1;
          }
          if (s > 0.2 && h >= 68 && h <= 165) {
            greenCell += 1;
            foodGreenPixels += 1;
          }

          if (x > 0 && x < size - 1 && y > 0 && y < size - 1) {
            const gxVal = Math.abs(gray[idx + 1] - gray[idx - 1]);
            const gyVal = Math.abs(gray[idx + size] - gray[idx - size]);
            const mag = (gxVal + gyVal) / 255;
            edgeCell += mag;
            totalEdge += mag;
          }
          count += 1;
        }
      }

      const denom = count || 1;
      for (const hb of hueBins) feats.push(hb / denom);
      feats.push(
        satSum / denom,
        valSum / denom,
        (steelCell / denom) * 1.4,
        (warmCell / denom) * 1.6,
        (greenCell / denom) * 1.6,
        (brightLowSat / denom) * 1.2 + (edgeCell / denom) * 0.8
      );
    }
  }

  // Global histograms (18 + 6 + 6 = 30) + summary ratios (6) = 36 -> weighted higher
  for (const v of globalHueBins) feats.push((v / totalPixels) * 2.0);
  for (const v of globalSatBins) feats.push((v / totalPixels) * 1.6);
  for (const v of globalValBins) feats.push((v / totalPixels) * 1.2);
  feats.push(
    (steelPixels / totalPixels) * 2.4,
    (foodWarmPixels / totalPixels) * 2.6,
    (foodGreenPixels / totalPixels) * 2.6,
    (whiteRicePixels / totalPixels) * 1.8,
    (totalEdge / totalPixels) * 1.8,
    Math.min(1, (foodWarmPixels + foodGreenPixels) / (totalPixels * 0.35)) * 2.0
  );

  return l2Normalize(feats);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom === 0 ? 0 : dot / denom;
}

export async function predictMealLocal(
  source: string | HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  classes: LocalMealClass[],
  samples: LocalMealSample[]
): Promise<LocalMealPrediction | null> {
  if (classes.length === 0 || samples.length === 0) return null;
  const query = await extractMealFeatureVector(source);

  // Group samples by classId
  const byClass = new Map<string, number[][]>();
  for (const s of samples) {
    if (!classes.some((c) => c.id === s.classId)) continue;
    const arr = byClass.get(s.classId) || [];
    arr.push(s.vector);
    byClass.set(s.classId, arr);
  }

  const rawScores: Array<{ classId: string; label: string; raw: number }> = [];
  for (const cls of classes) {
    const vecs = byClass.get(cls.id);
    if (!vecs || vecs.length === 0) continue;

    // Best match + centroid cosine similarity blend
    let maxSim = -1;
    const dim = vecs[0].length;
    const centroid = new Array<number>(dim).fill(0);
    for (const v of vecs) {
      const sim = cosineSimilarity(query, v);
      if (sim > maxSim) maxSim = sim;
      for (let i = 0; i < dim; i++) centroid[i] += v[i] || 0;
    }
    const centroidNorm = l2Normalize(centroid);
    const centroidSim = cosineSimilarity(query, centroidNorm);
    const blended = maxSim * 0.6 + centroidSim * 0.4;
    rawScores.push({ classId: cls.id, label: cls.label, raw: blended });
  }

  if (rawScores.length === 0) return null;

  // Temperature softmax to turn cosine scores into crisp probability distribution
  const temperature = 12;
  const maxRaw = Math.max(...rawScores.map((r) => r.raw));
  const expScores = rawScores.map((r) => Math.exp((r.raw - maxRaw) * temperature));
  const expSum = expScores.reduce((acc, v) => acc + v, 0) || 1;

  const scores = rawScores
    .map((r, i) => ({
      classId: r.classId,
      label: r.label,
      score: Math.round((expScores[i] / expSum) * 100),
    }))
    .sort((a, b) => b.score - a.score);

  const top = scores[0];
  const topClass = classes.find((c) => c.id === top.classId) || classes[0];

  return {
    classId: topClass.id,
    label: topClass.label,
    confidence: top.score,
    isFilledPlate: topClass.isFilledPlate,
    status: topClass.status,
    scores,
  };
}
