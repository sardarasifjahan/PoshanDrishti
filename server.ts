import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

interface SensorPayload {
  temperatureC?: number;
  humidityPct?: number;
  gasVocPpm?: number;
  waterTdsPpm?: number;
  plateWeightG?: number;
  handwashCount?: number;
}

interface InspectMealBody {
  imageBase64?: string;
  mimeType?: string;
  mode?: 'meal_quality' | 'student_attendance' | 'kitchen_hygiene';
  gradeGroup?: 'PRIMARY' | 'UPPER_PRIMARY';
  sensors?: SensorPayload;
}

const INSPECTION_SCHEMA = {
  type: 'object',
  properties: {
    overallScore: { type: 'integer', description: 'Overall meal/hygiene quality score from 0 to 100.' },
    status: { type: 'string', enum: ['PASS', 'WARNING', 'CRITICAL'] },
    mealSummary: { type: 'string', description: 'Concise 1-2 sentence objective audit summary of the image and sensor readings.' },
    foodItems: {
      type: 'array',
      items: { type: 'string' },
      description: 'Specific cooked food items visible on the plates or vessels (up to 8 items).',
    },
    portionCompliance: {
      type: 'string',
      enum: ['ADEQUATE', 'UNDER_PORTIONED', 'EXCESS', 'NOT_VISIBLE'],
    },
    caloriesEstimate: { type: 'integer', description: 'Estimated kcal per single plate serving based on visible items and weight sensor.' },
    proteinEstimateG: { type: 'number', description: 'Estimated protein in grams per single plate serving.' },
    hygieneScore: { type: 'integer', description: 'Hygiene score from 0 to 100 assessing cleanliness, utensils, hairnets/aprons, and environment.' },
    hygieneIssues: {
      type: 'array',
      items: { type: 'string' },
      description: 'Concrete hygiene issues observed or sensor breaches (empty array if clean).',
    },
    hygienePositives: {
      type: 'array',
      items: { type: 'string' },
      description: 'Positive food safety or hygiene practices observed (up to 4).',
    },
    studentsDetected: { type: 'integer', description: 'Exact count of students visible in the frame.' },
    platesWithFood: { type: 'integer', description: 'Exact count of plates/trays visibly holding cooked food.' },
    emptyPlates: { type: 'integer', description: 'Exact count of empty plates/trays visible.' },
    detections: {
      type: 'array',
      description: 'Up to 10 bounding boxes for key detected items in normalized 0-1000 [ymin, xmin, ymax, xmax] coordinates.',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          category: {
            type: 'string',
            enum: ['FOOD', 'STUDENT', 'FILLED_PLATE', 'EMPTY_PLATE', 'HYGIENE_RISK', 'HYGIENE_OK'],
          },
          box_2d: {
            type: 'array',
            items: { type: 'integer' },
            description: '[ymin, xmin, ymax, xmax] normalized 0 to 1000.',
          },
        },
        required: ['label', 'category', 'box_2d'],
      },
    },
    alertCategory: {
      type: 'string',
      enum: ['NONE', 'FOOD_QUALITY', 'HYGIENE', 'TEMPERATURE', 'SPOILAGE_GAS', 'WATER_TDS', 'PORTION_WEIGHT'],
    },
    alertTitle: { type: 'string', description: 'Short alert heading for District Education Officer if WARNING/CRITICAL, else empty string.' },
    alertMessage: { type: 'string', description: 'Actionable alert description citing visual + sensor evidence if WARNING/CRITICAL, else empty string.' },
    recommendedAction: { type: 'string', description: 'Concrete corrective or follow-up step for school staff or block officer.' },
  },
  required: [
    'overallScore',
    'status',
    'mealSummary',
    'foodItems',
    'portionCompliance',
    'caloriesEstimate',
    'proteinEstimateG',
    'hygieneScore',
    'hygieneIssues',
    'hygienePositives',
    'studentsDetected',
    'platesWithFood',
    'emptyPlates',
    'detections',
    'alertCategory',
    'alertTitle',
    'alertMessage',
    'recommendedAction',
  ],
};

function sanitizeNumber(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(min, Math.min(max, n));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, service: 'PoshanDrishti' });
  });

  app.post('/api/inspect-meal', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
        });
        return;
      }

      const body = (req.body || {}) as InspectMealBody;
      const rawBase64 = typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
      const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : 'image/jpeg';

      if (!rawBase64) {
        res.status(400).json({ error: 'Missing image data for inspection.' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(mimeType)) {
        res.status(400).json({ error: 'Unsupported image format. Please provide JPEG, PNG, or WebP.' });
        return;
      }
      if (rawBase64.length > 10_500_000) {
        res.status(413).json({ error: 'Image is too large. Please upload a photo under 7 MB.' });
        return;
      }

      const base64Clean = rawBase64.includes(',') ? rawBase64.split(',')[1] : rawBase64;
      const mode =
        body.mode === 'student_attendance' || body.mode === 'kitchen_hygiene'
          ? body.mode
          : 'meal_quality';
      const gradeGroup = body.gradeGroup === 'UPPER_PRIMARY' ? 'UPPER_PRIMARY' : 'PRIMARY';

      const sensors = {
        temperatureC: sanitizeNumber(body.sensors?.temperatureC, 65, 0, 120),
        humidityPct: sanitizeNumber(body.sensors?.humidityPct, 52, 0, 100),
        gasVocPpm: sanitizeNumber(body.sensors?.gasVocPpm, 45, 0, 1000),
        waterTdsPpm: sanitizeNumber(body.sensors?.waterTdsPpm, 180, 0, 2000),
        plateWeightG: sanitizeNumber(body.sensors?.plateWeightG, 360, 0, 1500),
        handwashCount: Math.round(sanitizeNumber(body.sensors?.handwashCount, 12, 0, 2000)),
      };

      const normsText =
        gradeGroup === 'PRIMARY'
          ? 'Primary (Classes 1-5) PM POSHAN norm: minimum 450 kcal, 12 g protein, cooked serving roughly 280-380 g (rice/wheat + dal + vegetables).'
          : 'Upper Primary (Classes 6-8) PM POSHAN norm: minimum 700 kcal, 20 g protein, cooked serving roughly 420-520 g (rice/wheat + dal + vegetables).';

      const sensorBreaches: string[] = [];
      if (sensors.temperatureC < 60) sensorBreaches.push(`Low serving temperature (${sensors.temperatureC}°C, norm >= 60°C)`);
      if (sensors.gasVocPpm > 120) sensorBreaches.push(`Elevated spoilage VOC gas (${sensors.gasVocPpm} ppm, safe <= 120 ppm)`);
      if (sensors.waterTdsPpm > 500) sensorBreaches.push(`High drinking water TDS (${sensors.waterTdsPpm} ppm, BIS limit <= 500 ppm)`);
      if (sensors.humidityPct > 78) sensorBreaches.push(`Excess kitchen humidity (${sensors.humidityPct}%, norm <= 78%)`);
      const minExpectedWeight = gradeGroup === 'PRIMARY' ? 250 : 380;
      if (mode === 'meal_quality' && sensors.plateWeightG < minExpectedWeight) {
        sensorBreaches.push(`Load cell under-weight (${sensors.plateWeightG} g vs expected >= ${minExpectedWeight} g)`);
      }

      const modeFocus =
        mode === 'student_attendance'
          ? 'FOCUS: Count every visible student and every stainless steel plate containing cooked food vs empty plates for automatic meal attendance tracking. Put bounding boxes around each visible STUDENT and each FILLED_PLATE (or EMPTY_PLATE).'
          : mode === 'kitchen_hygiene'
          ? 'FOCUS: Audit food handler hygiene (hairnets, aprons, gloves), stainless steel counter cleanliness, spills/stains/specks, covered vessels, and dining area hygiene. Put bounding boxes around HYGIENE_RISK and HYGIENE_OK zones.'
          : 'FOCUS: Audit cooked meal quality on the plate(s) — dal thickness/color, rice texture, presence of seasonal vegetables/fruit/protein, cleanliness of the steel plate and counter, and portion compliance. Put bounding boxes around detected FOOD items and any HYGIENE_RISK.';

      const promptText = [
        `Inspect this Indian government school Mid-Day Meal (PM POSHAN) image.`,
        modeFocus,
        normsText,
        `Live IoT Edge Sensor Telemetry:`,
        `- Serving Temperature: ${sensors.temperatureC}°C (safe hot-hold >= 60°C)`,
        `- Kitchen Humidity: ${sensors.humidityPct}% RH (safe <= 78%)`,
        `- Gas / VOC Spoilage Index (MQ-135): ${sensors.gasVocPpm} ppm (safe <= 120 ppm)`,
        `- Drinking Water TDS: ${sensors.waterTdsPpm} ppm (BIS safe <= 500 ppm)`,
        `- Load Cell Plate Weight: ${sensors.plateWeightG} g`,
        `- Handwash Station Triggers Today: ${sensors.handwashCount}`,
        sensorBreaches.length > 0
          ? `Sensor Threshold Breaches Detected: ${sensorBreaches.join('; ')}. Factor these into overallScore, status, hygieneIssues, alertCategory, alertTitle, and alertMessage.`
          : `All IoT sensors are within nominal safety thresholds. Evaluate visual quality objectively from the photo alone.`,
        `Be accurate, honest, and concise. Do not fabricate defects if the meal and environment look genuinely clean; do flag real visible problems such as watery dal, clumpy rice, missing vegetables, stained counters, or debris. Provide normalized [ymin, xmin, ymax, xmax] bounding boxes in 0-1000 range for key detections.`,
      ].join('\n');

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction:
          'You are the computer vision inspection engine inside PoshanDrishti, an IoT food quality, hygiene, and attendance monitoring device deployed in Indian government schools under PM POSHAN. Return strictly valid JSON matching the requested schema.',
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Clean,
          },
          {
            type: 'text',
            text: promptText,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: INSPECTION_SCHEMA,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Vision model returned an empty response. Please retry.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      res.json({
        result: parsed,
        sensorBreaches,
        analyzedAt: new Date().toISOString(),
        sensorsUsed: sensors,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Unexpected vision inspection error.';
      console.error('[/api/inspect-meal] Error:', message);
      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        res.status(401).json({ error: 'Please verify your Gemini API key in Settings > Secrets.' });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error:
            'Gemini API rate limit exceeded. Wait before retrying or select a billing-enabled API key in Settings > Secrets to increase your quota.',
        });
        return;
      }
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/identify-live', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({ error: 'GEMINI_API_KEY is not configured on the server.' });
        return;
      }

      const body = (req.body || {}) as {
        studentFrameBase64?: string;
        studentMimeType?: string;
        mealFrameBase64?: string;
        mealMimeType?: string;
        gradeGroup?: 'PRIMARY' | 'UPPER_PRIMARY';
        roster?: Array<{
          id?: string;
          studentName?: string;
          rollNumber?: string;
          gender?: string;
          className?: string;
          section?: string;
          photoThumbUrl?: string;
        }>;
      };

      const rawStudent = typeof body.studentFrameBase64 === 'string' ? body.studentFrameBase64.trim() : '';
      if (!rawStudent) {
        res.status(400).json({ error: 'Missing student camera frame.' });
        return;
      }
      const studentMime =
        typeof body.studentMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.studentMimeType.toLowerCase())
          ? body.studentMimeType.toLowerCase()
          : 'image/jpeg';
      const studentClean = rawStudent.includes(',') ? rawStudent.split(',')[1] : rawStudent;

      const rawMeal = typeof body.mealFrameBase64 === 'string' ? body.mealFrameBase64.trim() : '';
      const mealMime =
        typeof body.mealMimeType === 'string' && ALLOWED_MIME_TYPES.has(body.mealMimeType.toLowerCase())
          ? body.mealMimeType.toLowerCase()
          : 'image/jpeg';
      const mealClean = rawMeal ? (rawMeal.includes(',') ? rawMeal.split(',')[1] : rawMeal) : '';

      const rosterInput = Array.isArray(body.roster) ? body.roster.slice(0, 12) : [];
      const refRoster = rosterInput.filter(
        (r) => r && typeof r.id === 'string' && r.id.trim() && typeof r.studentName === 'string'
      );

      const contentBlocks: Array<
        | { type: 'text'; text: string }
        | { type: 'image'; mime_type: string; data: string }
      > = [];

      if (refRoster.length > 0) {
        contentBlocks.push({
          type: 'text',
          text: 'ENROLLED STUDENT REFERENCE DIRECTORY (compare the live student face against these enrolled students only):',
        });
        for (const r of refRoster) {
          contentBlocks.push({
            type: 'text',
            text: `REF_ID="${r.id}" | Name="${r.studentName}" | Roll="${r.rollNumber || ''}" | Gender="${r.gender || ''}" | Class="${r.className || ''}-${r.section || ''}"`,
          });
          if (typeof r.photoThumbUrl === 'string' && r.photoThumbUrl.startsWith('data:image/')) {
            const match = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(r.photoThumbUrl);
            if (match && ALLOWED_MIME_TYPES.has(match[1].toLowerCase())) {
              contentBlocks.push({
                type: 'image',
                mime_type: match[1].toLowerCase(),
                data: match[2],
              });
            }
          }
        }
      }

      contentBlocks.push({
        type: 'text',
        text: 'LIVE CAMERA FRAME — STUDENT & PLATE (identify the foreground student facing the camera or holding a plate, count students/filled plates/empty plates, and list visible meal items carried):',
      });
      contentBlocks.push({
        type: 'image',
        mime_type: studentMime,
        data: studentClean,
      });

      if (mealClean) {
        contentBlocks.push({
          type: 'text',
          text: 'OPTIONAL CAMERA 1 FRAME — OVERHEAD MEAL PLATE (use this close-up to verify exact cooked food items and quality score):',
        });
        contentBlocks.push({
          type: 'image',
          mime_type: mealMime,
          data: mealClean,
        });
      }

      contentBlocks.push({
        type: 'text',
        text:
          refRoster.length > 0
            ? 'Match the live student to ONE REF_ID ONLY if the face clearly matches a reference photo (otherwise return matchedStudentId: "" and matchConfidence: 0). Return realistic matchConfidence (0-100), concise matchReason, studentsDetected, platesWithFood, emptyPlates, mealItems carried, mealQualityScore (0-100), mealStatus, summary, and optional normalized [ymin, xmin, ymax, xmax] bounding boxes in 0-1000 for studentBox and plateBox.'
            : 'No enrolled reference photos provided. Return matchedStudentId: "", matchConfidence: 0, matchReason: "No enrolled roster photos available.", and still detect studentsDetected, platesWithFood, emptyPlates, mealItems carried, mealQualityScore, mealStatus, summary, studentBox, and plateBox.',
      });

      const liveSchema = {
        type: 'object',
        properties: {
          matchedStudentId: { type: 'string' },
          matchConfidence: { type: 'integer' },
          matchReason: { type: 'string' },
          studentsDetected: { type: 'integer' },
          platesWithFood: { type: 'integer' },
          emptyPlates: { type: 'integer' },
          mealItems: { type: 'array', items: { type: 'string' } },
          mealQualityScore: { type: 'integer' },
          mealStatus: { type: 'string', enum: ['PASS', 'WARNING', 'CRITICAL'] },
          summary: { type: 'string' },
          studentBox: { type: 'array', items: { type: 'integer' } },
          plateBox: { type: 'array', items: { type: 'integer' } },
        },
        required: [
          'matchedStudentId',
          'matchConfidence',
          'matchReason',
          'studentsDetected',
          'platesWithFood',
          'emptyPlates',
          'mealItems',
          'mealQualityScore',
          'mealStatus',
          'summary',
        ],
      };

      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction:
          'You are a fast edge vision matcher inside PoshanDrishti for Indian government school Mid-Day Meal stations. Be conservative with identity matches (only match when the face genuinely resembles the enrolled reference photo). Always detect exact visible food items carried on the plate.',
        input: contentBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: liveSchema,
        },
        store: false,
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Empty response from live recognition engine.' });
        return;
      }

      const parsed = JSON.parse(rawText);
      const validId = refRoster.some((r) => r.id === parsed.matchedStudentId)
        ? parsed.matchedStudentId
        : '';
      res.json({
        result: {
          ...parsed,
          matchedStudentId: validId,
          matchConfidence: validId ? Math.max(0, Math.min(100, Math.round(Number(parsed.matchConfidence || 0)))) : 0,
        },
        analyzedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Live recognition failed.';
      console.error('[/api/identify-live] Error:', message);
      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        res.status(401).json({ error: 'Please verify your Gemini API key in Settings > Secrets.' });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error:
            'Gemini API rate limit exceeded. Wait before retrying or select a billing-enabled API key in Settings > Secrets to increase your quota.',
        });
        return;
      }
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname);
    const publicDist = fs.existsSync(path.join(distDir, 'index.html'))
      ? distDir
      : path.resolve(__dirname, 'dist');
    app.use(express.static(publicDist));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(publicDist, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PoshanDrishti server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
