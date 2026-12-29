import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Save,
  ScanSearch,
  Send,
  ShieldAlert,
  Thermometer,
  Droplets,
  Wind,
  Scale,
  Hand,
  Upload,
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
  GradeGroup,
  InspectionMode,
  InspectionRecord,
  SchoolRecord,
  SensorReadings,
  VisionDetection,
  VisionInspectionResult,
} from '../types/poshan';
import { formatTimestamp, saveInspectionBundle } from '../lib/firestoreService';

interface VisionConsoleProps {
  userUid: string | null;
  school: SchoolRecord | null;
  recentInspections: InspectionRecord[];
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
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Could not load selected image preset.');
  }
  const blob = await response.blob();
  const mimeType = blob.type && ['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)
    ? blob.type
    : 'image/jpeg';
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve({ base64: result, mimeType });
    };
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

export function VisionConsole({
  userUid,
  school,
  recentInspections,
  onRequireSignIn,
  onNotify,
}: VisionConsoleProps) {
  const [activePresetId, setActivePresetId] = useState<string>(SCENE_PRESETS[0].id);
  const [imageUrl, setImageUrl] = useState<string>(SCENE_PRESETS[0].imageUrl);
  const [imageLabel, setImageLabel] = useState<string>(SCENE_PRESETS[0].label);
  const [customBase64, setCustomBase64] = useState<string | null>(null);
  const [customMimeType, setCustomMimeType] = useState<string>('image/jpeg');
  const [imgFailed, setImgFailed] = useState(false);

  const [mode, setMode] = useState<InspectionMode>(SCENE_PRESETS[0].mode);
  const [gradeGroup, setGradeGroup] = useState<GradeGroup>(SCENE_PRESETS[0].gradeGroup);
  const [sensors, setSensors] = useState<SensorReadings>({ ...SCENE_PRESETS[0].sensors });

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [result, setResult] = useState<VisionInspectionResult | null>(null);
  const [showBoxes, setShowBoxes] = useState(true);

  const [recipientRole, setRecipientRole] = useState<string>(DISTRICT_ALERT_RECIPIENTS[0]);
  const [autoSendAlert, setAutoSendAlert] = useState(true);
  const [autoLogAttendance, setAutoLogAttendance] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const breaches = evaluateSensorBreaches(sensors, gradeGroup);
  const nutritionNorm = getNutritionNorm(gradeGroup);
  const minWeight = getMinWeightForGrade(gradeGroup);

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const handleStartCamera = async () => {
    setAnalysisError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setAnalysisError('Camera access is not supported in this browser. Upload a photo instead.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });
    } catch (err) {
      setAnalysisError(
        err instanceof Error
          ? `Could not access camera (${err.message}). You can upload a photo or use a sample scene.`
          : 'Could not access camera.'
      );
    }
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 960;
    canvas.height = video.videoHeight || 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setCustomBase64(dataUrl);
    setCustomMimeType('image/jpeg');
    setImageUrl(dataUrl);
    setImageLabel('Live Camera Snapshot');
    setActivePresetId('camera');
    setImgFailed(false);
    setResult(null);
    setSavedFlag(false);
    stopCamera();
    onNotify('info', 'Snapshot captured. Click Run Vision Inspection to analyze.');
  };

  const handleSelectPreset = (presetId: string) => {
    const preset = SCENE_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    stopCamera();
    setActivePresetId(preset.id);
    setImageUrl(preset.imageUrl);
    setImageLabel(preset.label);
    setCustomBase64(null);
    setCustomMimeType('image/jpeg');
    setMode(preset.mode);
    setGradeGroup(preset.gradeGroup);
    setSensors({ ...preset.sensors });
    setImgFailed(false);
    setResult(null);
    setAnalysisError(null);
    setSavedFlag(false);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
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
    stopCamera();
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      setCustomBase64(dataUrl);
      setCustomMimeType(file.type);
      setImageUrl(dataUrl);
      setImageLabel(file.name.replace(/\.[^.]+$/, '').slice(0, 60));
      setActivePresetId('upload');
      setImgFailed(false);
      setResult(null);
      setAnalysisError(null);
      setSavedFlag(false);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleRunInspection = async () => {
    setIsAnalyzing(true);
    setAnalysisError(null);
    setSavedFlag(false);
    try {
      const payload = customBase64
        ? { base64: customBase64, mimeType: customMimeType }
        : await urlToBase64(imageUrl);

      const response = await fetch('/api/inspect-meal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: payload.base64,
          mimeType: payload.mimeType,
          mode,
          gradeGroup,
          sensors,
        }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || `Inspection failed (HTTP ${response.status}).`);
      }
      setResult(data.result as VisionInspectionResult);
      setShowBoxes(true);
      onNotify(
        data.result.status === 'CRITICAL'
          ? 'error'
          : data.result.status === 'WARNING'
          ? 'info'
          : 'success',
        `Inspection complete: ${data.result.status} (${data.result.overallScore}/100)`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze image.';
      setAnalysisError(msg);
      onNotify('error', msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveInspection = async (forceAlert: boolean) => {
    if (!result) return;
    if (!userUid) {
      onRequireSignIn();
      return;
    }
    setIsSaving(true);
    try {
      const shouldAlert =
        forceAlert || (autoSendAlert && (result.status === 'WARNING' || result.status === 'CRITICAL'));
      const shouldLogAttendance =
        autoLogAttendance && (result.studentsDetected > 0 || result.platesWithFood > 0);
      const outcome = await saveInspectionBundle({
        uid: userUid,
        school,
        sourceLabel: imageLabel,
        mode,
        gradeGroup,
        sensors,
        result,
        dispatchAlert: shouldAlert,
        recipientRole,
        recordAttendance: shouldLogAttendance,
        mealType: result.foodItems.slice(0, 3).join(', ') || 'Mid-Day Meal',
      });
      setSavedFlag(true);
      const parts = ['Inspection saved'];
      if (outcome.alertId) parts.push(`alert sent to ${recipientRole}`);
      if (outcome.attendanceId) parts.push(`${result.platesWithFood} plate(s) logged to attendance`);
      onNotify('success', parts.join(' · '));
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Failed to save inspection.');
    } finally {
      setIsSaving(false);
    }
  };

  const updateSensor = <K extends keyof SensorReadings>(key: K, value: number) => {
    setSensors((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-6">
      {/* Page Title & Active School Context */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-slate-500">
            {school ? `${school.name} · ${school.district}` : 'Govt. Primary School Rampur · Varanasi'}
            <span className="mx-1.5 text-slate-300" aria-hidden="true">/</span>
            <span className="font-mono">{school?.deviceId || 'PD-NODE-VNS-014'}</span>
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 mt-1">
            Live Vision &amp; IoT Inspection Station
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Photo
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handleFileUpload}
            className="hidden"
          />
          {cameraActive ? (
            <button
              type="button"
              onClick={stopCamera}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              Close Camera
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStartCamera}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Video className="w-3.5 h-3.5" />
              Use Camera
            </button>
          )}
        </div>
      </div>

      {/* Main Asymmetric Split Console */}
      <div className="grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-6 items-start">
        {/* Left Column: Edge Sensor & Parameter Console */}
        <aside className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
          {/* Scene Selector */}
          <div className="p-4 space-y-2.5">
            <h2 className="text-xs font-semibold text-slate-900">Camera Feed Preset</h2>
            <div className="space-y-1.5">
              {SCENE_PRESETS.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.id)}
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

          {/* Inspection Mode & Grade Group */}
          <div className="p-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-900 mb-1.5">
                Inspection Mode
              </label>
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-md">
                {(
                  [
                    { id: 'meal_quality', label: 'Meal' },
                    { id: 'student_attendance', label: 'Plate Count' },
                    { id: 'kitchen_hygiene', label: 'Hygiene' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setMode(item.id)}
                    className={`px-2 py-1.5 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      mode === item.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-900 mb-1.5">
                PM POSHAN Norm
              </label>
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
                      gradeGroup === item.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5 tabular-nums">
                Target: {nutritionNorm.calories} kcal · {nutritionNorm.proteinG} g protein · ≥ {minWeight} g plate
              </p>
            </div>
          </div>

          {/* IoT Sensor Array */}
          <div className="p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-slate-900">Edge IoT Sensor Readings</h2>
              <span className="text-[11px] font-mono tabular-nums text-slate-500">
                {breaches.length === 0 ? 'All nominal' : `${breaches.length} breach`}
              </span>
            </div>

            {/* Temperature */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Thermometer className="w-3.5 h-3.5 text-slate-400" />
                  Serving Temp
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    sensors.temperatureC < 60 ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {sensors.temperatureC} °C
                </span>
              </div>
              <input
                type="range"
                min={25}
                max={90}
                value={sensors.temperatureC}
                onChange={(e) => updateSensor('temperatureC', Number(e.target.value))}
                className="w-full sensor-slider"
              />
              {sensors.temperatureC < 60 && (
                <p className="text-[11px] text-red-700">Below 60°C safe hot-hold norm</p>
              )}
            </div>

            {/* Spoilage Gas VOC */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Wind className="w-3.5 h-3.5 text-slate-400" />
                  Spoilage VOC (MQ-135)
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    sensors.gasVocPpm > 120 ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {sensors.gasVocPpm} ppm
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={300}
                value={sensors.gasVocPpm}
                onChange={(e) => updateSensor('gasVocPpm', Number(e.target.value))}
                className="w-full sensor-slider"
              />
              {sensors.gasVocPpm > 120 && (
                <p className="text-[11px] text-red-700">Exceeds 120 ppm spoilage threshold</p>
              )}
            </div>

            {/* Water TDS */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Droplets className="w-3.5 h-3.5 text-slate-400" />
                  Water TDS Probe
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    sensors.waterTdsPpm > 500 ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {sensors.waterTdsPpm} ppm
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={900}
                step={5}
                value={sensors.waterTdsPpm}
                onChange={(e) => updateSensor('waterTdsPpm', Number(e.target.value))}
                className="w-full sensor-slider"
              />
              {sensors.waterTdsPpm > 500 && (
                <p className="text-[11px] text-amber-700">Above BIS 500 ppm drinking water limit</p>
              )}
            </div>

            {/* Humidity */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Droplets className="w-3.5 h-3.5 text-slate-400" />
                  Kitchen Humidity
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    sensors.humidityPct > 78 ? 'text-amber-700' : 'text-slate-900'
                  }`}
                >
                  {sensors.humidityPct} %
                </span>
              </div>
              <input
                type="range"
                min={20}
                max={98}
                value={sensors.humidityPct}
                onChange={(e) => updateSensor('humidityPct', Number(e.target.value))}
                className="w-full sensor-slider"
              />
            </div>

            {/* Plate Weight Load Cell */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-700">
                  <Scale className="w-3.5 h-3.5 text-slate-400" />
                  Load Cell Weight
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    sensors.plateWeightG < minWeight ? 'text-red-700' : 'text-slate-900'
                  }`}
                >
                  {sensors.plateWeightG} g
                </span>
              </div>
              <input
                type="range"
                min={80}
                max={700}
                step={5}
                value={sensors.plateWeightG}
                onChange={(e) => updateSensor('plateWeightG', Number(e.target.value))}
                className="w-full sensor-slider"
              />
              {sensors.plateWeightG < minWeight && (
                <p className="text-[11px] text-red-700">Under-weight vs {minWeight} g norm</p>
              )}
            </div>

            {/* Handwash ultrasonic counter */}
            <div className="flex items-center justify-between pt-1 border-t border-slate-100 text-xs">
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

          {/* Execute Button */}
          <div className="p-4">
            <button
              type="button"
              disabled={isAnalyzing || cameraActive}
              onClick={handleRunInspection}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer"
            >
              {isAnalyzing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Inspecting Frame...
                </>
              ) : (
                <>
                  <ScanSearch className="w-4 h-4" />
                  Run Vision Inspection
                </>
              )}
            </button>
            {cameraActive && (
              <p className="text-[11px] text-slate-500 text-center mt-2">
                Capture a snapshot from the camera feed first.
              </p>
            )}
          </div>
        </aside>

        {/* Right Column: Main Camera Viewport + Findings + Recent History */}
        <div className="space-y-6 min-w-0">
          {/* Camera / Image Viewport */}
          <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0 flex items-center gap-2 text-xs">
                <Camera className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span className="font-semibold text-slate-900 truncate">{imageLabel}</span>
                <span className="text-slate-300 hidden sm:inline" aria-hidden="true">·</span>
                <span className="text-slate-500 hidden sm:inline capitalize whitespace-nowrap">
                  {mode.replace('_', ' ')}
                </span>
              </div>
              {result && result.detections.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowBoxes((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {showBoxes ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showBoxes ? 'Hide Boxes' : 'Show Boxes'}
                </button>
              )}
            </div>

            <div className="relative bg-slate-900 aspect-[4/3] max-h-[520px] w-full flex items-center justify-center overflow-hidden">
              {cameraActive ? (
                <>
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={handleCaptureFrame}
                    className="absolute bottom-4 left-1/2 -translate-x-1/2 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 shadow-md cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    Capture Frame
                  </button>
                </>
              ) : imgFailed ? (
                <div className="flex flex-col items-center justify-center text-slate-300 p-8 text-center">
                  <Camera className="w-10 h-10 mb-3 text-slate-500" />
                  <p className="text-sm font-medium">{imageLabel}</p>
                  <p className="text-xs text-slate-400 mt-1">Image preview unavailable. Upload another photo.</p>
                </div>
              ) : (
                <div className="relative w-full h-full">
                  <img
                    src={imageUrl}
                    alt={imageLabel}
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />

                  {/* Bounding box overlays from Gemini Vision */}
                  {result && showBoxes && result.detections.length > 0 && (
                    <div className="absolute inset-0 pointer-events-none">
                      {result.detections.map((det, idx) => {
                        const [ymin, xmin, ymax, xmax] = det.box_2d;
                        const top = Math.max(0, Math.min(98, ymin / 10));
                        const left = Math.max(0, Math.min(98, xmin / 10));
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
                  )}

                  {isAnalyzing && (
                    <div className="absolute inset-0 bg-slate-950/55 flex flex-col items-center justify-center text-white">
                      <Loader2 className="w-8 h-8 animate-spin mb-2" />
                      <p className="text-sm font-medium">Analyzing meal quality, hygiene &amp; plates...</p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {analysisError && (
              <div className="px-4 py-3 bg-red-50 border-t border-red-200 text-xs text-red-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{analysisError}</span>
              </div>
            )}
          </section>

          {/* Inspection Findings */}
          {result ? (
            <section className="bg-white border border-slate-200 rounded-lg divide-y divide-slate-200">
              {/* Top Summary */}
              <div className="p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1.5 max-w-2xl">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {result.status === 'PASS' ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        Compliant — Pass
                      </span>
                    ) : result.status === 'WARNING' ? (
                      <span className="inline-flex items-center gap-1.5 text-amber-700">
                        <AlertTriangle className="w-4 h-4" />
                        Warning — Review Needed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-red-700">
                        <ShieldAlert className="w-4 h-4" />
                        Critical — District Alert Recommended
                      </span>
                    )}
                    <span className="text-slate-300" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">
                      Portion: {result.portionCompliance.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-sm text-slate-800 leading-relaxed">{result.mealSummary}</p>
                </div>

                <div className="flex items-center gap-6 shrink-0 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100">
                  <div>
                    <div className="text-[11px] text-slate-500">Quality Score</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                      {result.overallScore}
                      <span className="text-xs font-normal text-slate-400 ml-0.5">/100</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-slate-500">Hygiene Score</div>
                    <div className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
                      {result.hygieneScore}
                      <span className="text-xs font-normal text-slate-400 ml-0.5">/100</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Compact Metric Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 divide-x divide-y sm:divide-y-0 divide-slate-200 bg-slate-50/70">
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Estimated Energy</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                    {result.caloriesEstimate} <span className="text-xs font-normal text-slate-500">kcal</span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">Norm ≥ {nutritionNorm.calories} kcal</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Estimated Protein</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                    {result.proteinEstimateG.toFixed(1)} <span className="text-xs font-normal text-slate-500">g</span>
                  </div>
                  <div className="text-[11px] text-slate-500 tabular-nums">Norm ≥ {nutritionNorm.proteinG} g</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Students Detected</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                    {result.studentsDetected}
                  </div>
                  <div className="text-[11px] text-slate-500">Auto-count in frame</div>
                </div>
                <div className="p-4">
                  <div className="text-[11px] text-slate-500">Filled / Empty Plates</div>
                  <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                    {result.platesWithFood} <span className="text-xs font-normal text-slate-400">/ {result.emptyPlates}</span>
                  </div>
                  <div className="text-[11px] text-slate-500">Attendance eligible</div>
                </div>
              </div>

              {/* Detail Grid */}
              <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                <div className="space-y-3">
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Food Items Detected</h3>
                    <p className="text-slate-700 leading-relaxed">
                      {result.foodItems.length > 0 ? result.foodItems.join(' · ') : 'No meal items clearly visible.'}
                    </p>
                  </div>
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Recommended Action</h3>
                    <p className="text-slate-700 leading-relaxed">{result.recommendedAction}</p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <h3 className="font-semibold text-slate-900 mb-1">Hygiene Observations</h3>
                    {result.hygieneIssues.length > 0 ? (
                      <ul className="space-y-1 text-red-700">
                        {result.hygieneIssues.map((issue, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <span aria-hidden="true" className="mt-0.5">•</span>
                            <span>{issue}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-emerald-700">No hygiene risks detected in this inspection.</p>
                    )}
                    {result.hygienePositives.length > 0 && (
                      <p className="text-slate-600 mt-2">
                        Positives: {result.hygienePositives.join(' · ')}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              {/* Save / Alert Dispatch Bar */}
              <div className="p-4 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSendAlert}
                      onChange={(e) => setAutoSendAlert(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Auto-alert on Warning/Critical
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoLogAttendance}
                      onChange={(e) => setAutoLogAttendance(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Log plate count to Attendance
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
                    onClick={() => handleSaveInspection(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-white border border-red-300 rounded-md hover:bg-red-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send District Alert
                  </button>
                  <button
                    type="button"
                    disabled={isSaving || savedFlag}
                    onClick={() => handleSaveInspection(false)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {isSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : savedFlag ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    {savedFlag ? 'Saved to Cloud' : 'Save Inspection'}
                  </button>
                </div>
              </div>
            </section>
          ) : (
            <section className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Ready to inspect</h2>
                <p className="text-xs text-slate-600 mt-1">
                  Adjust IoT sensor thresholds or switch between the school thali, flagged meal, and student plate line scenes, then run computer vision analysis.
                </p>
              </div>
              <button
                type="button"
                disabled={isAnalyzing || cameraActive}
                onClick={handleRunInspection}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 rounded-md hover:bg-teal-800 disabled:opacity-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                Inspect Now
              </button>
            </section>
          )}

          {/* Recent Saved Inspections Table */}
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
    </div>
  );
}
